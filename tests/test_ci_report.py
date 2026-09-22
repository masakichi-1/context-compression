"""The CI-log experiment report: measured CI-section tokens, gates, stage table, per-case file."""

from __future__ import annotations

import csv
import json

import pytest

from context_compression import ci_log, ci_report
from context_compression.cli import main
from context_compression.dataset import build_cases
from context_compression.experiment import CI_CONTROL_ARM, CI_LOG_ARMS, E_ARM, E_CI_ARM, LADDER, run_experiment
from context_compression.llm import LLMResult, ScriptedClient
from context_compression.tokens import Usage

CASES = build_cases()


class Provider:
    """Finds every defect unless told not to; input tokens = chars / 4 * 0.9 so section sizes are visible."""

    def __init__(self, detect: bool = True):
        self.detect = detect

    def complete(self, *, system, user, model, max_output_tokens):
        n = int((len(system) + len(user)) / 4 * 0.9)
        text = json.dumps({"findings": []})
        if self.detect:
            for c in CASES:
                if c.pr_title in user and c.defect.file in user:
                    text = json.dumps({"findings": [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                     "description": " ".join(c.defect.keywords)}]})
                    break
        return LLMResult(True, text, Usage(n, 20, n + 20, 0, 0, "provider"), 0.2, 1, 200, None, "m", "stop")


@pytest.fixture()
def run_dir(tmp_path):
    return run_experiment(cases=CASES, arm_names=CI_LOG_ARMS, client=Provider(), model="m", repeats=1, out_dir=tmp_path / "r")


def test_ci_section_tokens_are_provider_differences_and_the_gate_passes(run_dir):
    a = ci_report.analyse([run_dir])
    assert a["n_runs"] == 1
    assert a["arms"][E_CI_ARM]["reduction_mean_pct"] > a["arms"][E_ARM]["reduction_mean_pct"] > 0
    assert a["per_run"]["Run1"]["f_vs_e_pct"] == round(a["arms"][E_CI_ARM]["reduction_mean_pct"] - a["arms"][E_ARM]["reduction_mean_pct"], 2)
    assert a["ci_log_reduction_mean_pct"] > 80
    g = a["gates"]["Run1"]
    assert g["passes"] and g["clearly_better_than_e"] and g["both_all"]
    assert a["one_number"]["value"] == a["arms"][E_CI_ARM]["reduction_mean_pct"]
    text = ci_report.render(a)
    assert "| Condition | Input reduction | CI-log reduction | Detection | Strict Evidence | CI-line Evidence | Detection+Evidence |" in text
    assert "not a claim about other inputs" in text and "15/15" in text


def test_the_per_case_rows_hold_the_requested_fields_and_measured_ci_numbers(run_dir, tmp_path):
    rows = ci_report.case_rows(ci_report.load_runs([run_dir]))
    assert len(rows) == len(CASES) * 4
    by = {(r["case_id"], r["condition"]): r for r in rows}
    row = by[("CC-A1", E_CI_ARM)]
    e, ctl = by[("CC-A1", E_ARM)], by[("CC-A1", CI_CONTROL_ARM)]
    assert row["ci_section_tokens_original"] == e["input_tokens"] - ctl["input_tokens"]
    assert row["ci_section_tokens_compressed"] == row["input_tokens"] - ctl["input_tokens"]
    assert row["ci_log_reduction_pct"] == round(100 * (1 - row["ci_section_tokens_compressed"] / row["ci_section_tokens_original"]), 2)
    assert e["ci_log_reduction_pct"] == 0.0 and by[("CC-A1", "baseline")]["ci_log_reduction_pct"] is None
    assert by[("CC-A1", CI_CONTROL_ARM)]["ci_line_evidence_retained"] is False  # the control sends no CI output at all
    path = tmp_path / "x.csv"
    assert ci_report.write_case_csv([run_dir], path) == len(rows)
    read = list(csv.DictReader(path.open(encoding="utf-8")))
    assert list(read[0]) == ci_report.CSV_COLUMNS and len(read) == len(rows)
    for col in ("case_id", "condition", "baseline_input_tokens", "input_tokens", "output_tokens", "latency_s",
                "ci_section_tokens_original", "ci_section_tokens_compressed", "ci_log_reduction_pct",
                "total_input_reduction_pct", "detection", "strict_evidence_retained", "detection_and_evidence"):
        assert col in read[0]


def test_a_run_that_misses_a_defect_fails_the_gate_and_yields_no_number(tmp_path):
    d = run_experiment(cases=CASES, arm_names=CI_LOG_ARMS, client=Provider(detect=False), model="m", repeats=1, out_dir=tmp_path / "r")
    a = ci_report.analyse([d])
    g = a["gates"]["Run1"]
    assert not g["detection_all"] and not g["passes"] and a["one_number"]["value"] is None
    assert "did NOT keep" in ci_report.render(a)


def test_a_compressor_that_drops_failure_lines_fails_the_gate_however_small_the_request(tmp_path, monkeypatch):
    def greedy(text, *, min_run=4):
        last = [ln for ln in text.split("\n") if ln.strip()][-1]
        return ci_log.CiLogResult(last, len(text.split("\n")), 1, ((0, 2),))

    monkeypatch.setattr(ci_log, "compress", greedy)
    d = run_experiment(cases=CASES, arm_names=CI_LOG_ARMS, client=Provider(), model="m", repeats=1, out_dir=tmp_path / "r")
    a = ci_report.analyse([d])
    f = a["arms"][E_CI_ARM]
    assert a["arms"][E_CI_ARM]["reduction_mean_pct"] > a["arms"][E_ARM]["reduction_mean_pct"]  # smaller ...
    assert f["detected"] == len(CASES)  # ... and the (fake) model still "detects" everything ...
    assert f["ci_lines"] == len(CASES) - 3 and f["both"] == len(CASES) - 3  # ... but the three failing logs lost evidence
    assert not a["gates"]["Run1"]["passes"] and a["one_number"]["value"] is None


def test_misses_and_total_tokens_are_reported_and_cost_is_only_an_assumed_sensitivity(tmp_path):
    d = run_experiment(cases=CASES, arm_names=CI_LOG_ARMS, client=Provider(detect=False), model="m", repeats=1, out_dir=tmp_path / "r")
    a = ci_report.analyse([d])
    assert len(a["misses"]) == len(CASES) * 4 and a["misses"][0]["said"] == "no findings"
    tt = a["total_tokens"]
    base, f = tt["baseline"], tt[E_CI_ARM]
    assert f["total_mean"] == round(f["input_mean"] + f["output_mean"], 1) and base["total_reduction_pct"] == 0.0
    cost = f["assumed_cost_reduction_pct_by_output_price_ratio"]
    assert set(cost) == {"1", "4", "8"} and cost["1"] == f["total_reduction_pct"] and cost["8"] < cost["1"]  # output does not shrink
    text = ci_report.render(a)
    assert "ASSUMED" in text and "NOT measured" in text and "## Detection by condition, and every miss" in text


def test_the_stage_table_lists_every_rung_then_the_ci_step(run_dir, tmp_path):
    ladder = run_experiment(cases=CASES, arm_names=list(LADDER), client=Provider(), model="m", repeats=1, out_dir=tmp_path / "ladder")
    a = ci_report.analyse([run_dir], [ladder])
    steps = a["stage_table"]["steps"]
    assert [s["arm"] for s in steps] == [*LADDER, E_CI_ARM] and steps[0]["reduction_pct"] == 0.0
    assert all(s["step_pp"] is not None and s["step_pp"] > 0 for s in steps[1:])
    assert steps[-1]["step_pp"] == round(steps[-1]["reduction_pct"] - steps[-2]["reduction_pct"], 2)
    assert a["stage_table"]["same_request_sizes_as_ladder_runs"] == {"baseline": True, E_ARM: True}
    assert "+ CI compression" in ci_report.render(a)


def test_without_ladder_runs_the_stage_table_is_omitted_not_guessed(run_dir):
    a = ci_report.analyse([run_dir])
    assert a["stage_table"] is None and "No earlier ladder runs were given" in ci_report.render(a)


def test_synthetic_records_are_not_evidence(tmp_path):
    d = run_experiment(cases=CASES[:2], arm_names=CI_LOG_ARMS, client=ScriptedClient(lambda s, u: "{}"), model="m", repeats=1,
                       out_dir=tmp_path / "s", synthetic=True)
    a = ci_report.analyse([d])
    assert a["arms"][E_CI_ARM]["n"] == 0 and a["one_number"]["value"] is None
    assert "did NOT keep" in ci_report.render(a)


def test_the_cli_writes_report_summary_and_per_case_file_without_touching_the_old_evidence_dir(run_dir, tmp_path, capsys):
    out = tmp_path / "out"
    assert main(["report-ci", str(run_dir), "--out", str(out)]) == 0
    written = next(out.iterdir())
    assert {p.name for p in written.iterdir()} == {"ci_log_report.md", "ci_log_summary.json", "per_case_ci_log.csv"}
    assert "Detection+Evidence" in capsys.readouterr().out
    assert json.loads((written / "ci_log_summary.json").read_text(encoding="utf-8"))["n_runs"] == 1
