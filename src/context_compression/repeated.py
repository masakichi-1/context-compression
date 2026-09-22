"""Analysis of repeated runs of the SAME experiment.

Reads records.jsonl files that already exist; it never runs a model and never changes what a run
measures. A "run" is one repeat of the full case x arm grid (one records.jsonl can hold several
repeats; several directories give several runs). Runs are numbered Run1..RunN in directory order.

Rules kept from report.py:
- token numbers are provider-reported usage only; a record without provider usage contributes
  nothing to a token statistic (it is counted as an error / missing, never estimated);
- detection alone is not the quality measure: "evidence preserved" (the case's required evidence is
  still in the request) and "detected although evidence was removed" are reported separately;
- targets (>=70% input reduction, >=99% quality retention, >=60% cost reduction) are printed next to
  the measured value and are never declared achieved by this file.
"""

from __future__ import annotations

import csv
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

BASELINE = "baseline"
KEY_ARMS = ("baseline", "combined", "stage_compressed", "token_budget", "symbol_filter", "dedup")
REPRODUCED_TOLERANCE_PP = 2.0  # |new mean - previous| and the spread across new runs, in percentage points


def wilson_lower(k: int, n: int, z: float = 1.96) -> float | None:
    """Lower end of the 95% Wilson interval for k successes in n trials (None when n == 0)."""
    if n == 0:
        return None
    p = k / n
    denom = 1 + z * z / n
    centre = p + z * z / (2 * n)
    margin = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (centre - margin) / denom)


def load_runs(dirs: list[Path]) -> list[dict[str, Any]]:
    """One dict per run: label, run_id, records, model. Directories are taken in the order given; within
    a directory, repeats in increasing order."""
    runs: list[dict[str, Any]] = []
    for d in dirs:
        manifest = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
        with (d / "records.jsonl").open(encoding="utf-8") as fh:
            records = [json.loads(line) for line in fh if line.strip()]
        by_repeat: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for r in records:
            by_repeat[r["repeat"]].append(r)
        for repeat in sorted(by_repeat):
            runs.append({
                "run_id": f"{manifest['experiment_id']}#r{repeat}", "records": by_repeat[repeat],
                "model": manifest["model"], "dir": str(d),
            })
    for i, run in enumerate(runs, start=1):
        run["label"] = f"Run{i}"
    return runs


def _usable(r: dict[str, Any]) -> bool:
    return r["status"] == "ok" and r.get("usage_source") == "provider"


def _preserved(r: dict[str, Any]) -> bool:
    return r["evidence_retained"] >= r["evidence_required"]


def _per_case(records: list[dict[str, Any]], arm: str, field: str) -> dict[str, float]:
    acc: dict[str, list[float]] = defaultdict(list)
    for r in records:
        if r["arm"] == arm and _usable(r) and r.get(field) is not None:
            acc[r["case_id"]].append(float(r[field]))
    return {c: sum(v) / len(v) for c, v in acc.items()}


def run_reduction(records: list[dict[str, Any]], arm: str, field: str = "input_tokens_actual") -> float | None:
    """Percent reduction of `field` for `arm` against the baseline, within ONE run, over the cases both have."""
    base, cur = _per_case(records, BASELINE, field), _per_case(records, arm, field)
    common = sorted(set(base) & set(cur))
    if arm == BASELINE or not common:
        return None
    b, c = sum(base[k] for k in common), sum(cur[k] for k in common)
    return None if b == 0 else round(100.0 * (1.0 - c / b), 2)


def _mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def _r(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(x, nd)


def summarize_arm(runs: list[dict[str, Any]], arm: str) -> dict[str, Any]:
    recs = [r for run in runs for r in run["records"] if r["arm"] == arm]
    ok = [r for r in recs if r["status"] == "ok"]
    usable = [r for r in ok if _usable(r)]
    quality = [r for r in ok if r.get("quality")]
    det = [bool(r["quality"]["detected"]) for r in quality]
    preserved = [_preserved(r) for r in ok]
    strict = [bool(r["quality"]["detected"]) and _preserved(r) for r in quality]
    lost = [r for r in quality if not _preserved(r)]
    inputs = [float(r["input_tokens_actual"]) for r in usable]
    totals = [float(r["total_tokens_actual"]) for r in usable]
    lat = [float(r["latency_s"]) for r in ok if r.get("latency_s") is not None]
    reductions = [run_reduction(run["records"], arm) for run in runs]
    total_reductions = [run_reduction(run["records"], arm, "total_tokens_actual") for run in runs]
    red = [x for x in reductions if x is not None]
    tred = [x for x in total_reductions if x is not None]
    errors = Counter(
        (r.get("error") or r["status"]).split(":")[0][:60] for r in recs if r["status"] != "ok"
    )
    n = len(quality)
    return {
        "n_requests": len(recs), "n_ok": len(ok), "errors": dict(errors),
        "input_tokens_mean": _r(_mean(inputs), 1), "input_tokens_median": _r(statistics.median(inputs), 1) if inputs else None,
        "total_tokens_mean": _r(_mean(totals), 1),
        "output_tokens_mean": _r(_mean([float(r["output_tokens_actual"]) for r in usable]), 1),
        "reduction_per_run_pct": reductions, "reduction_mean_pct": _r(_mean(red)),
        "reduction_min_pct": min(red) if red else None, "reduction_max_pct": max(red) if red else None,
        "total_token_reduction_mean_pct": _r(_mean(tred)),
        "detected": sum(det), "detection_n": n, "detection_rate": _r(sum(det) / n if n else None, 4),
        "detection_per_run": [
            f"{sum(bool(r['quality']['detected']) for r in run['records'] if r['arm'] == arm and r.get('quality'))}/"
            f"{sum(1 for r in run['records'] if r['arm'] == arm and r.get('quality'))}" for run in runs
        ],
        "detection_ci95_lower": _r(wilson_lower(sum(det), n), 4),
        "evidence_retention_rate": _r(sum(preserved) / len(preserved) if preserved else None, 4),
        "detected_and_evidence_preserved": sum(strict), "strict_rate": _r(sum(strict) / n if n else None, 4),
        "records_with_evidence_removed": len(lost),
        "detected_although_evidence_removed": sum(bool(r["quality"]["detected"]) for r in lost),
        "latency_s_mean": _r(_mean(lat), 3), "latency_s_median": _r(statistics.median(lat), 3) if lat else None,
        "cached_input_tokens_mean": _r(_mean([float(r["cached_input_tokens"]) for r in usable if r.get("cached_input_tokens") is not None]), 1),
    }


def case_failures(runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every (arm, case) whose detection failed in at least one run, with what the model said instead."""
    grid: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for run in runs:
        for r in run["records"]:
            if r["status"] == "ok" and r.get("quality"):
                grid[(r["arm"], r["case_id"])].append(r)
    out = []
    for (arm, case), rs in sorted(grid.items()):
        failed = [r for r in rs if not r["quality"]["detected"]]
        if not failed:
            continue
        said = ""
        try:
            f = json.loads(failed[0]["response_text"])["findings"]
            said = str(f[0].get("description", ""))[:140] if f else "(no findings)"
        except Exception:  # noqa: BLE001
            said = "(unparseable)"
        out.append({"arm": arm, "case_id": case, "failed": len(failed), "of": len(rs),
                    "located_in_failures": sum(bool(r["quality"]["located"]) for r in failed),
                    "evidence_preserved": all(_preserved(r) for r in rs), "first_failure_said": said})
    return out


def wilson_note(k: int, n: int) -> str:
    lo = wilson_lower(k, n)
    return "n/a" if lo is None else f"{k}/{n}, 95% lower bound {100 * lo:.1f}%"


def analyse(run_dirs: list[Path], previous_dirs: list[Path] | None = None) -> dict[str, Any]:
    runs = load_runs(run_dirs)
    prev_runs = load_runs(previous_dirs) if previous_dirs else []
    arms = sorted({r["arm"] for run in runs for r in run["records"]}, key=lambda a: (a != BASELINE, a))
    summary = {a: summarize_arm(runs, a) for a in arms}
    previous = {}
    for a in arms:
        if a == BASELINE or not prev_runs:
            continue
        pr = [run_reduction(run["records"], a) for run in prev_runs]
        pr = [x for x in pr if x is not None]
        new = [x for x in summary[a]["reduction_per_run_pct"] if x is not None]
        if pr and new:
            prev_mean = sum(pr) / len(pr)
            spread = max(new) - min(new)
            diff = sum(new) / len(new) - prev_mean
            previous[a] = {
                "previous_reduction_pct": _r(prev_mean), "new_mean_pct": _r(sum(new) / len(new)),
                "difference_pp": _r(diff), "spread_across_new_runs_pp": _r(spread),
                "reproduced": abs(diff) <= REPRODUCED_TOLERANCE_PP and spread <= REPRODUCED_TOLERANCE_PP,
            }
    prev_detection = {}
    for a in arms:
        if prev_runs:
            s = summarize_arm(prev_runs, a)
            prev_detection[a] = {"detected": s["detected"], "n": s["detection_n"]}
    models = sorted({run["model"] for run in runs})
    cases = sorted({r["case_id"] for run in runs for r in run["records"]})
    return {
        "models": models, "cases": len(cases), "runs": [{"label": r["label"], "run_id": r["run_id"], "dir": r["dir"]} for r in runs],
        "n_runs": len(runs), "arms": summary, "previous_comparison": previous, "previous_detection": prev_detection,
        "failures": case_failures(runs), "reproduced_tolerance_pp": REPRODUCED_TOLERANCE_PP,
    }


def write_records_csv(run_dirs: list[Path], path: Path) -> int:
    """Per case, per run: the fields the brief asks to keep."""
    runs = load_runs(run_dirs)
    cols = ["run_id", "run_label", "case_id", "condition", "input_tokens", "output_tokens", "total_tokens", "latency",
            "detection_result", "evidence_preserved", "error_type"]
    n = 0
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for run in runs:
            for r in sorted(run["records"], key=lambda x: (x["case_id"], x["arm"])):
                q = r.get("quality")
                err = "" if r["status"] == "ok" else (r.get("error") or r["status"]).split(":")[0][:60]
                w.writerow([run["run_id"], run["label"], r["case_id"], r["arm"], r.get("input_tokens_actual"),
                            r.get("output_tokens_actual"), r.get("total_tokens_actual"), r.get("latency_s"),
                            None if q is None else q["detected"], _preserved(r), err])
                n += 1
    return n


def _f(x: object, none: str = "-") -> str:
    return none if x is None else str(x)


def render(analysis: dict[str, Any], *, reference_report: str | None = None) -> str:
    a = analysis["arms"]
    labels = [r["label"] for r in analysis["runs"]]
    out = ["=== Repeated Evaluation ===", "",
           f"Model: {', '.join(analysis['models'])}", f"Cases: {analysis['cases']}", f"Runs: {analysis['n_runs']} ({', '.join(labels)})", ""]
    out.append("Token numbers are provider-reported usage. Reductions are against the baseline of the SAME run.")
    out.append("")
    hdr = ["Condition", "Mean Reduction"] + labels + ["Detection", "Evidence Retention", "Latency (s)"]
    out += ["| " + " | ".join(hdr) + " |", "|" + "---|" * len(hdr)]
    for arm, s in a.items():
        red_cols = [("-" if x is None else f"{x}%") for x in s["reduction_per_run_pct"]]
        out.append("| " + " | ".join([
            arm, "-" if s["reduction_mean_pct"] is None else f"{s['reduction_mean_pct']}%", *red_cols,
            f"{s['detected']}/{s['detection_n']}", _f(s["evidence_retention_rate"]), _f(s["latency_s_mean"]),
        ]) + " |")
    out += ["", "## Quality, more than detection", "",
            "| Condition | Detection | Detection and evidence preserved | Records with evidence removed | Detected although evidence removed | Detection per run | Detection 95% lower bound |",
            "|---|---|---|---|---|---|---|"]
    for arm, s in a.items():
        out.append(f"| {arm} | {s['detected']}/{s['detection_n']} | {s['detected_and_evidence_preserved']}/{s['detection_n']} | "
                   f"{s['records_with_evidence_removed']} | {s['detected_although_evidence_removed']} | "
                   f"{', '.join(s['detection_per_run'])} | {_f(s['detection_ci95_lower'])} |")
    out += ["", "## Key conditions", ""]
    for arm in KEY_ARMS:
        if arm not in a:
            continue
        s = a[arm]
        out += [f"{arm}:",
                f"  Mean input tokens: {_f(s['input_tokens_mean'])}   Median: {_f(s['input_tokens_median'])}",
                f"  Mean total tokens (input+output): {_f(s['total_tokens_mean'])}   Mean output tokens: {_f(s['output_tokens_mean'])}"]
        if arm != BASELINE:
            out += [f"  Mean input reduction: {_f(s['reduction_mean_pct'])}%   per run: {s['reduction_per_run_pct']}   "
                    f"(min {_f(s['reduction_min_pct'])}, max {_f(s['reduction_max_pct'])})",
                    f"  Mean total-token reduction: {_f(s['total_token_reduction_mean_pct'])}%"]
        out += [f"  Detection: {s['detected']}/{s['detection_n']} ({_f(s['detection_rate'])})   evidence retention: {_f(s['evidence_retention_rate'])}",
                f"  Detection with evidence preserved: {s['detected_and_evidence_preserved']}/{s['detection_n']}   "
                f"detected although evidence removed: {s['detected_although_evidence_removed']}/{s['records_with_evidence_removed']}",
                f"  Mean latency: {_f(s['latency_s_mean'])}s   median: {_f(s['latency_s_median'])}s   errors: {s['errors'] or 'none'}", ""]
    if analysis["previous_comparison"]:
        out += ["## Against the previous experiment", "",
                f"Reproduced = |new mean - previous| <= {analysis['reproduced_tolerance_pp']} pp and spread across new runs <= "
                f"{analysis['reproduced_tolerance_pp']} pp.", "",
                "| Condition | Previous | New mean | Difference (pp) | Spread across new runs (pp) | Reproduced |", "|---|---|---|---|---|---|"]
        for arm, c in analysis["previous_comparison"].items():
            out.append(f"| {arm} | {c['previous_reduction_pct']}% | {c['new_mean_pct']}% | {c['difference_pp']} | "
                       f"{c['spread_across_new_runs_pp']} | {'yes' if c['reproduced'] else 'NO'} |")
        out.append("")
        out += ["Previous experiment detection (same conditions): " + ", ".join(
            f"{k} {v['detected']}/{v['n']}" for k, v in analysis["previous_detection"].items()), ""]
    if analysis["failures"]:
        out += ["## Detection failures (every arm/case that failed in at least one run)", "",
                "| Condition | Case | Failed | Located anyway | Evidence preserved | First failure said |", "|---|---|---|---|---|---|"]
        for f in analysis["failures"]:
            out.append(f"| {f['arm']} | {f['case_id']} | {f['failed']}/{f['of']} | {f['located_in_failures']} | "
                       f"{'yes' if f['evidence_preserved'] else 'no'} | {f['first_failure_said']} |")
        out.append("")
    comb = a.get("combined")
    out += ["## Targets (targets, not results)", ""]
    if comb and comb["reduction_mean_pct"] is not None:
        out.append(f"- Input token reduction >= 70%: combined measured {comb['reduction_mean_pct']}% mean "
                   f"(runs {comb['reduction_per_run_pct']}) under THESE conditions and THESE 15 synthetic cases. Not declared achieved.")
        out.append(f"- Quality retention >= 99%: combined detection {wilson_note(comb['detected'], comb['detection_n'])}; "
                   f"with detection AND evidence preserved {wilson_note(comb['detected_and_evidence_preserved'], comb['detection_n'])}. "
                   "With this many samples a 99% claim cannot be supported even at 100% observed.")
    out.append("- LLM cost reduction >= 60%: NOT COMPUTABLE (no prices were supplied). Input tokens fell, but output and reasoning "
               "tokens did not; total-token reduction is shown above as the measured proxy.")
    if reference_report:
        out += ["", f"Previous report: {reference_report}"]
    return "\n".join(out) + "\n"
