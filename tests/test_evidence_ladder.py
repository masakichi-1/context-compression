"""The evidence-preserving ladder: arms, the strict evidence check, and its report."""

from __future__ import annotations

import csv
import json

import pytest

from context_compression import evidence_report
from context_compression.cli import main
from context_compression.dataset import build_cases
from context_compression.experiment import ARM_GROUPS, ARMS, LADDER, STANDARD_ARMS, expand_arms, load_records, prepare, run_experiment
from context_compression.llm import LLMResult
from context_compression.model import Related
from context_compression.pipeline import PipelineConfig, build_bundle
from context_compression.prompt import render
from context_compression.quality import strict_evidence_report, strict_evidence_spec
from context_compression.tokens import Usage

CASES = build_cases()
BY_ID = {c.case_id: c for c in CASES}
LADDER_ORDER = ["baseline", "dedup", "dedup_budget", "dedup_budget_prcap", "dedup_budget_prcap_noschema"]


def test_each_rung_adds_exactly_one_existing_mechanism_to_the_previous_one():
    assert list(LADDER) == LADDER_ORDER and list(LADDER.values()) == list("ABCDE")
    added = []
    for prev, cur in zip(LADDER_ORDER, LADDER_ORDER[1:]):
        a, b = ARMS[prev].describe(), ARMS[cur].describe()
        changed = {k for k in b if a[k] != b[k]}
        # token_budget also carries `prioritize` (only meaningful with a budget); dedup also carries
        # `dedup_path_aware` (only meaningful with dedup, on since 2026-09-22) -- both are one mechanism, not two
        ignore = {"prioritize", "dedup_path_aware"}
        assert len(changed - ignore) == 1, (cur, changed)
        added.append(next(iter(changed - ignore)))
    assert added == ["dedup", "token_budget", "pr_body_cap", "schema_example"]
    assert ARMS["baseline"] == PipelineConfig()  # the baseline is still the uncompressed default


def test_the_first_experiments_arm_set_is_unchanged_and_groups_expand():
    assert STANDARD_ARMS == [
        "baseline", "symbol_filter", "dedup", "token_budget", "token_budget_noprio", "pr_body_cap", "test_output_tail",
        "related_window", "no_schema_example", "stage_relevant", "stage_compressed", "combined", "control_no_related_content"]
    assert expand_arms("standard") == STANDARD_ARMS and expand_arms("evidence_ladder") == LADDER_ORDER
    assert expand_arms("baseline, dedup,baseline,combined") == ["baseline", "dedup", "combined"]
    assert set(ARM_GROUPS) == {"standard", "evidence_ladder", "ci_log"}  # ci_log added by the CI-log experiment


@pytest.mark.parametrize("case", CASES, ids=[c.case_id for c in CASES])
def test_the_baseline_and_every_ladder_rung_keeps_all_strict_evidence(case):
    for arm in LADDER_ORDER:
        p = prepare(case, arm, ARMS[arm])
        assert not p.strict_missing, (case.case_id, arm, p.strict_missing)
        assert not p.evidence_missing


def test_the_strict_spec_contains_intent_ci_result_and_the_full_confirmed_related_file():
    c = BY_ID["CC-A1"]
    spec = dict((k, t) for k, t in strict_evidence_spec(c, build_bundle(c, PipelineConfig()).related))
    kinds = [k for k, _ in strict_evidence_spec(c, build_bundle(c, PipelineConfig()).related)]
    assert "pr_intent" in kinds and "ci_result" in kinds
    assert spec["pr_intent"] == "Use catalog prices instead of the flat default price."
    assert spec["ci_result"].startswith("===== 220 passed")
    assert spec["related_file:pricing/catalog.py"] == c.repo_files["pricing/catalog.py"].rstrip("\n")
    assert "related_file:pricing/tax.py" not in spec  # an unconfirmed distractor is not evidence


def test_the_strict_check_fails_a_shortened_related_file_that_the_old_check_still_accepts():
    c = BY_ID["CC-A1"]
    p_old = prepare(c, "related_window", ARMS["related_window"])
    assert not p_old.evidence_missing  # the contract sentence survived the window ...
    assert p_old.strict_missing  # ... but the callee file is no longer the full text
    assert any(k.startswith("related_file:") for k in p_old.strict_missing)


def test_the_strict_check_notices_each_kind_of_loss():
    c = BY_ID["CC-D1"]
    bundle = build_bundle(c, PipelineConfig())
    spec = strict_evidence_spec(c, bundle.related)
    system, user = render(bundle)
    assert strict_evidence_report(spec, system, user).complete
    assert strict_evidence_report(spec, system, user.replace(c.pr_body.split("\n\n")[0], "")).missing_kinds == ("pr_intent",)
    assert strict_evidence_report(spec, system, user.replace(spec[-1][1], "")).missing_kinds == ("ci_result",)
    assert strict_evidence_report(spec, system, "").retained == 0


def test_a_byte_identical_duplicate_counts_as_preserved_while_one_copy_is_sent():
    c = BY_ID["CC-A1"]
    p = prepare(c, "dedup", ARMS["dedup"])
    assert not p.strict_missing
    bundle = build_bundle(c, ARMS["dedup"])
    assert sum(1 for r in bundle.related if r.content and "def unit_price" in r.content) == 1


def test_an_unconfirmed_related_file_is_not_required():
    r = [Related("x.py", "imports", (), (), False, "text"), Related("y.py", "imports", (), (), True, "body\n")]
    spec = strict_evidence_spec(BY_ID["CC-A1"], r)
    assert ("related_file:y.py", "body") in spec and all(k != "related_file:x.py" for k, _ in spec)


class Provider:
    """Finds every defect (so detection never separates the conditions); input tokens = chars/4 * 0.9."""

    def complete(self, *, system, user, model, max_output_tokens):
        n = int((len(system) + len(user)) / 4 * 0.9)
        for c in CASES:
            if c.pr_title in user and c.defect.file in user:
                text = json.dumps({"findings": [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                 "description": " ".join(c.defect.keywords)}]})
                break
        else:
            text = json.dumps({"findings": []})
        return LLMResult(True, text, Usage(n, 20, n + 20, 0, 0, "provider"), 0.2, 1, 200, None, "m", "stop")


@pytest.fixture()
def ladder_run(tmp_path):
    return run_experiment(cases=CASES, arm_names=LADDER_ORDER, client=Provider(), model="m", repeats=1, out_dir=tmp_path / "r")


def test_records_carry_the_strict_fields(ladder_run):
    for r in load_records(ladder_run):
        assert {"evidence_strict_required", "evidence_strict_retained", "evidence_strict_missing", "evidence_required"} <= set(r)
        assert r["evidence_strict_required"] >= r["evidence_required"] + 2  # the intent and the CI line are always added


def test_the_report_has_a_row_per_rung_and_both_never_exceeds_either_component(ladder_run):
    a = evidence_report.analyse([ladder_run])
    assert [s["letter"] for s in a["arms"].values()] == list("ABCDE")
    for s in a["arms"].values():
        assert s["both"] <= min(s["detected"], s["evidence_strict"])
        assert s["evidence_strict"] == s["strict_n"] == len(CASES)
    reductions = [s["reduction_mean_pct"] for s in list(a["arms"].values())[1:]]
    assert all(x > 0 for x in reductions) and reductions == sorted(reductions)  # each rung removes at least as much as the last


def test_the_one_number_is_the_best_reduction_that_keeps_all_evidence_and_detection(ladder_run):
    a = evidence_report.analyse([ladder_run])
    best = a["best_reduction_with_strict_evidence_and_no_detection_loss"]
    assert best[1] == "dedup_budget_prcap_noschema" and best[0] == a["arms"]["dedup_budget_prcap_noschema"]["reduction_mean_pct"]
    text = evidence_report.render(a)
    assert "=== Evidence-preserving compression ===" in text and "not a 99% quality claim" in text


def test_a_condition_that_loses_evidence_can_never_be_the_one_number(tmp_path):
    d = run_experiment(cases=CASES, arm_names=["baseline", "dedup", "combined"], client=Provider(), model="m", repeats=1, out_dir=tmp_path / "r")
    a = evidence_report.analyse([d])
    assert a["arms"]["combined"]["reduction_mean_pct"] > 60 and a["arms"]["combined"]["evidence_strict"] < len(CASES)
    assert a["arms"]["combined"]["detected"] == len(CASES)  # detection alone would have called it a success
    assert a["best_reduction_with_strict_evidence_and_no_detection_loss"][1] == "dedup"


def test_records_from_before_the_strict_fields_existed_are_not_guessed(ladder_run, tmp_path):
    lines = [json.loads(line) for line in (ladder_run / "records.jsonl").read_text(encoding="utf-8").splitlines()]
    old = tmp_path / "old"
    old.mkdir()
    for r in lines:
        for k in ("evidence_strict_required", "evidence_strict_retained", "evidence_strict_missing"):
            r.pop(k)
    (old / "records.jsonl").write_text("\n".join(json.dumps(r) for r in lines), encoding="utf-8")
    (old / "manifest.json").write_text((ladder_run / "manifest.json").read_text(encoding="utf-8"), encoding="utf-8")
    a = evidence_report.analyse([old])
    assert all(s["strict_n"] == 0 for s in a["arms"].values())
    assert a["best_reduction_with_strict_evidence_and_no_detection_loss"] is None
    assert "not recorded" in evidence_report.render(a)


def test_the_cli_writes_report_summary_and_a_per_case_csv_with_the_requested_columns(ladder_run, tmp_path, capsys):
    assert main(["report-evidence", str(ladder_run), "--out", str(tmp_path / "ev")]) == 0
    out = next((tmp_path / "ev").iterdir())
    assert {p.name for p in out.iterdir()} == {"evidence_report.md", "evidence_summary.json", "per_case_evidence.csv"}
    rows = list(csv.DictReader((out / "per_case_evidence.csv").open(encoding="utf-8")))
    assert len(rows) == len(CASES) * len(LADDER_ORDER)
    assert list(rows[0]) == ["run_id", "case_id", "condition", "baseline_input_tokens", "compressed_input_tokens",
                             "reduction_percent", "detection", "evidence_preserved", "evidence_preserved_as_before",
                             "evidence_missing_kinds"]
    assert "Condition | Input Reduction | Detection | Evidence Retention (strict)" in capsys.readouterr().out
