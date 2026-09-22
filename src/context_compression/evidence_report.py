"""Report for the evidence-preserving ladder (A baseline, B dedup, C +token_budget, D +pr_body_cap, E +no_schema_example).

The question: how many tokens can existing mechanisms remove WITHOUT removing evidence a reviewer
could rely on? So every condition gets, side by side:

- input reduction   provider-reported input tokens against the baseline of the same run (never an estimate);
- detection         the model's finding is on the defect's file and line and names its concept;
- evidence (as before)  the case's own required-evidence strings are still in the request (the definition
                        used in the first two experiments, unchanged);
- evidence (strict)     that AND the author's intent AND the CI result line AND the full text of every
                        symbol-confirmed related file (see quality.strict_evidence_spec);
- both              strict evidence AND detection. Detection alone is never counted as quality.

Reads existing records; calls no model. Records made before the strict fields existed are ignored for the
strict columns (their count is shown), never guessed.
"""

from __future__ import annotations

import csv
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from context_compression.experiment import LADDER
from context_compression.repeated import BASELINE, load_runs, run_reduction, wilson_lower


def _has_strict(r: dict[str, Any]) -> bool:
    return "evidence_strict_required" in r


def _strict_ok(r: dict[str, Any]) -> bool:
    return r["evidence_strict_retained"] >= r["evidence_strict_required"]


def _old_ok(r: dict[str, Any]) -> bool:
    return r["evidence_retained"] >= r["evidence_required"]


def _kind(missing: str) -> str:
    return missing.split(":")[0]


def analyse(run_dirs: list[Path]) -> dict[str, Any]:
    runs = load_runs(run_dirs)
    arms = sorted({r["arm"] for run in runs for r in run["records"]}, key=lambda a: (a != BASELINE, list(LADDER).index(a) if a in LADDER else 99, a))
    per_arm: dict[str, Any] = {}
    for arm in arms:
        recs = [r for run in runs for r in run["records"] if r["arm"] == arm and r["status"] == "ok" and r.get("quality")]
        strict_recs = [r for r in recs if _has_strict(r)]
        reductions = [run_reduction(run["records"], arm) for run in runs]
        red = [x for x in reductions if x is not None]
        det = [bool(r["quality"]["detected"]) for r in recs]
        both = [bool(r["quality"]["detected"]) and _strict_ok(r) for r in strict_recs]
        lost_kinds = Counter(_kind(k) for r in strict_recs if not _strict_ok(r) for k in r["evidence_strict_missing"])
        lost_cases = sorted({r["case_id"] for r in strict_recs if not _strict_ok(r)})
        lost_old_cases = sorted({r["case_id"] for r in recs if not _old_ok(r)})
        n = len(recs)
        per_arm[arm] = {
            "letter": LADDER.get(arm, "-"), "n": n, "n_strict_recorded": len(strict_recs),
            "input_tokens_mean": round(sum(r["input_tokens_actual"] for r in recs) / n, 1) if n else None,
            "reduction_per_run_pct": reductions, "reduction_mean_pct": round(sum(red) / len(red), 2) if red else None,
            "detected": sum(det), "detection_n": n,
            "evidence_as_before": sum(_old_ok(r) for r in recs), "evidence_strict": sum(_strict_ok(r) for r in strict_recs),
            "both": sum(both), "strict_n": len(strict_recs),
            "lost_kinds": dict(lost_kinds), "cases_losing_evidence_strict": lost_cases,
            "cases_losing_evidence_as_before": lost_old_cases,
            "output_tokens_mean": round(sum(r["output_tokens_actual"] for r in recs) / n, 1) if n else None,
            "latency_s_mean": round(sum(r["latency_s"] for r in recs) / n, 3) if n else None,
        }
    base = per_arm.get(BASELINE)
    eligible = []
    if base:
        for arm, s in per_arm.items():
            if arm == BASELINE or s["reduction_mean_pct"] is None or not s["strict_n"]:
                continue
            if s["evidence_strict"] == s["strict_n"] and s["detected"] >= base["detected"] * s["detection_n"] / max(1, base["detection_n"]) - 1e-9:
                eligible.append((s["reduction_mean_pct"], arm))
    best_evidence_only = max(
        ((s["reduction_mean_pct"], a) for a, s in per_arm.items()
         if a != BASELINE and s["reduction_mean_pct"] is not None and s["strict_n"] and s["evidence_strict"] == s["strict_n"]),
        default=None,
    )
    return {"runs": [r["label"] for r in runs], "n_runs": len(runs), "arms": per_arm,
            "best_reduction_with_strict_evidence_and_no_detection_loss": max(eligible) if eligible else None,
            "best_reduction_with_strict_evidence_only": best_evidence_only}


def write_case_csv(run_dirs: list[Path], path: Path) -> int:
    runs = load_runs(run_dirs)
    cols = ["run_id", "case_id", "condition", "baseline_input_tokens", "compressed_input_tokens", "reduction_percent",
            "detection", "evidence_preserved", "evidence_preserved_as_before", "evidence_missing_kinds"]
    n = 0
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for run in runs:
            base = {r["case_id"]: r for r in run["records"] if r["arm"] == BASELINE and r["status"] == "ok"}
            for r in sorted(run["records"], key=lambda x: (x["case_id"], x["arm"])):
                if r["status"] != "ok" or not r.get("quality"):
                    continue
                b = base.get(r["case_id"])
                bt, ct = (b["input_tokens_actual"] if b else None), r["input_tokens_actual"]
                red = None if not bt or r["arm"] == BASELINE else round(100.0 * (1 - ct / bt), 2)
                w.writerow([run["run_id"], r["case_id"], r["arm"], bt, ct, red, r["quality"]["detected"],
                            _strict_ok(r) if _has_strict(r) else "", _old_ok(r), ";".join(r.get("evidence_strict_missing", []))])
                n += 1
    return n


def _f(x: object) -> str:
    return "-" if x is None else str(x)


def render(a: dict[str, Any]) -> str:
    out = ["=== Evidence-preserving compression ===", "",
           f"Runs: {a['n_runs']} ({', '.join(a['runs'])}). Token numbers are provider-reported usage.", ""]
    hdr = "| Condition | Input Reduction | Detection | Evidence Retention (strict) | Evidence Retention (as before) | Both |"
    out += [hdr, "|---|---|---|---|---|---|"]
    for arm, s in a["arms"].items():
        red = "-" if s["reduction_mean_pct"] is None else f"{s['reduction_mean_pct']}%"
        if s["reduction_mean_pct"] is not None and s["n_strict_recorded"] and len(s["reduction_per_run_pct"]) > 1:
            red += f" ({', '.join(str(x) for x in s['reduction_per_run_pct'])})"
        strict = f"{s['evidence_strict']}/{s['strict_n']}" if s["strict_n"] else "not recorded"
        both = f"{s['both']}/{s['strict_n']}" if s["strict_n"] else "not recorded"
        out.append(f"| {s['letter']} {arm} | {red} | {s['detected']}/{s['detection_n']} | {strict} | "
                   f"{s['evidence_as_before']}/{s['detection_n']} | {both} |")
    out += ["", "Detection = a finding on the defect's file and line whose text names its concept. Evidence (as before) = the case's own "
            "required strings; strict adds the PR intent, the CI result line and the full text of every symbol-confirmed related file. "
            "Both = strict evidence AND detection.", ""]
    out += ["## Evidence lost", ""]
    any_lost = False
    for arm, s in a["arms"].items():
        if s["cases_losing_evidence_strict"] or s["cases_losing_evidence_as_before"]:
            any_lost = True
            out.append(f"- {arm}: strict -> {', '.join(s['cases_losing_evidence_strict']) or 'none'} "
                       f"(kinds: {s['lost_kinds'] or '-'}); as before -> {', '.join(s['cases_losing_evidence_as_before']) or 'none'}")
    if not any_lost:
        out.append("- no condition lost evidence under either definition")
    best = a["best_reduction_with_strict_evidence_and_no_detection_loss"]
    only = a["best_reduction_with_strict_evidence_only"]
    out += ["", "## The one number", "",
            f"Largest input-token reduction among conditions that kept ALL strict evidence AND did not detect less than the baseline: "
            + ("none" if best is None else f"{best[0]}% ({best[1]})."),
            "Measured on these 15 synthetic cases, with these runs; not a claim about other inputs and not a 99% quality claim." ]
    if only and (best is None or only != best):
        out.append(f"(Largest reduction that kept all strict evidence, ignoring detection: {only[0]}% ({only[1]}).)")
    return "\n".join(out) + "\n"


def wilson_text(k: int, n: int) -> str:
    lo = wilson_lower(k, n)
    return "n/a" if lo is None else f"{k}/{n}, 95% lower bound {100 * lo:.1f}%"
