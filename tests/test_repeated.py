"""The repeated-run analysis, on records produced by offline provider-like clients."""

from __future__ import annotations

import csv
import json

import pytest

from context_compression import repeated
from context_compression.cli import main
from context_compression.dataset import build_cases
from context_compression.experiment import run_experiment
from context_compression.llm import LLMResult
from context_compression.tokens import Usage

# One case from each family that keeps its evidence under compression (A, B) and the ones that lose it (C, D, E).
CASES = [c for c in build_cases() if c.case_id in ("CC-A1", "CC-B1", "CC-C1", "CC-D1", "CC-E1", "CC-E2")]
ARMS = ["baseline", "combined", "dedup"]


class Provider:
    """input tokens = chars/4 * 0.9; finds the defect iff the request still contains the required
    evidence, except that a case listed in `flaky` is missed in the calls counted by `misses`."""

    def __init__(self, flaky: tuple[str, ...] = (), always_find: bool = False):
        self.flaky, self.always_find, self.calls = flaky, always_find, 0

    def complete(self, *, system, user, model, max_output_tokens):
        self.calls += 1
        n_in = int((len(system) + len(user)) / 4 * 0.9)
        text = json.dumps({"findings": []})
        for c in CASES:
            if c.pr_title in user and c.defect.file in user:
                ok = self.always_find or all(e in system + user for e in c.required_evidence)
                if ok and c.case_id not in self.flaky:
                    text = json.dumps({"findings": [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                     "description": " ".join(c.defect.keywords)}]})
                break
        return LLMResult(True, text, Usage(n_in, 20, n_in + 20, 0, 0, "provider"), 0.25, 1, 200, None, "m", "stop")


def _run(tmp_path, name, client, repeats=1, seed=0):
    return run_experiment(cases=CASES, arm_names=ARMS, client=client, model="m", repeats=repeats, out_dir=tmp_path / name, seed=seed)


def test_runs_are_numbered_and_the_reduction_is_computed_within_each_run(tmp_path):
    d1, d2 = _run(tmp_path, "r1", Provider(), seed=1), _run(tmp_path, "r2", Provider(), seed=2)
    a = repeated.analyse([d1, d2])
    assert a["n_runs"] == 2 and [r["label"] for r in a["runs"]] == ["Run1", "Run2"]
    s = a["arms"]["combined"]
    assert len(s["reduction_per_run_pct"]) == 2 and all(x > 0 for x in s["reduction_per_run_pct"])
    assert s["reduction_mean_pct"] == pytest.approx(sum(s["reduction_per_run_pct"]) / 2, abs=0.01)
    assert a["arms"]["baseline"]["reduction_mean_pct"] is None  # a baseline has no reduction against itself


def test_one_directory_with_several_repeats_gives_several_runs(tmp_path):
    d = _run(tmp_path, "r", Provider(), repeats=3)
    a = repeated.analyse([d])
    assert a["n_runs"] == 3 and all(len(s["reduction_per_run_pct"]) == 3 for s in a["arms"].values())
    assert a["arms"]["baseline"]["n_ok"] == len(CASES) * 3


def test_mean_and_median_input_tokens_come_from_provider_usage(tmp_path):
    a = repeated.analyse([_run(tmp_path, "r", Provider(), repeats=2)])
    s = a["arms"]["baseline"]
    assert s["input_tokens_mean"] > 0 and s["input_tokens_median"] > 0
    assert s["total_tokens_mean"] == pytest.approx(s["input_tokens_mean"] + 20, abs=0.2)


def test_detection_alone_is_not_the_quality_measure(tmp_path):
    """A model that finds every defect even when the evidence was removed: detection stays 100% while
    evidence retention drops, and the two are reported separately."""
    a = repeated.analyse([_run(tmp_path, "r", Provider(always_find=True))])
    comb = a["arms"]["combined"]
    assert comb["detected"] == comb["detection_n"] == len(CASES)
    assert comb["evidence_retention_rate"] < 1.0
    assert comb["records_with_evidence_removed"] > 0
    assert comb["detected_although_evidence_removed"] == comb["records_with_evidence_removed"]
    assert comb["detected_and_evidence_preserved"] < comb["detected"]
    assert a["arms"]["baseline"]["evidence_retention_rate"] == 1.0


def test_a_flaky_case_is_listed_with_what_the_model_said_and_per_run_detection(tmp_path):
    ds = [_run(tmp_path, f"r{i}", Provider(flaky=("CC-A1",) if i == 1 else ()), seed=i) for i in range(3)]
    a = repeated.analyse(ds)
    assert a["arms"]["baseline"]["detection_per_run"] == ["6/6" if i != 1 else "5/6" for i in range(3)]
    fails = [f for f in a["failures"] if f["case_id"] == "CC-A1"]
    assert {f["arm"] for f in fails} == set(ARMS) and all(f["failed"] == 1 and f["of"] == 3 for f in fails)


def test_reproduction_is_judged_against_the_previous_experiment_with_a_stated_tolerance(tmp_path):
    prev = _run(tmp_path, "prev", Provider())
    new = [_run(tmp_path, f"n{i}", Provider(), seed=i) for i in range(2)]
    a = repeated.analyse(new, [prev])
    c = a["previous_comparison"]["combined"]
    assert c["reproduced"] and abs(c["difference_pp"]) <= a["reproduced_tolerance_pp"]
    assert "baseline" not in a["previous_comparison"]


def test_wilson_bound_shows_that_45_of_45_cannot_support_a_99_percent_claim():
    lo = repeated.wilson_lower(45, 45)
    assert 0.90 < lo < 0.93
    assert repeated.wilson_lower(0, 0) is None and repeated.wilson_lower(0, 10) == 0.0


def test_targets_are_printed_but_never_declared_achieved(tmp_path):
    text = repeated.render(repeated.analyse([_run(tmp_path, "r", Provider(always_find=True), repeats=2)]))
    assert "=== Repeated Evaluation ===" in text and "Not declared achieved" in text
    assert "NOT COMPUTABLE" in text and "cannot be supported" in text
    assert "THESE 15 synthetic cases" in text
    for banned in ("achieved the", "target met", "99% achieved"):
        assert banned not in text


def test_the_csv_has_the_requested_columns_one_row_per_case_per_run(tmp_path):
    d = _run(tmp_path, "r", Provider(), repeats=2)
    path = tmp_path / "out.csv"
    n = repeated.write_records_csv([d], path)
    rows = list(csv.DictReader(path.open(encoding="utf-8")))
    assert n == len(rows) == len(CASES) * len(ARMS) * 2
    assert list(rows[0]) == ["run_id", "run_label", "case_id", "condition", "input_tokens", "output_tokens",
                             "total_tokens", "latency", "detection_result", "evidence_preserved", "error_type"]
    assert {r["run_label"] for r in rows} == {"Run1", "Run2"}


def test_errors_are_counted_by_type_and_never_given_token_numbers(tmp_path):
    class Failing:
        def complete(self, **kw):
            return LLMResult(False, None, None, 0.1, 1, 500, "HTTP 500: boom")

    a = repeated.analyse([_run(tmp_path, "r", Failing())])
    s = a["arms"]["baseline"]
    assert s["n_ok"] == 0 and s["errors"] == {"HTTP 500": len(CASES)} and s["input_tokens_mean"] is None


def test_the_cli_writes_the_report_summary_and_csv_and_calls_no_model(tmp_path, capsys):
    d = _run(tmp_path, "r", Provider(), repeats=2)
    assert main(["report-repeated", str(d), "--out", str(tmp_path / "rep")]) == 0
    out = list((tmp_path / "rep").iterdir())[0]
    assert {p.name for p in out.iterdir()} == {"repeated_report.md", "repeated_summary.json", "per_case_records.csv"}
    assert "Condition | Mean Reduction | Run1 | Run2" in capsys.readouterr().out
