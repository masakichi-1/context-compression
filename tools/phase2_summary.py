"""Assemble summary.json of the real-log / CC-A1 / cost phase from the reports already written (no model calls).

  python tools/phase2_summary.py PHASE_DIR
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SYNTHETIC_REPORT = ROOT / "results" / "ci_log" / "reports" / "20260921T175627Z" / "ci_log_summary.json"


def load(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))


def main(phase: Path) -> None:
    syn, ca1 = load(SYNTHETIC_REPORT), load(phase / "ca1_report" / "ca1_summary.json")
    real, cost = load(phase / "real_logs" / "report" / "real_ci_summary.json"), load(phase / "cost" / "cost_summary.json")
    ablation_path = phase / "ablation_report" / "ablation_summary.json"
    ablation = load(ablation_path) if ablation_path.exists() else None
    e, ci, base = "dedup_budget_prcap_noschema", "dedup_budget_prcap_noschema_cilog", "baseline"
    syn_cost = cost["Synthetic data set (3 runs x 15 cases)"]["arms"]
    ca1_cost = cost["CC-A1 repeated trials (one case)"]["arms"]
    out = {
        "note": "synthetic data set and real logs are reported separately and never mixed",
        "synthetic_15_cases_3_runs": {
            arm: {"input_reduction_pct": syn["arms"][arm]["reduction_mean_pct"], "detected": f"{syn['arms'][arm]['detected']}/{syn['arms'][arm]['n']}",
                  "strict_evidence": f"{syn['arms'][arm]['strict']}/{syn['arms'][arm]['n_evidence_recorded']}",
                  "detection_and_evidence": f"{syn['arms'][arm]['both']}/{syn['arms'][arm]['n_evidence_recorded']}",
                  "cost_reduction_cold_list_price_pct": syn_cost[arm]["cold"].get("reduction_pct"),
                  "cost_reduction_as_billed_pct (cache-state dependent, not comparable)": syn_cost[arm]["as_billed"].get("reduction_pct")}
            for arm in (base, e, ci)
        } | {"ci_log_reduction_pct_provider_measured": syn["ci_log_reduction_mean_pct"]},
        "cc_a1_repeated_trials": {
            "reading": ca1["classification"]["reading"], "clear_pairs": ca1["classification"]["clear_pairs"],
            "arms": {arm: {"trials_ok": ca1["arms"][arm]["ok"], "detected": ca1["arms"][arm]["detected"], "rate": ca1["arms"][arm]["detection_rate"],
                           "ci95": ca1["arms"][arm]["ci95"], "cost_reduction_cold_list_price_pct": ca1_cost[arm]["cold"].get("reduction_pct")}
                     for arm in ca1["arms"]},
            "pairs": ca1["classification"]["pairs"], "what_changed": ca1["what_changed"],
        },
        "real_logs": {
            "groups": real["groups"], "hosted_by_stratum": real["hosted_by_stratum"], "probe": real["probe"], "probe_excluded": real["probe_excluded"],
            "cost_cold_list_price": {k: {a: v["cold"] for a, v in e_["arms"].items()} for k, e_ in cost.items() if k.startswith("Real logs")},
        },
        "prices": cost["CC-A1 repeated trials (one case)"]["prices"],
        "phase_a_ablation": None if ablation is None else {
            "arms": ablation["arms"], "classification": ablation["classification"], "request_deltas": ablation["request_deltas"],
        },
        "phase_b_real_pr": {"status": "BLOCKED", "reason": "see real_pr_feasibility.md: no source combines a real bug-fix PR, "
                            "its CI log, and an independently human-written defect description without authenticated GitHub access"},
    }
    (phase / "summary.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    print(f"wrote {phase / 'summary.json'}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
