"""The dedup path-aware tie-break fix (2026-09-22): when several CONFIRMED related files are byte-identical
duplicates of each other, prefer the one closest in directory to a changed file over whichever sorts first
alphabetically. Default off (matches the original product and the parity oracle); on for `ARMS["dedup"]` and
its ladder descendants (E and E+CI).

Covers the required regressions: CC-A1 improves, CC-A2 (already correct) does not change, plain-alphabetical
full-duplicate dedup keeps still deduplicating, and files that are not part of any duplicate group are
unaffected either way.
"""

from __future__ import annotations

import pytest

from context_compression import stages
from context_compression.dataset import build_cases
from context_compression.experiment import ARMS, E_ARM, E_CI_ARM
from context_compression.model import Bundle, Related
from context_compression.pipeline import PipelineConfig, build_bundle
from context_compression.stages import _dedup_duplicate_ranks, _prefix_overlap, content_limits
from context_compression.tokens import estimate_tokens

CASES = build_cases()
BY_ID = {c.case_id: c for c in CASES}


def _rel(path, content, confirmed=True, names=(), symbols=()):
    return Related(path, "imports", tuple(symbols), tuple(names), confirmed, content)


def _bundle(related, changed_path="app/main.py"):
    return Bundle("t", "body", ((changed_path, "@@ -1 +1 @@\n-a\n+b\n"),), tuple(related), None)


def _hidden(bundle: Bundle) -> dict[str, str]:
    return {r.path: r.note.removeprefix("duplicate content of ") for r in bundle.related if r.note and "duplicate content of" in r.note}


# ---- unit level: the two new helpers ----------------------------------------------------------

def test_prefix_overlap_counts_shared_leading_directories_not_filenames():
    assert _prefix_overlap("pricing/catalog.py", "pricing/service.py") == 1
    assert _prefix_overlap("legacy/catalog.py", "pricing/service.py") == 0
    assert _prefix_overlap("a/b/c/x.py", "a/b/d/y.py") == 2
    assert _prefix_overlap("catalog.py", "service.py") == 0  # no directory at all
    assert _prefix_overlap("pricing/catalog.py", "pricing/catalog.py") == 1  # the filename itself never counts


def test_dedup_duplicate_ranks_only_covers_files_that_have_a_duplicate():
    related = (_rel("a/x.py", "TEXT"), _rel("b/x.py", "TEXT"), _rel("c/y.py", "OTHER"))
    ranks = _dedup_duplicate_ranks(related, ("a/main.py",))
    assert set(ranks) == {"a/x.py", "b/x.py"}  # c/y.py has no duplicate, not in the group
    assert ranks["a/x.py"] == 0 and ranks["b/x.py"] == 1  # a/x.py shares "a" with the changed file


def test_dedup_duplicate_ranks_falls_back_to_input_order_when_nothing_distinguishes():
    related = (_rel("m/x.py", "TEXT"), _rel("z/x.py", "TEXT"))  # neither shares a directory with the changed file
    ranks = _dedup_duplicate_ranks(related, ("unrelated/main.py",))
    assert ranks == {"m/x.py": 0, "z/x.py": 1}  # the one listed first keeps its content, same as plain alphabetical


# ---- content_limits: default off, matches the pre-fix behaviour -------------------------------

def test_dedup_path_aware_defaults_to_off_and_reproduces_the_old_alphabetical_choice():
    rel = [_rel("legacy/catalog.py", "SAME"), _rel("pricing/catalog.py", "SAME")]
    b = content_limits(_bundle(rel, changed_path="pricing/service.py"), dedup=True, max_tokens=None, prioritize=True)
    assert _hidden(b) == {"pricing/catalog.py": "legacy/catalog.py"}  # unchanged: alphabetically-first kept


def test_dedup_path_aware_true_prefers_the_file_next_to_the_change():
    rel = [_rel("legacy/catalog.py", "SAME"), _rel("pricing/catalog.py", "SAME")]
    b = content_limits(_bundle(rel, changed_path="pricing/service.py"), dedup=True, max_tokens=None, prioritize=True, dedup_path_aware=True)
    assert _hidden(b) == {"legacy/catalog.py": "pricing/catalog.py"}  # fixed: the one next to the change is kept


def test_dedup_path_aware_has_no_effect_without_dedup_or_without_prioritize():
    rel = [_rel("legacy/catalog.py", "SAME"), _rel("pricing/catalog.py", "SAME")]
    a = content_limits(_bundle(rel, changed_path="pricing/service.py"), dedup=False, max_tokens=None, prioritize=True, dedup_path_aware=True)
    assert all(r.content is not None for r in a.related)  # dedup off: nothing hidden, regardless of dedup_path_aware
    b1 = content_limits(_bundle(rel, changed_path="pricing/service.py"), dedup=True, max_tokens=None, prioritize=False, dedup_path_aware=True)
    b2 = content_limits(_bundle(rel, changed_path="pricing/service.py"), dedup=True, max_tokens=None, prioritize=False, dedup_path_aware=False)
    assert _hidden(b1) == _hidden(b2)  # prioritize off: the tie-break question does not arise, both agree


def test_dedup_path_aware_tie_break_survives_budget_truncation_of_the_kept_file():
    """2026-09-22 confirmed-file budget-truncation fix, interaction check: the path-aware tie-break
    still prefers the file next to the change even when that survivor is itself too big for the
    budget (RPR-15/RPR-16's real shape: a confirmed file alone bigger than the whole budget) -- it
    gets truncated, not dropped, and the OTHER (decoy) copy is still hidden as its duplicate, same as
    without a budget at all."""
    dupe = "d" * 20000  # ~5000 estimated tokens, over the 1500-token budget below
    rel = [_rel("legacy/catalog.py", dupe), _rel("pricing/catalog.py", dupe)]
    b = content_limits(
        _bundle(rel, changed_path="pricing/service.py"), dedup=True, max_tokens=1500, prioritize=True, dedup_path_aware=True,
    )
    by_path = {r.path: r for r in b.related}
    assert by_path["pricing/catalog.py"].content is not None  # the one next to the change: truncated, not dropped
    assert estimate_tokens(by_path["pricing/catalog.py"].content) <= 1500
    assert "truncated" in by_path["pricing/catalog.py"].note
    assert by_path["legacy/catalog.py"].content is None  # the decoy: still hidden as a duplicate, unaffected
    assert "duplicate content of pricing/catalog.py" in by_path["legacy/catalog.py"].note


# ---- Step 5 required regressions --------------------------------------------------------------

def test_cc_a1_the_actually_used_import_is_now_kept():
    bundle = build_bundle(BY_ID["CC-A1"], PipelineConfig(dedup=True, dedup_path_aware=True))
    kept = {r.path: r.content is not None for r in bundle.related if r.path in ("pricing/catalog.py", "legacy/catalog.py")}
    assert kept == {"pricing/catalog.py": True, "legacy/catalog.py": False}
    assert ARMS["dedup"].dedup_path_aware is True and ARMS[E_ARM].dedup_path_aware is True and ARMS[E_CI_ARM].dedup_path_aware is True


def test_cc_a2_unaffected_it_was_already_correct():
    before = build_bundle(BY_ID["CC-A2"], PipelineConfig(dedup=True))
    after = build_bundle(BY_ID["CC-A2"], PipelineConfig(dedup=True, dedup_path_aware=True))
    kept_before = {r.path: r.content is not None for r in before.related}
    kept_after = {r.path: r.content is not None for r in after.related}
    assert kept_before == kept_after  # every file's inclusion is identical, not just the duplicate pair
    assert kept_before["inventory/stock.py"] is True and kept_before["legacy/stock.py"] is False


def test_full_duplicate_dedup_among_three_copies_keeps_exactly_one_the_closest_to_the_change():
    rel = [_rel("vendor/util.py", "COPY"), _rel("app/lib/util.py", "COPY"), _rel("other/util.py", "COPY")]
    b = content_limits(_bundle(rel, changed_path="app/main.py"), dedup=True, max_tokens=None, prioritize=True, dedup_path_aware=True)
    shown = {r.path: r.content is not None for r in b.related}
    assert shown == {"vendor/util.py": False, "app/lib/util.py": True, "other/util.py": False}  # shares "app" with the change
    assert sum(shown.values()) == 1  # deduplication is still in effect: exactly one copy is sent
    assert len(b.related) == 3  # entries are never deleted, only their text (existing contract, unchanged)


def test_non_duplicate_files_are_never_affected_by_dedup_path_aware():
    rel = [_rel("a/one.py", "TEXT ONE", confirmed=True), _rel("b/two.py", "TEXT TWO", confirmed=True),
           _rel("c/three.py", "TEXT THREE", confirmed=False)]
    off = content_limits(_bundle(rel, changed_path="z/main.py"), dedup=True, max_tokens=None, prioritize=True, dedup_path_aware=False)
    on = content_limits(_bundle(rel, changed_path="z/main.py"), dedup=True, max_tokens=None, prioritize=True, dedup_path_aware=True)
    assert [(r.path, r.content) for r in off.related] == [(r.path, r.content) for r in on.related]


@pytest.mark.parametrize("case_id", [c.case_id for c in CASES])
def test_every_case_dedup_path_aware_never_hides_more_files_than_plain_dedup(case_id):
    """A blanket safety check across the whole dataset: the fix only ever changes WHICH duplicate is kept, never
    how many are hidden, and never touches a case with no duplicate content at all."""
    case = BY_ID[case_id]
    off = build_bundle(case, PipelineConfig(dedup=True))
    on = build_bundle(case, PipelineConfig(dedup=True, dedup_path_aware=True))
    hidden_off = {r.path for r in off.related if r.note and "duplicate content of" in r.note}
    hidden_on = {r.path for r in on.related if r.note and "duplicate content of" in r.note}
    assert len(hidden_off) == len(hidden_on)
    all_paths_off = {r.path for r in off.related}
    all_paths_on = {r.path for r in on.related}
    assert all_paths_off == all_paths_on  # no entry gained or lost either way


def test_parity_configs_default_still_has_the_fix_off():
    """test_parity.py's oracle comparison constructs PipelineConfig(dedup=True, prioritize=True) directly; this
    guards that its default stays False so that comparison is unaffected by the fix."""
    assert PipelineConfig(dedup=True, prioritize=True).dedup_path_aware is False
    assert PipelineConfig().dedup_path_aware is False


def test_dedupe_helper_accepts_the_new_flag_and_defaults_to_off():
    rel = [_rel("legacy/catalog.py", "SAME"), _rel("pricing/catalog.py", "SAME")]
    old = stages.dedupe(_bundle(rel, changed_path="pricing/service.py"))
    new = stages.dedupe(_bundle(rel, changed_path="pricing/service.py"), dedup_path_aware=True)
    assert _hidden(old) == {"pricing/catalog.py": "legacy/catalog.py"}
    assert _hidden(new) == {"legacy/catalog.py": "pricing/catalog.py"}
