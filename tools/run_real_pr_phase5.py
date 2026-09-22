"""Phase B (2026-09-22): run Baseline / E(+CI) / CI-control on real-PR cases and write the report.

Reuses run_experiment / load_records / cost.token_breakdown / ca1_report's stats helpers UNCHANGED --
this script is measurement and reporting glue only, no new compression mechanism.

"E" in this phase's own vocabulary (per the task brief: "E = dedup + token_budget + pr_body_cap +
no_schema_example + 修正済みdedup tie-break + 既存CI compression") is the codebase's
`dedup_budget_prcap_noschema_cilog` arm (dedup-fixed, CI-compressed) -- NOT the bare `E_ARM` used in
earlier phase reports, which excludes CI compression. A third arm, the matching no-CI control, is run
too so the CI-log token reduction can be measured the same way phase 2 measured it (by subtraction of
provider-measured totals), not estimated.

  python tools/run_real_pr_phase5.py --cases-dir DIR --key-file FILE --out OUT_DIR [--repeats 2]
                                      [--prices-file FILE] [--max-total-tokens N] [--model gpt-5.6-luna]
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from context_compression import ca1_report, cost  # noqa: E402
from context_compression.cli import load_key  # noqa: E402
from context_compression.experiment import E_CI_ARM, CI_CONTROL_ARM, load_records, run_experiment  # noqa: E402
from context_compression.llm import OpenAIChatClient  # noqa: E402
from context_compression.model import Case  # noqa: E402

ARMS_USED = ["baseline", E_CI_ARM, CI_CONTROL_ARM]


def load_cases(cases_dir: Path) -> list[Case]:
    cases = []
    for p in sorted(cases_dir.glob("*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        cases.append(Case.from_dict(d))
    return cases


def _stats(xs: list[float]) -> dict[str, float | None]:
    if not xs:
        return {"mean": None, "median": None, "min": None, "max": None, "n": 0}
    return {"mean": statistics.mean(xs), "median": statistics.median(xs), "min": min(xs), "max": max(xs), "n": len(xs)}


def analyse(records: list[dict], cases: list[Case]) -> dict:
    by_arm: dict[str, list[dict]] = {a: [r for r in records if r["arm"] == a and r["status"] == "ok"] for a in ARMS_USED}
    errors = [r for r in records if r["status"] != "ok"]

    per_arm_summary = {}
    for arm, rows in by_arm.items():
        inp = [r["input_tokens_actual"] for r in rows if r["input_tokens_actual"] is not None]
        out = [r["output_tokens_actual"] for r in rows if r["output_tokens_actual"] is not None]
        tot = [r["total_tokens_actual"] for r in rows if r["total_tokens_actual"] is not None]
        lat = [r["latency_s"] for r in rows if r["latency_s"] is not None]
        detected = [r for r in rows if r.get("quality") and r["quality"]["detected"]]
        strict_ok = [r for r in rows if r["evidence_strict_required"] > 0 and r["evidence_strict_retained"] == r["evidence_strict_required"]]
        strict_denom = [r for r in rows if r["evidence_strict_required"] > 0]
        broad_ok = [r for r in rows if r["evidence_required"] > 0 and r["evidence_retained"] == r["evidence_required"]]
        broad_denom = [r for r in rows if r["evidence_required"] > 0]
        det_and_strict = [r for r in detected if r["evidence_strict_required"] == 0 or r["evidence_strict_retained"] == r["evidence_strict_required"]]
        per_arm_summary[arm] = {
            "n_ok": len(rows), "n_error": len([r for r in records if r["arm"] == arm]) - len(rows),
            "input_tokens": _stats(inp), "output_tokens": _stats(out), "total_tokens": _stats(tot), "latency_s": _stats(lat),
            "detection_rate": (len(detected), len(rows)),
            "strict_evidence_rate": (len(strict_ok), len(strict_denom)),
            "broad_evidence_rate": (len(broad_ok), len(broad_denom)),
            "detection_and_strict_evidence_rate": (len(det_and_strict), len(rows)),
        }

    def mean_or_none(arm: str, field: str) -> float | None:
        s = per_arm_summary[arm][field]["mean"]
        return s

    input_reduction_pct = None
    b, e = mean_or_none("baseline", "input_tokens"), mean_or_none(E_CI_ARM, "input_tokens")
    if b and e is not None:
        input_reduction_pct = (b - e) / b * 100

    # CI-log token reduction by subtraction of provider-measured totals (same method as phase 2):
    # E(+CI) total minus the matching no-CI control's total = the CI section's measured size.
    ci_reduction = None
    e_tot, ctrl_tot = mean_or_none(E_CI_ARM, "total_tokens"), mean_or_none(CI_CONTROL_ARM, "total_tokens")
    b_tot = mean_or_none("baseline", "total_tokens")
    ci_section_e = None
    ci_section_baseline_est = None
    if e_tot is not None and ctrl_tot is not None:
        ci_section_e = e_tot - ctrl_tot  # tokens attributable to the (compressed) CI section, in E
    # detection Fisher/Newcombe: baseline vs E(+CI)
    bd, bn = per_arm_summary["baseline"]["detection_rate"]
    ed, en = per_arm_summary[E_CI_ARM]["detection_rate"]
    fisher_p = ca1_report.fisher_two_sided(bd, bn, ed, en) if bn and en else None
    diff, lo, hi = ca1_report.newcombe_diff(ed, en, bd, bn) if bn and en else (None, None, None)

    return {
        "n_cases": len(cases), "arms": ARMS_USED, "e_arm_used": E_CI_ARM, "ci_control_arm_used": CI_CONTROL_ARM,
        "per_arm": per_arm_summary, "n_errors_total": len(errors),
        "input_reduction_pct_mean_basis": input_reduction_pct,
        "ci_section_tokens_mean_E": ci_section_e,
        "detection_diff_E_minus_baseline_pp": None if diff is None else diff * 100,
        "detection_diff_95ci_pp": None if lo is None else (lo * 100, hi * 100),
        "detection_fisher_p": fisher_p,
    }


def per_pr_csv_rows(records: list[dict], cases: list[Case]) -> list[dict]:
    rows = []
    for r in records:
        if r["status"] != "ok":
            rows.append({
                "case_id": r["case_id"], "arm": r["arm"], "repeat": r["repeat"], "status": r["status"],
                "error": r.get("error"),
            })
            continue
        q = r.get("quality") or {}
        rows.append({
            "case_id": r["case_id"], "arm": r["arm"], "repeat": r["repeat"], "status": "ok",
            "input_tokens_actual": r["input_tokens_actual"], "output_tokens_actual": r["output_tokens_actual"],
            "total_tokens_actual": r["total_tokens_actual"], "latency_s": r["latency_s"],
            "detected": q.get("detected"), "located": q.get("located"), "format_ok": q.get("format_ok"),
            "evidence_strict_required": r["evidence_strict_required"], "evidence_strict_retained": r["evidence_strict_retained"],
            "evidence_required": r["evidence_required"], "evidence_retained": r["evidence_retained"],
        })
    return rows


def write_csv(rows: list[dict], path: Path) -> None:
    import csv
    if not rows:
        path.write_text("", encoding="utf-8", newline="\n")
        return
    fields = sorted({k for row in rows for k in row})
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        for row in rows:
            w.writerow(row)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases-dir", required=True)
    ap.add_argument("--key-file")
    ap.add_argument("--model", default="gpt-5.6-luna")
    ap.add_argument("--repeats", type=int, default=2)
    ap.add_argument("--out", required=True)
    ap.add_argument("--prices-file")
    ap.add_argument("--max-total-tokens", type=int, default=None)
    ap.add_argument("--seed", type=int, default=20260922)
    args = ap.parse_args()

    cases = load_cases(Path(args.cases_dir))
    if not cases:
        print("no cases found", file=sys.stderr)
        return 2
    key = load_key(args.key_file)
    if not key:
        print("no API key: pass --key-file or set OPENAI_API_KEY.", file=sys.stderr)
        return 2
    client = OpenAIChatClient(key)
    out_dir = Path(args.out)
    run_dir = run_experiment(
        cases=cases, arm_names=ARMS_USED, client=client, model=args.model, repeats=args.repeats,
        out_dir=out_dir / "runs", max_total_tokens=args.max_total_tokens, seed=args.seed,
        progress=lambda msg: print(msg, file=sys.stderr),
    )
    records = load_records(run_dir)
    a = analyse(records, cases)
    (out_dir / "summary.json").write_text(json.dumps(a, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    write_csv(per_pr_csv_rows(records, cases), out_dir / "per_pr.csv")

    prices = cost.Prices.from_json(Path(args.prices_file)) if args.prices_file else None
    cost_summary = cost.summarise(records, ARMS_USED, prices, baseline="baseline")
    (out_dir / "cost.json").write_text(json.dumps(cost_summary, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    (out_dir / "cost.md").write_text(cost.render("Real PR cost (phase 5)", cost_summary), encoding="utf-8", newline="\n")

    print(json.dumps(a, indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
