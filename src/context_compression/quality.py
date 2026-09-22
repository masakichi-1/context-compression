"""Quality of one model response against the case's planted defect, plus the
check that a compressed request still contains the evidence the case needs.

Both are deterministic and need no model.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from dataclasses import dataclass

from context_compression.model import Case, Related


@dataclass(frozen=True)
class Quality:
    format_ok: bool  # parsed as {"findings": [...]}
    n_findings: int
    located: bool  # a finding is on the defect's file within the line tolerance
    detected: bool  # located AND the finding text names the defect's concept
    extra_findings: int  # findings that are not at the defect location


def _strip_fence(text: str) -> str:
    t = text.strip()
    m = re.match(r"^```[a-zA-Z]*\n(.*)\n```$", t, re.DOTALL)
    return m.group(1) if m else t


def _norm_path(p: str) -> str:
    p = p.strip().replace("\\", "/")
    for prefix in ("./", "a/", "b/"):
        if p.startswith(prefix):
            p = p[len(prefix):]
    return p


def score(case: Case, text: str | None) -> Quality:
    if not text:
        return Quality(False, 0, False, False, 0)
    try:
        data = json.loads(_strip_fence(text))
    except ValueError:
        return Quality(False, 0, False, False, 0)
    findings = data.get("findings") if isinstance(data, dict) else None
    if not isinstance(findings, list):
        return Quality(False, 0, False, False, 0)
    located = detected = False
    extra = 0
    n = 0
    for f in findings:
        if not isinstance(f, dict):
            continue
        n += 1
        try:
            line = int(f.get("line"))
        except (TypeError, ValueError):
            line = None
        file_ok = isinstance(f.get("file"), str) and _norm_path(f["file"]).endswith(_norm_path(case.defect.file))
        at_defect = bool(file_ok and line is not None and abs(line - case.defect.line) <= case.defect.tolerance)
        if not at_defect:
            extra += 1
            continue
        located = True
        desc = f"{f.get('description', '')} {f.get('title', '')}".lower()
        if any(k.lower() in desc for k in case.defect.keywords):
            detected = True
    return Quality(True, n, located, detected, extra)


@dataclass(frozen=True)
class EvidenceReport:
    required: int
    retained: int
    missing: tuple[str, ...]

    @property
    def complete(self) -> bool:
        return not self.missing


def strict_evidence_spec(case: Case, baseline_related: Iterable[Related]) -> tuple[tuple[str, str], ...]:
    """Everything the BASELINE request offered that a reviewer of this change could rely on, as
    (kind, text) pairs. Stricter than `Case.required_evidence` (which stays the primary, unchanged
    definition): it adds

    - pr_intent: the author's stated intent (the first paragraph of the PR description);
    - ci_result: the CI result line (the last non-empty line of the CI output), when there is CI output;
    - related_file:<path>: the FULL text of every related file that the diff's own changed lines connect
      to (symbol-confirmed) -- the callee body, its contract, types and interface.

    Text is compared verbatim, so a windowed, cut or whitespace-collapsed file does not count as preserved.
    A byte-identical duplicate counts as preserved while one copy is in the request.
    """
    items: list[tuple[str, str]] = [("required", e) for e in case.required_evidence]
    intent = case.pr_body.split("\n\n")[0].strip()
    if intent:
        items.append(("pr_intent", intent))
    if case.test_output:
        lines = [ln for ln in case.test_output.splitlines() if ln.strip()]
        if lines:
            items.append(("ci_result", lines[-1].strip()))
    for r in baseline_related:
        if r.confirmed and r.content:
            items.append((f"related_file:{r.path}", r.content.rstrip("\n")))  # the prompt fence trims trailing newlines
    return tuple(items)


@dataclass(frozen=True)
class StrictEvidenceReport:
    required: int
    retained: int
    missing_kinds: tuple[str, ...]

    @property
    def complete(self) -> bool:
        return not self.missing_kinds


def strict_evidence_report(spec: tuple[tuple[str, str], ...], *texts: str) -> StrictEvidenceReport:
    blob = "\n".join(texts)
    missing = tuple(kind for kind, text in spec if text not in blob)
    return StrictEvidenceReport(len(spec), len(spec) - len(missing), missing)


# --------------------------------------------------------------------------
# CI-log evidence
# --------------------------------------------------------------------------
# Written separately from ci_log.py (its own word list, deliberately WIDER) so that the compressor
# cannot pass this check just because it applies the same rule: the check also demands every line
# that mentions a file or function the diff touches, and the CI result line.

_CI_EVIDENCE = re.compile(
    r"fail|error|exception|traceback|assert|raise|panic|fatal|abort|crash|time-?out|timed out|denied|refused|"
    r"exit|captured|short test summary|not found|(?<![\w])\d+ (?:passed|failed|skipped|errors?)\b",
    re.I,
)
_CI_EVIDENCE_LEADS = (re.compile(r"^\s*E\s"), re.compile(r"^\s*>"))
_CI_MAX_MISSING_TEXT = 120


def ci_evidence_lines(case: Case) -> tuple[str, ...]:
    """The lines of the ORIGINAL CI log that a reviewer could rely on, in order: any line with failure /
    exception / assertion / exit / "short test summary" wording (or a pytest E / > marker), any line that
    names a file the diff changes or a function defined in the diff, and the CI result line (the last
    non-empty line). Empty when there is no CI output."""
    if not case.test_output:
        return ()
    paths = [f for f, _ in case.changed]
    funcs = sorted({m for _f, patch in case.changed for m in re.findall(r"\bdef\s+([A-Za-z_]\w*)", patch)})
    func_pat = re.compile("|".join(rf"\b{re.escape(f)}\b" for f in funcs)) if funcs else None
    lines = case.test_output.split("\n")
    last = max((i for i, ln in enumerate(lines) if ln.strip()), default=-1)
    out = []
    for i, ln in enumerate(lines):
        if not ln.strip():
            continue
        if (
            i == last
            or _CI_EVIDENCE.search(ln)
            or any(p.search(ln) for p in _CI_EVIDENCE_LEADS)
            or any(p in ln for p in paths)
            or (func_pat is not None and func_pat.search(ln))
        ):
            out.append(ln)
    return tuple(out)


@dataclass(frozen=True)
class CiEvidenceReport:
    required: int
    retained: int
    missing: tuple[str, ...]

    @property
    def complete(self) -> bool:
        return not self.missing


def ci_evidence_report(spec: tuple[str, ...], sent_log: str | None) -> CiEvidenceReport:
    """Is every required CI line present in the CI output that was actually sent -- verbatim and in the
    original order? Returns what is missing (each shortened to 120 characters)."""
    sent = sent_log.split("\n") if sent_log else []
    pos = 0
    missing: list[str] = []
    for want in spec:
        try:
            pos = sent.index(want, pos) + 1
        except ValueError:
            missing.append(want[:_CI_MAX_MISSING_TEXT])
    return CiEvidenceReport(len(spec), len(spec) - len(missing), tuple(missing))


def evidence_report(case: Case, *texts: str) -> EvidenceReport:
    """Which of the case's required-evidence strings are present in the
    request text that would be sent. A compressed request that loses one is
    not a success however small it is."""
    blob = "\n".join(texts)
    missing = tuple(e for e in case.required_evidence if e not in blob)
    return EvidenceReport(len(case.required_evidence), len(case.required_evidence) - len(missing), missing)
