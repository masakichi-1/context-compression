"""The experiment runner and the report, driven by offline clients."""

from __future__ import annotations

import json

from context_compression.dataset import build_cases
from context_compression.experiment import ARMS, load_records, run_experiment
from context_compression.llm import LLMResult, ScriptedClient
from context_compression.report import render_markdown, summarize
from context_compression.tokens import Usage

CASES = build_cases()[:3]
REQUIRED_FIELDS = {
    "experiment_id", "case_id", "arm", "model", "compression_method", "baseline_or_compressed",
    "input_tokens_estimated", "input_tokens_actual", "output_tokens_actual", "total_tokens_actual",
    "latency_s", "quality", "error", "status", "usage_source", "evidence_required", "evidence_retained",
}


class ProviderLike:
    """Reports provider-style usage: input tokens = chars/4 * 0.9 (a stand-in for a real tokenizer)."""

    def __init__(self, find_when=lambda system, user: True):
        self.find_when = find_when

    def complete(self, *, system, user, model, max_output_tokens):
        n_in = int((len(system) + len(user)) / 4 * 0.9)
        text = json.dumps({"findings": []})
        return LLMResult(True, text, Usage(n_in, 10, n_in + 10, 0, 0, "provider"), 0.5, 1, 200, None, "m", "stop")


def test_a_run_writes_one_complete_record_per_call_and_a_manifest(tmp_path):
    out = run_experiment(cases=CASES, arm_names=["baseline", "symbol_filter"], client=ScriptedClient(lambda s, u: "{}"),
                         model="m", repeats=2, out_dir=tmp_path / "r", synthetic=True, workers=2)
    records = load_records(out)
    assert len(records) == 3 * 2 * 2
    for r in records:
        assert REQUIRED_FIELDS <= set(r)
    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest["planned_calls"] == 12 and manifest["synthetic_client"] is True
    assert manifest["api_key_present_in_records"] is False


def test_the_token_brake_records_skips_instead_of_sending(tmp_path):
    client = ScriptedClient(lambda s, u: "{}")
    out = run_experiment(cases=CASES, arm_names=["baseline"], client=client, model="m", repeats=3,
                         out_dir=tmp_path / "r", max_total_tokens=1, workers=1, synthetic=True)
    records = load_records(out)
    assert client.calls == 1
    assert sum(r["status"] == "skipped_budget" for r in records) == len(records) - 1


def test_a_synthetic_run_is_labelled_and_reports_no_actual_reduction(tmp_path):
    out = run_experiment(cases=CASES, arm_names=["baseline", "combined"], client=ScriptedClient(lambda s, u: "{}"),
                         model="m", repeats=1, out_dir=tmp_path / "r", synthetic=True)
    s = summarize(load_records(out))
    assert s["synthetic"] and s["arms"]["combined"]["token_reduction_actual_pct"] is None
    assert s["arms"]["combined"]["token_reduction_estimated_pct"] > 0  # an estimate is still shown, as an estimate
    assert s["arms"]["combined"]["measurement"] == "SYNTHETIC"
    assert "SYNTHETIC" in render_markdown(s)


def test_provider_usage_gives_an_actual_reduction_next_to_the_estimated_one(tmp_path):
    out = run_experiment(cases=CASES, arm_names=["baseline", "stage_compressed"], client=ProviderLike(), model="m",
                         repeats=1, out_dir=tmp_path / "r")
    s = summarize(load_records(out))
    arm = s["arms"]["stage_compressed"]
    assert arm["measurement"] == "provider_usage"
    assert arm["token_reduction_actual_pct"] > 0 and arm["token_reduction_estimated_pct"] > 0
    assert s["arms"]["baseline"]["input_tokens_actual_mean"] > arm["input_tokens_actual_mean"]
    assert s["actual_over_estimated_input_ratio_baseline"] is not None


def test_no_usage_means_not_measured_and_never_an_estimate_in_its_place(tmp_path):
    class NoUsage:
        def complete(self, **kw):
            return LLMResult(True, '{"findings": []}', None, 0.2, 1, 200, None)

    out = run_experiment(cases=CASES, arm_names=["baseline", "combined"], client=NoUsage(), model="m", repeats=1, out_dir=tmp_path / "r")
    s = summarize(load_records(out))
    arm = s["arms"]["combined"]
    assert arm["measurement"] == "NOT_MEASURED" and arm["input_tokens_actual_mean"] is None
    assert arm["token_reduction_actual_pct"] is None and "NOT MEASURED" in arm["reading"]


def test_quality_loss_and_lost_evidence_are_reported_beside_the_reduction(tmp_path):
    cases = [c for c in build_cases() if c.family in ("trace_at_head", "deep_contract")][:4]

    def finds_only_with_evidence(system, user):
        return None  # replaced below

    class EvidenceAware:
        """Finds the defect iff the request still contains the case's required evidence."""

        def complete(self, *, system, user, model, max_output_tokens):
            for c in cases:
                if c.defect.file in user and all(e in system + user for e in c.required_evidence) and c.pr_title in user:
                    text = json.dumps({"findings": [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                     "description": " ".join(c.defect.keywords)}]})
                    break
            else:
                text = json.dumps({"findings": []})
            n = (len(system) + len(user)) // 4
            return LLMResult(True, text, Usage(n, 5, n + 5, None, None, "provider"), 0.1, 1, 200, None)

    out = run_experiment(cases=cases, arm_names=["baseline", "stage_compressed"], client=EvidenceAware(), model="m",
                         repeats=1, out_dir=tmp_path / "r")
    s = summarize(load_records(out))
    base, comp = s["arms"]["baseline"], s["arms"]["stage_compressed"]
    assert base["detection_rate"] == 1.0
    assert comp["token_reduction_actual_pct"] > 0
    assert comp["evidence_lost_cases"], "these families are built so that compression removes required evidence"
    assert comp["quality_delta_pp"] < 0 and comp["cases_lost_vs_baseline"] >= 1
    assert "quality loss" in comp["reading"] and "evidence removed" in comp["reading"]


def test_every_arm_is_baseline_plus_a_named_change():
    base = ARMS["baseline"].describe()
    assert base == ARMS["baseline"].__class__().describe()  # baseline == PipelineConfig() defaults
    for name, cfg in ARMS.items():
        if name in ("baseline", "combined"):
            continue
        changed = {k for k, v in cfg.describe().items() if v != base[k]}
        assert changed, name
