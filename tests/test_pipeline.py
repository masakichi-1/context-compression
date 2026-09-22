"""Stages, the pipeline, and the dataset's own validity."""

from __future__ import annotations

import ast
import re

import pytest

from context_compression import stages
from context_compression.dataset import build_cases, load_snapshot
from context_compression.model import Bundle, Related
from context_compression.pipeline import DEFAULT_PR_BODY_CAP, PipelineConfig, build_bundle
from context_compression.prompt import render, system_prompt
from context_compression.tokens import estimate_tokens

CASES = build_cases()
BY_ID = {c.case_id: c for c in CASES}


def _rel(path, content, confirmed=False, names=(), symbols=()):
    return Related(path, "imports", tuple(symbols), tuple(names), confirmed, content)


def _bundle(related, pr_body="x", test_output=None):
    return Bundle("t", pr_body, (("f.py", "@@ -1 +1 @@\n-a\n+b\n"),), tuple(related), test_output)


# ---- dataset validity ------------------------------------------------------

def test_the_dataset_is_deterministic_and_matches_its_snapshot():
    from pathlib import Path

    assert [c.to_dict() for c in build_cases()] == [c.to_dict() for c in build_cases()]
    snap = Path(__file__).resolve().parents[1] / "datasets" / "cases.json"
    if snap.exists():
        assert [c.to_dict() for c in load_snapshot(snap)] == [c.to_dict() for c in CASES]


def test_every_repo_file_parses_and_every_defect_line_holds_the_defect():
    assert len(CASES) == 15 and len({c.case_id for c in CASES}) == 15
    for c in CASES:
        for path, text in c.repo_files.items():
            ast.parse(text)
        head_lines = c.repo_files[c.defect.file].splitlines()
        assert 1 <= c.defect.line <= len(head_lines)
        assert any(e in head_lines[c.defect.line - 1] for e in c.required_evidence), c.case_id


def test_each_patch_is_a_real_diff_touching_the_defect_line():
    for c in CASES:
        (filename, patch), = c.changed
        assert filename == c.defect.file
        hunk = re.search(r"@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", patch)
        start, length = int(hunk.group(1)), int(hunk.group(2) or 1)
        assert start <= c.defect.line <= start + length, c.case_id
        assert any(l.startswith("+") and not l.startswith("+++") for l in patch.splitlines())


# ---- stages ----------------------------------------------------------------

def test_dedup_sends_identical_content_once_and_keeps_the_entry():
    b = stages.dedupe(_bundle([_rel("a.py", "SAME"), _rel("b.py", "SAME"), _rel("c.py", "OTHER")]))
    got = {r.path: r for r in b.related}
    assert got["a.py"].content == "SAME" and got["c.py"].content == "OTHER"
    assert got["b.py"].content is None and "duplicate content of a.py" in got["b.py"].note


def test_token_budget_prefers_confirmed_files_and_keeps_every_entry():
    big = "x" * 4000  # ~1000 estimated tokens
    rel = [_rel("a_fallback.py", big), _rel("z_confirmed.py", big, confirmed=True)]
    kept = stages.token_budget(_bundle(rel), 1200, prioritize=True)
    assert {r.path: r.content is not None for r in kept.related} == {"a_fallback.py": False, "z_confirmed.py": True}
    alpha = stages.token_budget(_bundle(rel), 1200, prioritize=False)
    assert {r.path: r.content is not None for r in alpha.related} == {"a_fallback.py": True, "z_confirmed.py": False}
    assert len(kept.related) == 2  # nothing deleted


def test_a_file_dropped_by_the_budget_does_not_hide_its_later_duplicate():
    big = "y" * 4000
    rel = [_rel("a.py", "z" * 8000, confirmed=True), _rel("b.py", big), _rel("c.py", big)]
    out = stages.content_limits(_bundle(rel), dedup=True, max_tokens=1500, prioritize=True)
    shown = {r.path: r.content is not None for r in out.related}
    assert shown == {"a.py": False, "b.py": True, "c.py": False}
    assert "duplicate content of b.py" in next(r for r in out.related if r.path == "c.py").note


def test_pr_body_and_test_output_caps_announce_what_they_removed():
    b = stages.cap_pr_body(_bundle([], pr_body="p" * 5000), 1200)
    assert b.pr_body.startswith("p" * 1200) and "3800 of 5000 characters omitted" in b.pr_body
    short = stages.cap_pr_body(_bundle([], pr_body="tiny"), 1200)
    assert short.pr_body == "tiny"
    t = stages.cap_test_output(_bundle([], test_output="".join(f"line{i}\n" for i in range(1000))), 100)
    assert t.test_output.endswith("line999\n") and "characters of earlier test output omitted" in t.test_output
    assert len(t.test_output) < 250


def test_windowing_keeps_lines_near_a_used_name_and_marks_the_rest():
    text = "\n".join(f"line {i}" if i != 50 else "def target(x):" for i in range(120))
    b = stages.window_related(_bundle([_rel("m.py", text, names=("target",))]), 5, changed_names=set())
    shown = b.related[0].content
    assert "def target(x):" in shown and "line 45" in shown and "line 55" in shown
    assert "line 30" not in shown and "lines omitted" in shown
    small = "def target():\n    pass\n"
    assert stages.window_related(_bundle([_rel("s.py", small, names=("target",))]), 5, changed_names=set()).related[0].content == small


def test_relevant_lists_unconfirmed_files_without_their_text():
    b = stages.relevant_only(_bundle([_rel("c.py", "text", confirmed=True), _rel("u.py", "text2")]))
    got = {r.path: r for r in b.related}
    assert got["c.py"].content == "text" and got["u.py"].content is None and "listed only" in got["u.py"].note


def test_blank_runs_are_collapsed():
    b = stages.collapse_blank_runs(_bundle([_rel("a.py", "a\n\n\n\n\nb")], test_output="x\n\n\n\ny"))
    assert b.related[0].content == "a\n\nb" and b.test_output == "x\n\ny"


# ---- pipeline --------------------------------------------------------------

def test_the_default_config_is_the_uncompressed_baseline():
    c = BY_ID["CC-A1"]
    b = build_bundle(c, PipelineConfig())
    assert b.pr_body == c.pr_body and b.test_output == c.test_output and b.include_schema_example
    assert all(r.content == c.repo_files[r.path] for r in b.related)  # every related file, full text, verbatim
    assert {r.path for r in b.related} == {
        "api/handlers.py", "legacy/catalog.py", "pricing/catalog.py", "pricing/tax.py", "reports/daily.py", "tests/test_service.py"}


def test_symbol_filter_drops_the_distractors_but_keeps_both_callee_copies():
    b = build_bundle(BY_ID["CC-A1"], PipelineConfig(symbol_filter=True))
    assert {r.path for r in b.related} == {"legacy/catalog.py", "pricing/catalog.py"}


def test_symbol_filter_loses_the_importer_when_no_changed_line_names_the_function():
    """The documented limitation: a body-only edit. The evidence lives in the importer."""
    c = BY_ID["CC-C1"]
    assert "finder.py" in "".join(r.path for r in build_bundle(c, PipelineConfig()).related)
    assert build_bundle(c, PipelineConfig(symbol_filter=True)).related == ()


def test_the_compressed_stage_applies_the_prompt_limits_and_dedup():
    c = BY_ID["CC-A1"]
    b = build_bundle(c, PipelineConfig(stage="COMPRESSED"))
    assert len(b.pr_body) < len(c.pr_body) and len(b.pr_body) <= DEFAULT_PR_BODY_CAP + 120
    assert b.test_output.startswith("[... ") and len(b.test_output) < 2200
    assert sum(1 for r in b.related if r.content and "def unit_price" in r.content) == 1  # one callee copy sent


def test_omitting_the_schema_example_changes_only_the_system_prompt():
    c = BY_ID["CC-B1"]
    with_ex, without = build_bundle(c, PipelineConfig()), build_bundle(c, PipelineConfig(schema_example=False))
    s1, u1 = render(with_ex)
    s2, u2 = render(without)
    assert u1 == u2 and "Example of a valid response" in s1 and "Example of a valid response" not in s2
    assert system_prompt(include_schema_example=False) == s2


def test_an_unknown_stage_is_rejected():
    with pytest.raises(ValueError):
        PipelineConfig(stage="TINY")


def test_the_estimated_saving_is_reported_by_the_same_estimator_that_drives_the_budget():
    c = BY_ID["CC-E1"]
    full = render(build_bundle(c, PipelineConfig()))
    small = render(build_bundle(c, PipelineConfig(token_budget=1500)))
    assert sum(map(estimate_tokens, small)) < sum(map(estimate_tokens, full))
