"""RPR-15 / RPR-16 regression (2026-09-22 confirmed-file budget-truncation fix).

These are the two real cases (of the 21 in `results/ci_log/phase5/20260922T055105Z/cases/`) whose
Strict Evidence loss under E+CI was root-caused to `content_limits`'s token-budget branch dropping a
CONFIRMED related file in full because the file's own estimated size (metadata.py ~11,030 tokens,
common.py ~48,326 tokens) exceeds the entire 1,500-token budget alone -- see the investigation
reported in chat and `results/final/20260922T084702Z/quality_report.md`. This is the most important
regression coverage for the fix: it uses the actual saved real-PR fixtures, not synthetic stand-ins,
so a future change that reintroduces all-or-nothing dropping for these exact files is caught here,
not just by the smaller fixtures in test_pipeline.py.

Skips (not fails) if the saved case files are not present in this checkout -- Final Freeze's results
tree is a project artifact, not a package data file, and its absence should not fail an otherwise
unrelated run of the suite.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from context_compression.experiment import ARMS, E_ARM, E_CI_ARM
from context_compression.model import Case
from context_compression.pipeline import build_bundle
from context_compression.tokens import estimate_tokens

CASES_DIR = Path(__file__).resolve().parents[1] / "results" / "ci_log" / "phase5" / "20260922T055105Z" / "cases"

# (case_id, the related file previously lost in full, its defect's changed file)
TARGETS = [
    ("RPR-15", "fdroidserver/metadata.py", "fdroidserver/update.py"),
    ("RPR-16", "fdroidserver/common.py", "fdroidserver/signindex.py"),
]


def _load_case(case_id: str) -> Case | None:
    path = CASES_DIR / f"{case_id}.json"
    if not path.exists():
        return None
    return Case.from_dict(json.loads(path.read_text(encoding="utf-8")))


@pytest.mark.parametrize("case_id, related_path, changed_path", TARGETS, ids=[t[0] for t in TARGETS])
@pytest.mark.parametrize("arm", [E_ARM, E_CI_ARM], ids=["E", "E+CI"])
def test_the_oversized_confirmed_related_file_is_no_longer_fully_lost(case_id, related_path, changed_path, arm):
    case = _load_case(case_id)
    if case is None:
        pytest.skip(f"{case_id} fixture not present in this checkout ({CASES_DIR})")

    config = ARMS[arm]
    assert config.token_budget == 1500  # the exact budget this fix's real-data root cause was measured at
    bundle = build_bundle(case, config)

    related = {r.path: r for r in bundle.related}
    assert related_path in related, f"{related_path} should still be listed (only its CONTENT was ever at risk)"
    r = related[related_path]

    # 1. related file is not fully lost any more
    assert r.content is not None, f"{related_path} must not be dropped in full (this is the exact bug this fixes)"

    # 2. token budget is not exceeded
    assert estimate_tokens(r.content) <= config.token_budget

    # 3. it is a genuine partial slice of the real file, not a placeholder, and visibly marked as such
    full_text = case.repo_files[related_path]
    assert len(r.content) < len(full_text)  # genuinely partial: the full 44KB/193KB file is not sent whole
    head = r.content.split("\n[... related file truncated:", 1)[0]
    assert full_text.startswith(head) and len(head) > 1000  # a real, sizeable head slice, not a token gesture
    assert "confirmed, over token budget" in r.content

    # 4. the changed diff is completely unaffected by this fix
    case_patch = dict(case.changed)[changed_path]
    assert bundle.patches == case.changed
    assert case_patch in dict(bundle.patches).values()

    # 5. the information actually needed for defect detection (the changed file's own diff) is intact
    #    and untouched -- this fix only ever affects RELATED file content, never the diff itself, which
    #    is what carried 100% of the detection signal for these two cases (see the investigation: both
    #    were Detection=True/Located=True 3/3 with the confirmed file fully ABSENT before this fix).
    defect_file_patch = dict(case.changed).get(case.defect.file)
    assert defect_file_patch is not None
    assert defect_file_patch in dict(bundle.patches).values()


@pytest.mark.parametrize("case_id, related_path, changed_path", TARGETS, ids=[t[0] for t in TARGETS])
def test_a_second_confirmed_file_that_already_fit_is_not_regressed(case_id, related_path, changed_path):
    """RPR-16 specifically: `exception.py` (315 estimated tokens) already fit the budget before this
    fix and must still be sent in FULL, not starved by `common.py`'s truncated slice taking its place
    in the shared budget pool (see content_limits's docstring: truncation does not decrement
    `remaining`). RPR-15 has only one confirmed file, so this is a vacuous-but-harmless check there."""
    case = _load_case(case_id)
    if case is None:
        pytest.skip(f"{case_id} fixture not present in this checkout ({CASES_DIR})")

    bundle = build_bundle(case, ARMS[E_CI_ARM])
    related = {r.path: r for r in bundle.related}
    other_confirmed = [
        r for r in bundle.related
        if r.confirmed and r.path != related_path and r.content is not None
        and estimate_tokens(r.content) <= 1500 and "truncated" not in (r.note or "")
    ]
    for r in other_confirmed:
        full_text = case.repo_files[r.path]
        assert r.content == full_text, f"{r.path} should still be sent in full, unaffected by {related_path}'s truncation"
