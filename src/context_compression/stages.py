"""The compression stages, each a pure Bundle -> Bundle function.

Order in the pipeline (see pipeline.py):

    retrieve (Context Retrieval + irrelevant-context removal)
      -> stage level (FULL / RELEVANT / COMPRESSED)
      -> dedup
      -> token budget
      -> prompt/context compression (PR body cap, test-output cap, windowing)

`retrieve` is a port of the selection rules of ai-code-reviewer's
context.py (symbol-level filtering, symbol-confirmed evidence). It is a
port, not an import, so that this package does not depend on context.py's
imports (which include the Safety Layer's settings). tests/test_parity.py
checks the port against the original on the same fixtures.
"""

from __future__ import annotations

import re
from pathlib import Path

from context_compression import ci_log
from context_compression._graph import GraphStore, build_graph
from context_compression.model import Bundle, Case, Related
from context_compression.tokens import estimate_tokens


# --------------------------------------------------------------------------
# Retrieval
# --------------------------------------------------------------------------

def _changed_lines_only(patch: str) -> str:
    """Only the added/removed lines of a unified diff (headers and unchanged
    context lines dropped)."""
    lines = []
    for line in patch.splitlines():
        if line.startswith(("+++", "---", "@@")):
            continue
        if line.startswith(("+", "-")):
            lines.append(line[1:])
    return "\n".join(lines)


def edge_confidence(imported_name: str | None, patch: str | None) -> str:
    """'confirmed' | 'fallback' | 'unrelated' -- same rule as
    ai_code_reviewer.context._edge_confidence: a specific imported name that
    appears in the diff's changed lines is 'confirmed'; one that does not is
    'unrelated'; anything that cannot be resolved (no name, star import, no
    usable patch) is 'fallback' and is kept."""
    if imported_name is None or imported_name == "*":
        return "fallback"
    if not patch:
        return "fallback"
    changed_text = _changed_lines_only(patch)
    if not changed_text:
        return "fallback"
    if re.search(rf"\b{re.escape(imported_name)}\b", changed_text) is not None:
        return "confirmed"
    return "unrelated"


def materialize(case: Case, repo_dir: Path) -> None:
    """Write the case's head checkout to `repo_dir`."""
    for rel, text in case.repo_files.items():
        target = repo_dir / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(text.encode("utf-8"))


def retrieve(case: Case, repo_dir: Path, *, symbol_filter: bool, max_files: int = 100) -> Bundle:
    """Related files for the case's changed files (one hop, both directions).

    symbol_filter=False is the file-level behaviour (every file connected by
    any import edge). symbol_filter=True drops a file whose every edge names
    a symbol that none of the diff's added/removed lines mention.
    """
    changed_paths = [f for f, _ in case.changed]
    changed_set = set(changed_paths)
    patches = dict(case.changed)

    relation_of: dict[str, str] = {}
    names_of: dict[str, list[str]] = {}
    confirmed: set[str] = set()
    keep: dict[str, bool] = {}
    symbols_of: dict[str, tuple[str, ...]] = {}

    with GraphStore(":memory:") as store:
        build_graph(repo_root=repo_dir, store=store)
        for changed in changed_paths:
            patch = patches.get(changed)
            for edge in store.related_file_edges(changed):
                if edge.path in changed_set:
                    continue
                relation_of.setdefault(edge.path, str(edge.relation))
                if edge.imported_name and edge.imported_name != "*":
                    lst = names_of.setdefault(edge.path, [])
                    if edge.imported_name not in lst:
                        lst.append(edge.imported_name)
                conf = edge_confidence(edge.imported_name, patch)
                if conf == "confirmed":
                    confirmed.add(edge.path)
                edge_keep = (not symbol_filter) or conf != "unrelated"
                keep[edge.path] = keep.get(edge.path, False) or edge_keep
        selected = sorted(p for p, k in keep.items() if k)[:max_files]
        for path in selected:
            symbols_of[path] = tuple(name for name, _kind, _lineno in store.symbols_in_file(path))

    related = []
    for path in selected:
        text = (repo_dir / path).read_bytes().decode("utf-8", errors="replace")
        related.append(
            Related(
                path=path,
                relation=relation_of[path],
                symbols=symbols_of[path],
                names=tuple(names_of.get(path, ())),
                confirmed=path in confirmed,
                content=text,
            )
        )
    label = "symbol-level" if symbol_filter else "file-level"
    return Bundle(
        pr_title=case.pr_title,
        pr_body=case.pr_body,
        patches=case.changed,
        related=tuple(related),
        test_output=case.test_output,
        log=(f"retrieve[{label}]: {len(related)} related file(s): " + ", ".join(r.path for r in related),),
    )


# --------------------------------------------------------------------------
# Dedup, token budget
# --------------------------------------------------------------------------

def _prefix_overlap(path: str, other: str) -> int:
    """Number of leading directory components `path` shares with `other` (the final component -- the file
    name -- of each is not compared, so two files with the same name in different directories score 0)."""
    a, b = path.split("/")[:-1], other.split("/")[:-1]
    n = 0
    for x, y in zip(a, b):
        if x != y:
            break
        n += 1
    return n


def _dedup_duplicate_ranks(related: tuple[Related, ...], changed_paths: tuple[str, ...]) -> dict[str, int]:
    """For every group of related files that share BYTE-IDENTICAL content, a rank per path: 0 for the file
    dedup should keep, 1+ for the ones it should hide as duplicates of it. Chosen by which file's directory
    is closest to a changed file (the most leading path components in common) -- a file that already exists
    right next to the code being changed is more likely to be the one actually in use than a same-content file
    living somewhere else (a decoy / legacy copy, a vendored duplicate, ...). Ties (including no changed file
    sharing any directory) keep the group's existing order, so the result is deterministic and never worse
    than plain alphabetical when there is nothing to prefer by. Paths not in any duplicate group are absent
    from the result (their rank does not matter, nothing competes with them for a `seen` slot)."""
    groups: dict[str, list[Related]] = {}
    for r in related:
        if r.content is not None:
            groups.setdefault(r.content, []).append(r)
    ranks: dict[str, int] = {}
    for members in groups.values():
        if len(members) < 2:
            continue
        best_first = sorted(members, key=lambda r: -max((_prefix_overlap(r.path, c) for c in changed_paths), default=0))
        for rank, r in enumerate(best_first):
            ranks[r.path] = rank
    return ranks


def content_limits(bundle: Bundle, *, dedup: bool, max_tokens: int | None, prioritize: bool, dedup_path_aware: bool = False) -> Bundle:
    """Decide which related files keep their text: dedup and/or a token budget.

    One loop, mirroring ai_code_reviewer.context._collect_related_context_unsafe
    exactly (tests/test_parity.py checks it): files are considered in order
    (symbol-confirmed first when `prioritize`, stable within each tier); a
    file whose text is byte-identical to one already KEPT is listed with a
    note; a file whose ESTIMATED tokens (ceil(chars/4)) do not fit what is
    left of `max_tokens` is listed without text. A file dropped by the
    budget does not count as "already kept", so a later identical copy may
    still be sent. Entries are never removed, only their text.

    `dedup_path_aware` (default False, matching the original and every config that does not ask for it,
    including the parity oracle comparison) refines dedup's tie-break WITHIN the confirmed/unconfirmed tiers:
    when several confirmed files are byte-identical duplicates of each other (two modules importing the same
    name, one a decoy the diff does not actually use -- edge_confidence cannot tell them apart, since it only
    matches the imported NAME against the diff, not which import statement resolves it), the file closest in
    directory to a changed file is kept and the other(s) are hidden as its duplicate, instead of whichever
    sorts first alphabetically. It only reorders files that are members of such a duplicate group; every other
    file's tier and relative order is unchanged, so it has no effect when `dedup` is False or when there are no
    byte-identical duplicates among the confirmed files.

    A CONFIRMED file whose own estimated size exceeds what is left of `max_tokens` is no longer dropped in
    full (2026-09-22 fix, found on real PRs: fdroidserver's `common.py`/`metadata.py`, each far larger than
    any file the synthetic dataset ever exercised, were silently sent with zero content even though they were
    the one file `prioritize` puts first). It now keeps a head slice sized to fit exactly what remains, with
    an in-band truncation marker appended to the kept text itself (the same pattern `cap_pr_body`/
    `cap_test_output` already use, since `Related.note` is never rendered when `content` is not None -- see
    `prompt.py`). This slice does NOT decrement `remaining`: a confirmed-but-oversized file is treated the
    same as a dropped one for the shared pool's bookkeeping, exactly like the plain drop it replaces, so every
    file that already fit before this fix (at any position, before or after it) continues to fit exactly as
    before -- this is what keeps a second confirmed file after it (e.g. RPR-16's small `exception.py`, which
    already fit before this fix) from losing its slot to the truncated one's partial content. A file that is
    NOT confirmed is unaffected: it keeps the original all-or-nothing drop. `dedup` still recognises a
    truncated file's FULL original text (not just the slice actually shown) as already-seen, so a later
    byte-identical duplicate is hidden as a duplicate rather than independently truncated into the same
    redundant slice. Known, accepted limit of this minimal fix (not exercised by any of the 21 real cases,
    which never have more than one oversized confirmed file each): several oversized confirmed files in the
    same bundle would each independently be allowed up to the full remaining budget, so the combined
    related-file total is not a hard ceiling across all of them the way it is for files that fit outright --
    deliberately not solved here (would need a second, shared
    sub-budget, i.e. a new mechanism) since it does not occur in the cases this fix was written for.
    """
    order = list(bundle.related)
    if prioritize:
        if dedup and dedup_path_aware:
            changed_paths = tuple(f for f, _patch in bundle.patches)
            ranks = _dedup_duplicate_ranks(bundle.related, changed_paths)
            order = sorted(order, key=lambda r: (not r.confirmed, ranks.get(r.path, 0)))  # stable
        else:
            order = sorted(order, key=lambda r: (not r.confirmed,))  # stable
    remaining = max_tokens
    seen: dict[str, str] = {}
    out: list[Related] = []
    duplicates = over_budget = truncated = 0
    for r in order:
        if r.content is None:
            out.append(r)
            continue
        text = r.content
        if dedup and text in seen:
            out.append(_hide(r, f"duplicate content of {seen[text]}"))
            duplicates += 1
        elif remaining is not None and estimate_tokens(text) > remaining:
            if r.confirmed and remaining > 0:
                out.append(_truncate_confirmed(r, remaining))
                truncated += 1
                if dedup:
                    # register the FULL text (the truncation key), not the slice actually shown: a
                    # later byte-identical file is still a duplicate of what was already sent, so it
                    # is hidden rather than independently truncated into the same redundant slice.
                    # (`text not in seen` already holds here, same as the "fully kept" branch below --
                    # the dedup check above would have matched first otherwise.)
                    seen[text] = r.path
            else:
                out.append(_hide(r, "related-context token budget exhausted"))
                over_budget += 1
        else:
            if remaining is not None:
                remaining -= estimate_tokens(text)
            if dedup:
                seen[text] = r.path
            out.append(r)
    parts = []
    if dedup:
        parts.append(f"dedup: {duplicates} duplicate content block(s) not re-sent")
    if max_tokens is not None:
        budget_part = f"token budget {max_tokens} (estimated, prioritize={prioritize}): {over_budget} file(s) listed without content"
        if truncated:
            budget_part += f", {truncated} confirmed file(s) partially kept"
        parts.append(budget_part)
    return bundle.with_log("content_limits: " + "; ".join(parts), related=tuple(out))


def dedupe(bundle: Bundle, *, dedup_path_aware: bool = False) -> Bundle:
    return content_limits(bundle, dedup=True, max_tokens=None, prioritize=True, dedup_path_aware=dedup_path_aware)


def token_budget(bundle: Bundle, max_tokens: int, *, prioritize: bool = True) -> Bundle:
    return content_limits(bundle, dedup=False, max_tokens=max_tokens, prioritize=prioritize)


def _hide(r: Related, note: str) -> Related:
    return Related(r.path, r.relation, r.symbols, r.names, r.confirmed, None, note)


# Fixed, generous allowance for the in-band marker `_truncate_confirmed` appends below (see its
# docstring for why the marker has to be in the text itself, not just `.note`). Covers any realistic
# byte-count digits with room to spare; not a tuned value, just large enough to never be exceeded.
_TRUNCATION_MARKER_RESERVE_CHARS = 128


def _truncate_confirmed(r: Related, remaining_tokens: int) -> Related:
    """2026-09-22 fix: what a CONFIRMED related file gets instead of `_hide` when its own text does
    not fit `remaining_tokens` (see `content_limits`'s docstring for the full rationale). Keeps a head
    slice sized to fit `remaining_tokens` estimated tokens (ceil(chars/4), matching `estimate_tokens`),
    with an in-band marker -- mirroring `cap_pr_body`/`cap_test_output` -- so the request text itself,
    not just the unrendered `.note`, tells the reader it is incomplete. Degrades to a plain `_hide`
    when there is no room left for a slice worth sending (below `_TRUNCATION_MARKER_RESERVE_CHARS`
    worth of tokens), the same outcome as before this fix for a budget that small.
    """
    text = r.content or ""
    total_tokens = estimate_tokens(text)
    max_chars = remaining_tokens * 4 - _TRUNCATION_MARKER_RESERVE_CHARS
    if max_chars <= 0:
        return _hide(r, "related-context token budget exhausted")
    omitted = len(text) - max_chars
    kept_text = (
        text[:max_chars]
        + f"\n[... related file truncated: {omitted} of {len(text)} characters omitted"
        " (confirmed, over token budget) ...]"
    )
    note = f"confirmed related file token-budget-truncated: kept {estimate_tokens(kept_text)} of {total_tokens} estimated tokens"
    return Related(r.path, r.relation, r.symbols, r.names, r.confirmed, kept_text, note)


# --------------------------------------------------------------------------
# Prompt / context compression
# --------------------------------------------------------------------------

def cap_pr_body(bundle: Bundle, max_chars: int) -> Bundle:
    body = bundle.pr_body
    if len(body) <= max_chars:
        return bundle.with_log(f"cap_pr_body[{max_chars}]: unchanged ({len(body)} chars)")
    omitted = len(body) - max_chars
    shortened = body[:max_chars] + f"\n[... PR description truncated: {omitted} of {len(body)} characters omitted ...]"
    return bundle.with_log(f"cap_pr_body[{max_chars}]: {omitted} chars omitted", pr_body=shortened)


def cap_test_output(bundle: Bundle, max_chars: int) -> Bundle:
    """Keep only the LAST `max_chars` characters of the CI output."""
    text = bundle.test_output
    if text is None or len(text) <= max_chars:
        return bundle.with_log(f"cap_test_output[{max_chars}]: unchanged")
    omitted = len(text) - max_chars
    tail = text[-max_chars:]
    return bundle.with_log(
        f"cap_test_output[{max_chars}]: {omitted} chars omitted",
        test_output=f"[... {omitted} characters of earlier test output omitted ...]\n{tail}",
    )


def compress_ci_log(bundle: Bundle, *, min_run: int = ci_log.DEFAULT_MIN_RUN) -> Bundle:
    """Evidence-preserving CI-log reduction (ci_log.compress): repeated routine lines only."""
    text = bundle.test_output
    if not text:
        return bundle.with_log("ci_log[evidence-preserving]: no CI output")
    res = ci_log.compress(text, min_run=min_run)
    return bundle.with_log(
        f"ci_log[evidence-preserving]: {res.omitted_lines} of {res.original_lines} lines left out in {len(res.runs)} run(s)",
        test_output=res.text,
    )


def omit_ci_log(bundle: Bundle) -> Bundle:
    """CONTROL only (not a compression method): send no CI output, to measure what the CI section costs."""
    return bundle.with_log("ci_log[omit]: control, CI output not sent", test_output=None)


def _window(text: str, names: set[str], window: int) -> str:
    lines = text.splitlines()
    if len(lines) <= 2 * window + 1 or not names:
        if len(lines) > 2 * window + 1:  # no names to anchor on: keep the head only
            omitted = len(lines) - 2 * window
            return "\n".join(lines[: 2 * window]) + f"\n# ... [{omitted} lines omitted] ...\n"
        return text
    pat = re.compile("|".join(rf"\b{re.escape(n)}\b" for n in sorted(names)))
    keep = [False] * len(lines)
    for i, line in enumerate(lines):
        if pat.search(line):
            for j in range(max(0, i - window), min(len(lines), i + window + 1)):
                keep[j] = True
    if not any(keep):
        omitted = len(lines) - 2 * window
        return "\n".join(lines[: 2 * window]) + f"\n# ... [{omitted} lines omitted] ...\n"
    out: list[str] = []
    i = 0
    while i < len(lines):
        if keep[i]:
            out.append(lines[i])
            i += 1
        else:
            j = i
            while j < len(lines) and not keep[j]:
                j += 1
            out.append(f"# ... [{j - i} lines omitted] ...")
            i = j
    return "\n".join(out) + "\n"


def window_related(bundle: Bundle, window: int, *, changed_names: set[str]) -> Bundle:
    """Reduce each related file to `window` lines around every line that
    mentions a name the change uses (the imported names on its edges, plus
    any of the file's own symbols that a changed line mentions)."""
    out: list[Related] = []
    trimmed = 0
    for r in bundle.related:
        if r.content is None:
            out.append(r)
            continue
        names = set(r.names) | (set(r.symbols) & changed_names)
        shown = _window(r.content, names, window)
        if shown != r.content:
            trimmed += 1
        out.append(Related(r.path, r.relation, r.symbols, r.names, r.confirmed, shown, r.note))
    return bundle.with_log(f"window_related[{window} lines]: {trimmed} file(s) reduced", related=tuple(out))


_BLANK_RUNS = re.compile(r"\n{3,}")


def collapse_blank_runs(bundle: Bundle) -> Bundle:
    def squeeze(text: str | None) -> str | None:
        return None if text is None else _BLANK_RUNS.sub("\n\n", text)

    out = tuple(
        Related(r.path, r.relation, r.symbols, r.names, r.confirmed, squeeze(r.content), r.note)
        for r in bundle.related
    )
    return bundle.with_log("collapse_blank_runs", related=out, test_output=squeeze(bundle.test_output))


def changed_identifiers(bundle: Bundle) -> set[str]:
    """Identifiers on the diff's added/removed lines."""
    ids: set[str] = set()
    for _f, patch in bundle.patches:
        ids.update(re.findall(r"[A-Za-z_][A-Za-z0-9_]*", _changed_lines_only(patch)))
    return ids


# --------------------------------------------------------------------------
# Stage level
# --------------------------------------------------------------------------

def relevant_only(bundle: Bundle) -> Bundle:
    """RELEVANT: a related file is listed, but its text is shown only when a
    changed line uses a name from it (symbol-confirmed)."""
    out: list[Related] = []
    hidden = 0
    for r in bundle.related:
        if r.content is not None and not r.confirmed:
            out.append(_hide(r, "listed only: no changed line uses a name imported from/to it"))
            hidden += 1
        else:
            out.append(r)
    return bundle.with_log(f"stage RELEVANT: {hidden} unconfirmed file(s) listed without content", related=tuple(out))
