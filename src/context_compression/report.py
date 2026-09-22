"""Summaries of an experiment's records: baseline vs each arm.

Rules that this file enforces:

- "Actual" token numbers come only from provider usage (`usage_source ==
  "provider"`). If an arm has no such records, its actual columns are None
  and the report says NOT MEASURED. An estimate is never substituted.
- The estimated numbers (ceil(chars/4)) are always shown in their own
  columns, labelled as estimates.
- A run made with the offline scripted client (`usage_source == "synthetic"`)
  is labelled SYNTHETIC and no reduction is reported as measured.
- A reduction is never called a success by itself: quality change and lost
  required evidence are reported next to it, and the `reading` column only
  states which of the recorded facts hold.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any

BASELINE = "baseline"


def _mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def _pct_reduction(base: float | None, arm: float | None) -> float | None:
    if base is None or arm is None or base == 0:
        return None
    return round(100.0 * (1.0 - arm / base), 2)


def _cost(rec: dict[str, Any], prices: dict[str, float] | None) -> float | None:
    if not prices or rec.get("usage_source") != "provider":
        return None
    inp, out = rec["input_tokens_actual"], rec["output_tokens_actual"]
    cached = rec.get("cached_input_tokens") or 0
    return ((inp - cached) * prices["input"] + cached * prices.get("cached_input", prices["input"])
            + out * prices["output"]) / 1e6


def _per_case(records: list[dict[str, Any]], field: str) -> dict[str, float]:
    """case_id -> mean of `field` over that case's usable records."""
    acc: dict[str, list[float]] = defaultdict(list)
    for r in records:
        v = r.get(field)
        if v is not None:
            acc[r["case_id"]].append(float(v))
    return {k: sum(v) / len(v) for k, v in acc.items()}


def summarize(records: list[dict[str, Any]], *, prices: dict[str, float] | None = None) -> dict[str, Any]:
    by_arm: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in records:
        by_arm[r["arm"]].append(r)

    synthetic = any(r.get("usage_source") == "synthetic" for r in records)
    ok = {a: [r for r in rs if r["status"] == "ok"] for a, rs in by_arm.items()}

    def measured(rs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [r for r in rs if r.get("usage_source") == "provider"]

    base_ok = ok.get(BASELINE, [])
    base_actual = _per_case(measured(base_ok), "input_tokens_actual")
    base_est = _per_case(base_ok, "input_tokens_estimated")
    for r in records:  # per-record 0/1 so _per_case can average over repeats
        q = r.get("quality")
        r["_detected"] = None if q is None else float(q["detected"])
    base_det = _per_case(base_ok, "_detected")

    arms: dict[str, Any] = {}
    for arm, rs in by_arm.items():
        good = ok[arm]
        m = measured(good)
        actual = _per_case(m, "input_tokens_actual")
        est = _per_case(good, "input_tokens_estimated")
        det = _per_case(good, "_detected")
        common_actual = sorted(set(actual) & set(base_actual))
        common_est = sorted(set(est) & set(base_est))
        common_det = sorted(set(det) & set(base_det))

        actual_reduction = None
        if arm != BASELINE and common_actual and not synthetic:
            actual_reduction = _pct_reduction(
                sum(base_actual[c] for c in common_actual), sum(actual[c] for c in common_actual)
            )
        est_reduction = None
        if arm != BASELINE and common_est:
            est_reduction = _pct_reduction(sum(base_est[c] for c in common_est), sum(est[c] for c in common_est))

        det_rate = _mean([float(r["quality"]["detected"]) for r in good if r["quality"]])
        base_rate = _mean([float(r["quality"]["detected"]) for r in base_ok if r["quality"]])
        quality_delta_pp = None
        if arm != BASELINE and det_rate is not None and base_rate is not None:
            quality_delta_pp = round(100.0 * (det_rate - base_rate), 2)
        lost = sum(1 for c in common_det if det[c] < base_det[c] - 1e-9)
        gained = sum(1 for c in common_det if det[c] > base_det[c] + 1e-9)

        lat = [r["latency_s"] for r in good if r.get("latency_s") is not None and not synthetic]
        base_lat = [r["latency_s"] for r in base_ok if r.get("latency_s") is not None and not synthetic]
        lat_delta = None
        if arm != BASELINE and lat and base_lat:
            lat_delta = round(100.0 * (_mean(lat) / _mean(base_lat) - 1.0), 2)

        cases_seen = {r["case_id"]: r for r in rs}
        evidence_lost_cases = sorted(c for c, r in cases_seen.items() if r["evidence_retained"] < r["evidence_required"])
        costs = [c for c in (_cost(r, prices) for r in good) if c is not None]

        row: dict[str, Any] = {
            "calls": len(rs), "ok": len(good), "errors": sum(1 for r in rs if r["status"] == "error"),
            "skipped_budget": sum(1 for r in rs if r["status"] == "skipped_budget"),
            "kind": rs[0]["baseline_or_compressed"],
            "input_tokens_estimated_mean": None if not est else round(sum(est.values()) / len(est), 1),
            "input_tokens_actual_mean": None if not actual else round(sum(actual.values()) / len(actual), 1),
            "output_tokens_actual_mean": _round(_mean([r["output_tokens_actual"] for r in m if r["output_tokens_actual"] is not None])),
            "cached_input_tokens_mean": _round(_mean([r["cached_input_tokens"] for r in m if r.get("cached_input_tokens") is not None])),
            "latency_s_mean": _round(_mean(lat), 3),
            "token_reduction_actual_pct": actual_reduction,
            "token_reduction_estimated_pct": est_reduction,
            "detection_rate": _round(det_rate, 4),
            "located_rate": _round(_mean([float(r["quality"]["located"]) for r in good if r["quality"]]), 4),
            "format_ok_rate": _round(_mean([float(r["quality"]["format_ok"]) for r in good if r["quality"]]), 4),
            "extra_findings_mean": _round(_mean([float(r["quality"]["extra_findings"]) for r in good if r["quality"]]), 3),
            "quality_delta_pp": quality_delta_pp,
            "cases_lost_vs_baseline": lost, "cases_gained_vs_baseline": gained,
            "latency_delta_pct": lat_delta,
            "cost_per_call_mean": _round(_mean(costs), 6) if costs else None,
            "evidence_lost_cases": evidence_lost_cases,
            "measurement": "SYNTHETIC" if synthetic else ("provider_usage" if len(m) == len(good) and good else "NOT_MEASURED"),
        }
        row["reading"] = _reading(arm, row)
        arms[arm] = row

    # detection by family x arm
    fam: dict[str, dict[str, float | None]] = defaultdict(dict)
    for arm, good in ok.items():
        by_f: dict[str, list[float]] = defaultdict(list)
        for r in good:
            if r["quality"]:
                by_f[r["family"]].append(float(r["quality"]["detected"]))
        for f, xs in by_f.items():
            fam[f][arm] = round(sum(xs) / len(xs), 4)

    cal = None
    if base_actual and base_est and not synthetic:
        common = sorted(set(base_actual) & set(base_est))
        if common:
            cal = round(sum(base_actual[c] for c in common) / sum(base_est[c] for c in common), 3)

    return {
        "measurement_note": (
            "SYNTHETIC: offline scripted client; token counts are estimates, nothing here is a measurement."
            if synthetic else "Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4)."
        ),
        "synthetic": synthetic, "arms": arms, "detection_by_family": fam,
        "actual_over_estimated_input_ratio_baseline": cal,
    }


def _round(x: float | None, nd: int = 1) -> float | None:
    return None if x is None else round(x, nd)


def _reading(arm: str, row: dict[str, Any]) -> str:
    if arm == BASELINE:
        return "reference"
    if row["measurement"] == "SYNTHETIC":
        return "synthetic run: not evidence"
    red = row["token_reduction_actual_pct"]
    if red is None:
        return "actual tokens NOT MEASURED"
    facts = []
    if abs(red) < 1.0:
        facts.append("no material actual-token reduction")
    elif red > 0:
        facts.append(f"actual input tokens -{red}%")
    else:
        facts.append(f"actual input tokens +{-red}% (more)")
    qd = row["quality_delta_pp"]
    if qd is not None:
        if qd <= -10:
            facts.append(f"detection {qd:+.1f}pp (quality loss)")
        elif qd >= 10:
            facts.append(f"detection {qd:+.1f}pp (gain)")
        else:
            facts.append(f"detection {qd:+.1f}pp (within noise for this n)")
    if row["evidence_lost_cases"]:
        facts.append(f"required evidence removed in {len(row['evidence_lost_cases'])} case(s)")
    if row["errors"]:
        facts.append(f"{row['errors']} call error(s)")
    return "; ".join(facts)


def render_markdown(summary: dict[str, Any], manifest: dict[str, Any] | None = None) -> str:
    out: list[str] = ["# Token / Context compression: baseline vs arms", ""]
    if manifest:
        out += [
            f"- experiment: {manifest['experiment_id']}", f"- model: {manifest['model']}",
            f"- cases: {len(manifest['cases'])}, repeats: {manifest['repeats']}, dataset hash: {manifest['dataset_hash']}",
            "",
        ]
    out += [f"**{summary['measurement_note']}**", ""]
    cal = summary["actual_over_estimated_input_ratio_baseline"]
    if cal is not None:
        out += [f"Baseline provider input tokens / estimated (chars/4) = {cal}.", ""]
    hdr = ("| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | "
           "delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |")
    out += [hdr, "|" + "---|" * 13]
    for arm, r in sorted(summary["arms"].items(), key=lambda kv: (kv[1]["kind"] != "baseline", kv[0])):
        out.append(
            f"| {arm} | {r['kind']} | {_f(r['input_tokens_estimated_mean'])} | {_f(r['input_tokens_actual_mean'], 'NOT MEASURED')} | "
            f"{_p(r['token_reduction_actual_pct'])} | {_p(r['token_reduction_estimated_pct'])} | {_f(r['detection_rate'])} | "
            f"{_f(r['quality_delta_pp'])} | {r['cases_lost_vs_baseline']}/{r['cases_gained_vs_baseline']} | "
            f"{_f(r['latency_s_mean'])} | {_p(r['latency_delta_pct'])} | {', '.join(r['evidence_lost_cases']) or '-'} | {r['reading']} |"
        )
    out += ["", "## Detection rate by family", ""]
    arm_names = sorted(summary["arms"], key=lambda a: (a != BASELINE, a))
    out += ["| family | " + " | ".join(arm_names) + " |", "|" + "---|" * (len(arm_names) + 1)]
    for f, d in sorted(summary["detection_by_family"].items()):
        out.append(f"| {f} | " + " | ".join(_f(d.get(a)) for a in arm_names) + " |")
    out += ["", "Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.",
            "Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).", ""]
    return "\n".join(out)


def _f(x: object, none: str = "-") -> str:
    return none if x is None else str(x)


def _p(x: float | None) -> str:
    return "-" if x is None else f"{x}%"
