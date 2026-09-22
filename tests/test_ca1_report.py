"""CC-A1 repeated trials: statistics, the pre-declared reading, and the report."""

from __future__ import annotations

import csv
import json
from fractions import Fraction
from math import comb

import pytest

from context_compression import ca1_report
from context_compression.ca1_report import classify, fisher_two_sided, newcombe_diff, wilson
from context_compression.cli import main
from context_compression.dataset import build_cases
from context_compression.experiment import CI_CONTROL_ARM, CI_LOG_ARMS, E_ARM, E_CI_ARM, run_experiment
from context_compression.llm import LLMResult
from context_compression.tokens import Usage

A1 = [c for c in build_cases() if c.case_id == "CC-A1"]


def brute_fisher(k1, n1, k2, n2):
    total, hits = n1 + n2, k1 + k2
    prob = lambda a: Fraction(comb(n1, a) * comb(n2, hits - a), comb(total, hits))  # noqa: E731
    p_obs = prob(k1)
    return float(sum(p for a in range(max(0, hits - n2), min(n1, hits) + 1) if (p := prob(a)) <= p_obs))


@pytest.mark.parametrize("args", [(3, 10, 7, 10), (0, 10, 10, 10), (5, 5, 0, 5), (88, 100, 78, 99), (97, 98, 88, 100), (4, 9, 4, 9)])
def test_fisher_matches_an_exact_enumeration(args):
    assert fisher_two_sided(*args) == pytest.approx(brute_fisher(*args), rel=1e-9)


def test_wilson_and_newcombe_are_sane():
    lo, hi = wilson(88, 100)
    assert 0.79 < lo < 0.81 and 0.92 < hi < 0.94 and wilson(0, 0) == (0.0, 1.0)
    d, lo, hi = newcombe_diff(78, 99, 88, 100)
    assert d < 0 and lo < d < hi and hi > 0  # the interval for E+CI - E includes 0 at these counts
    d2, lo2, hi2 = newcombe_diff(97, 98, 88, 100)
    assert lo2 > 0  # baseline vs E is clearly different


def test_the_reading_rule_all_similar():
    assert classify({a: (85, 100) for a in ca1_report.ARMS})["reading"] == "ALL_SIMILAR"
    assert classify({a: (8, 10) for a in ca1_report.ARMS})["reading"] == "ALL_SIMILAR"  # too few trials to separate anything


def test_the_reading_rule_only_e_plus_ci_worse_or_better():
    worse = {"baseline": (90, 100), E_ARM: (90, 100), E_CI_ARM: (50, 100), CI_CONTROL_ARM: (90, 100)}
    assert classify(worse)["reading"] == "E_CI_ONLY_WORSE"
    better = {"baseline": (60, 100), E_ARM: (60, 100), E_CI_ARM: (99, 100), CI_CONTROL_ARM: (60, 100)}
    assert classify(better)["reading"] == "E_CI_ONLY_BETTER"


def test_a_difference_that_also_separates_conditions_without_the_ci_compression_is_not_attributed_to_it():
    seen = {"baseline": (97, 98), E_ARM: (88, 100), E_CI_ARM: (78, 99), CI_CONTROL_ARM: (85, 100)}  # the observed counts
    c = classify(seen)
    assert c["reading"] == "OTHER_DIFFERENCES"
    assert "baseline vs E" in c["clear_pairs"] and not any(p["clear"] for p in c["pairs"] if {p["a"], p["b"]} == {E_ARM, E_CI_ARM})


class Provider:
    """Detects the defect except when `miss` says otherwise; input tokens = chars / 4."""

    def __init__(self, miss=lambda user, n: False):
        self.miss, self.n = miss, 0

    def complete(self, *, system, user, model, max_output_tokens):
        self.n += 1
        c = A1[0]
        findings = [] if self.miss(user, self.n) else [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                       "description": " ".join(c.defect.keywords)}]
        if not findings:
            findings = [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                         "description": "`unit_price` is not imported, so this raises NameError"}]
        n = len(system + user) // 4
        return LLMResult(True, json.dumps({"findings": findings}), Usage(n, 20, n + 20, n // 2, 0, "provider"), 0.2, 1, 200, None, "m", "stop")


@pytest.fixture()
def run_dirs(tmp_path):
    return [run_experiment(cases=A1, arm_names=CI_LOG_ARMS, client=Provider(lambda u, n: n % 5 == 0), model="m", repeats=5,
                           out_dir=tmp_path / f"b{i}", seed=i) for i in (1, 2)]


def test_trials_are_read_from_every_batch_and_carry_the_requested_fields(run_dirs, tmp_path):
    rows = ca1_report.trials(run_dirs)
    assert len(rows) == 2 * 4 * 5 and {r["batch"] for r in rows} == {1, 2}
    r = rows[0]
    assert {"detected", "input_tokens", "output_tokens", "latency_s", "strict_evidence_retained", "model_output", "cached_input_tokens"} <= set(r)
    path = tmp_path / "t.csv"
    assert ca1_report.write_trials_csv(rows, path) == len(rows)
    read = list(csv.DictReader(path.open(encoding="utf-8")))
    assert list(read[0]) == ca1_report.CSV_COLUMNS and json.loads(read[0]["model_output"])["findings"]


def test_the_analysis_counts_detections_and_a_missing_import_claim_per_condition(run_dirs):
    a = ca1_report.analyse(run_dirs)
    total_misses = sum(s["misses"] for s in a["arms"].values())
    assert total_misses == 8 and sum(s["miss_claims_missing_import"] for s in a["arms"].values()) == total_misses
    for arm, s in a["arms"].items():
        assert s["ok"] == 10 and s["detected"] == 10 - s["misses"] and len(s["input_tokens_distinct"]) == 1
    assert a["arms"][CI_CONTROL_ARM]["strict_evidence"] == 0  # the control sends no CI output: its CI evidence is gone
    assert a["arms"][E_CI_ARM]["strict_evidence"] == 10 and a["arms"][E_CI_ARM]["ci_line_evidence"] == 10


def test_trials_skipped_by_the_token_brake_are_not_counted_as_misses(tmp_path):
    d = run_experiment(cases=A1, arm_names=CI_LOG_ARMS, client=Provider(), model="m", repeats=3, out_dir=tmp_path / "r", max_total_tokens=1)
    a = ca1_report.analyse([d])
    assert sum(s["ok"] for s in a["arms"].values()) < 12 and sum(s["errors"] for s in a["arms"].values()) > 0
    assert all(s["detected"] <= s["ok"] for s in a["arms"].values())


def test_what_changed_is_computed_from_the_real_requests():
    w = ca1_report.what_changed_for_ca1()
    assert w["same_before_ci_section"] is True
    assert w["import_line_visible_in_request"] is False and w["service_file_shown_as_related"] is False
    assert w["ci_section_mentions"]["import"] == (0, 0) and w["counts"]["unit_price"][0] == w["counts"]["unit_price"][1]


def test_the_report_and_the_cli_write_their_files(run_dirs, tmp_path, capsys):
    text = ca1_report.render(ca1_report.analyse(run_dirs, ca1_report.what_changed_for_ca1()))
    assert "Reading (rule fixed before looking)" in text and "Newcombe" in text and "not a causal claim" in text
    out = tmp_path / "out"
    assert main(["report-ca1", *[str(d) for d in run_dirs], "--out", str(out)]) == 0
    assert {p.name for p in out.iterdir()} == {"ca1_report.md", "ca1_summary.json", "ca1_trials.csv"}
    shown = capsys.readouterr().out
    assert "Reading (rule fixed before looking)" in shown and "wrote" in shown and "40 trials" in shown
    assert len(list(csv.DictReader((out / "ca1_trials.csv").open(encoding="utf-8")))) == 40
