"""Phase A: per-mechanism ablation of E on CC-A1 -- classification rule, report, CLI."""

from __future__ import annotations

import csv
import json
import threading

import pytest

from context_compression import e_ablation
from context_compression.cli import main
from context_compression.dataset import build_cases
from context_compression.e_ablation import ARMS, LABEL, MECHANISMS, classify_mechanism
from context_compression.experiment import E_ARM, run_experiment
from context_compression.llm import LLMResult
from context_compression.repeated import BASELINE
from context_compression.tokens import Usage

A1 = [c for c in build_cases() if c.case_id == "CC-A1"]


def test_classify_needs_baseline_and_e():
    with pytest.raises(ValueError):
        classify_mechanism({"dedup": (5, 10)})


def test_not_shown_alone_when_the_mechanism_matches_baseline():
    c = classify_mechanism({BASELINE: (95, 100), E_ARM: (60, 100), "dedup": (94, 100), "token_budget": (10, 10),
                            "pr_body_cap": (10, 10), "no_schema_example": (10, 10)})
    assert c["mechanisms"]["dedup"]["reading"] == "NOT_SHOWN_ALONE"
    assert "dedup" not in c["mechanisms_dropping_alone"]


def test_strong_when_the_mechanism_alone_drops_to_es_rate():
    c = classify_mechanism({BASELINE: (95, 100), E_ARM: (60, 100), "no_schema_example": (58, 100),
                            "dedup": (10, 10), "token_budget": (10, 10), "pr_body_cap": (10, 10)})
    assert c["mechanisms"]["no_schema_example"]["reading"] == "STRONG"
    assert c["strong_candidates"] == ["no_schema_example"]
    assert c["mechanisms_dropping_alone"] == ["no_schema_example"]


def test_partial_when_the_mechanism_drops_but_not_all_the_way_to_e():
    c = classify_mechanism({BASELINE: (98, 100), E_ARM: (40, 100), "pr_body_cap": (75, 100),
                            "dedup": (10, 10), "token_budget": (10, 10), "no_schema_example": (10, 10)})
    assert c["mechanisms"]["pr_body_cap"]["reading"] == "PARTIAL"
    assert "pr_body_cap" in c["mechanisms_dropping_alone"] and "pr_body_cap" not in c["strong_candidates"]


def test_a_mechanism_with_no_trials_is_reported_not_guessed():
    c = classify_mechanism({BASELINE: (95, 100), E_ARM: (60, 100), "dedup": (10, 10), "token_budget": (10, 10), "pr_body_cap": (10, 10)})
    assert c["mechanisms"]["no_schema_example"] == {"reading": "NO_DATA"}


class SchemaSensitiveProvider:
    """Misses the defect (reports a NameError instead) on every 2nd call whose request has NO schema example in the
    system prompt; always detects when the schema example is present. This makes the detection gap track exactly
    the one property `no_schema_example` and E share and the other three arms do not.

    `run_experiment` calls `complete()` concurrently from a thread pool (default `workers=4`), so the counter
    below needs a lock: `+=` on a plain int is a non-atomic load/add/store, and without the lock two threads can
    race and lose an update, shifting which calls land on an even count -- flaky, low-probability, seen in CI."""

    def __init__(self):
        self.seen_no_schema = 0
        self._lock = threading.Lock()

    def complete(self, *, system, user, model, max_output_tokens):
        c = A1[0]
        n = len(system + user) // 4
        has_example = "Example of a valid response" in system
        miss = False
        if not has_example:
            with self._lock:
                self.seen_no_schema += 1
                miss = self.seen_no_schema % 2 == 0
        if miss:
            findings = [{"file": c.defect.file, "line": c.defect.line, "severity": "high", "description": "NameError: not imported"}]
        else:
            findings = [{"file": c.defect.file, "line": c.defect.line, "severity": "high", "description": " ".join(c.defect.keywords)}]
        return LLMResult(True, json.dumps({"findings": findings}), Usage(n, 20, n + 20, n // 2, 0, "provider"), 0.1, 1, 200, None, "m", "stop")


@pytest.fixture()
def run_dirs(tmp_path):
    # workers=1: SchemaSensitiveProvider's miss/hit split depends on which specific calls land on an
    # even vs odd count of its shared counter. The lock in SchemaSensitiveProvider only stops that
    # counter from losing updates (a real race); it does NOT make the SPLIT between the no_schema_example
    # and E arms deterministic, because run_experiment's default workers=4 lets tasks from both arms
    # interleave in a real, OS-scheduled (non-deterministic) order even though the task LIST itself is
    # seeded. Two arms sharing one instance's counter need strictly sequential execution -- matching the
    # shuffled task-list order -- for the classification (STRONG vs PARTIAL) to be reproducible.
    d = run_experiment(cases=A1, arm_names=list(ARMS), client=SchemaSensitiveProvider(), model="m", repeats=20,
                        out_dir=tmp_path / "b1", seed=5, workers=1)
    return [d]


def test_trials_cover_all_six_arms(run_dirs):
    rows = e_ablation.trials(run_dirs)
    assert {r["condition"] for r in rows} == set(ARMS)
    assert len(rows) == 6 * 20


def test_the_schema_only_effect_is_correctly_attributed_to_no_schema_example_and_not_the_others(run_dirs):
    a = e_ablation.analyse(run_dirs)
    assert set(a["arms"]) == set(ARMS)
    m = a["classification"]["mechanisms"]
    assert m["no_schema_example"]["reading"] == "STRONG"
    assert m["dedup"]["reading"] == "NOT_SHOWN_ALONE" and m["token_budget"]["reading"] == "NOT_SHOWN_ALONE" and m["pr_body_cap"]["reading"] == "NOT_SHOWN_ALONE"
    assert a["classification"]["strong_candidates"] == ["no_schema_example"]
    text = e_ablation.render(a)
    assert "Per-mechanism reading" in text and "STRONG" in text and "byte-level facts" in text


def test_request_deltas_are_computed_from_the_real_pipeline():
    d = e_ablation._mechanism_deltas()
    assert set(d) == set(MECHANISMS)
    assert d["no_schema_example"]["system_identical_to_baseline"] is False  # the schema example is in the system prompt
    assert d["no_schema_example"]["user_identical_to_baseline"] is True
    assert d["pr_body_cap"]["system_identical_to_baseline"] is True  # the PR cap only touches the user message


def test_arms_dedup_now_keeps_the_real_import_and_hides_the_decoy_on_cc_a1():
    """ARMS["dedup"] (and its ladder descendants) carry dedup_path_aware=True since the 2026-09-22 fix: both
    pricing/catalog.py and legacy/catalog.py import `unit_price` and are byte-identical, so both are
    'confirmed' (the check matches the imported NAME against the diff, not which import statement is used);
    the fix keeps the file closest in directory to the changed file (pricing/service.py -> pricing/catalog.py)
    over the decoy (legacy/catalog.py), the opposite of the pre-fix alphabetical tie-break this test used to
    lock in."""
    d = e_ablation._mechanism_deltas("CC-A1")["dedup"]
    assert d["hidden_by_dedup"] == [{"path": "legacy/catalog.py", "confirmed": True, "kept_instead": "pricing/catalog.py"}]


def test_the_pre_fix_alphabetical_tie_break_still_exists_when_dedup_path_aware_is_off():
    """The plain PipelineConfig(dedup=True) default (dedup_path_aware=False, what test_parity.py's oracle
    comparison uses) still reproduces the pre-fix behavior on CC-A1, so the parity comparison is unaffected."""
    from context_compression.dataset import build_cases
    from context_compression.pipeline import PipelineConfig, build_bundle

    case = {c.case_id: c for c in build_cases()}["CC-A1"]
    bundle = build_bundle(case, PipelineConfig(dedup=True))  # dedup_path_aware defaults to False
    hidden = [r.path for r in bundle.related if r.note and "duplicate content of" in r.note]
    assert hidden == ["pricing/catalog.py"]  # the pre-fix, alphabetical-tie-break outcome


def test_dedups_fixed_tie_break_does_not_regress_cc_a2_which_was_already_correct():
    """CC-A2 already kept the non-decoy file under plain alphabetical order (inventory < legacy); the fix must
    not change that."""
    d2 = e_ablation._mechanism_deltas("CC-A2")["dedup"]
    assert d2["hidden_by_dedup"] == [{"path": "legacy/stock.py", "confirmed": True, "kept_instead": "inventory/stock.py"}]


def test_dedups_fixed_tie_break_also_corrects_cc_a3():
    d3 = e_ablation._mechanism_deltas("CC-A3")["dedup"]
    assert d3["hidden_by_dedup"] == [{"path": "legacy/directory.py", "confirmed": True, "kept_instead": "users/directory.py"}]


def test_the_report_text_describes_whichever_dedup_behaviour_is_actually_active():
    fixed = e_ablation.render(e_ablation.analyse([]))  # empty run: still exercises _mechanism_deltas() against live ARMS
    assert "2026-09-22 path-aware fix" in fixed and "keeps `pricing/catalog.py`" in fixed
    assert "arbitrary alphabetical order, not a decoy preference" not in fixed


def test_the_cli_writes_the_ablation_report(run_dirs, tmp_path, capsys):
    out = tmp_path / "out"
    assert main(["report-ablation", *[str(d) for d in run_dirs], "--out", str(out)]) == 0
    assert {p.name for p in out.iterdir()} == {"ablation_report.md", "ablation_summary.json", "ablation_trials.csv"}
    rows = list(csv.DictReader((out / "ablation_trials.csv").open(encoding="utf-8")))
    assert len(rows) == 120 and {r["condition"] for r in rows} == set(ARMS)
    shown = capsys.readouterr().out
    assert "Phase A" in shown and "120 trials" in shown


def test_labels_cover_every_arm():
    assert set(LABEL) == set(ARMS)
