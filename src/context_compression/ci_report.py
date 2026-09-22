"""Report for the CI-log experiment: E versus E + evidence-preserving CI-log reduction.

Four arms per run (same 15 cases): baseline, E (dedup + token_budget + pr_body_cap + no_schema_example),
E + CI (E with repeated routine CI lines collapsed, ci_log.py) and a control (E with no CI output).
Only the CI output differs between E, E + CI and the control, so

    CI section tokens, original    = input(E)        - input(control)
    CI section tokens, compressed  = input(E + CI)   - input(control)

are differences of PROVIDER-reported input tokens (the section heading and fence are included in both), not
estimates. Detection alone is never counted as quality: "Both" = detected AND strict evidence AND CI-line
evidence, where strict evidence is the unchanged definition of the earlier experiments and CI-line
evidence is quality.ci_evidence_lines (every failure / error / assertion / exit / summary line, every line
that names a changed file or function, and the CI result line, verbatim and in order).

Reads records; calls no model.
"""

from __future__ import annotations

import csv
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Any

from context_compression.experiment import CI_CONTROL_ARM, E_ARM, E_CI_ARM, LADDER
from context_compression.repeated import BASELINE, _usable, load_runs, run_reduction, wilson_lower

MAIN_ARMS = (BASELINE, E_ARM, E_CI_ARM)
ALL_ARMS = (BASELINE, E_ARM, E_CI_ARM, CI_CONTROL_ARM)
LABEL = {BASELINE: "baseline", E_ARM: "E", E_CI_ARM: "E + CI compression", CI_CONTROL_ARM: "control (E, no CI output)"}
CLEAR_IMPROVEMENT_PP = 5.0  # "clearly better than E": at least this many percentage points more input reduction


def _det(r: dict[str, Any]) -> bool:
    return bool(r.get("quality") and r["quality"]["detected"])


def _strict(r: dict[str, Any]) -> bool | None:
    return None if "evidence_strict_required" not in r else r["evidence_strict_retained"] >= r["evidence_strict_required"]


def _ci(r: dict[str, Any]) -> bool | None:
    return None if "ci_evidence_required" not in r else r["ci_evidence_retained"] >= r["ci_evidence_required"]


def _primary(r: dict[str, Any]) -> bool:
    return r["evidence_retained"] >= r["evidence_required"]


def _both(r: dict[str, Any]) -> bool:
    return _det(r) and bool(_strict(r)) and bool(_ci(r))


def _pct(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(x, nd)


def _mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def _median(xs: list[float]) -> float | None:
    return statistics.median(xs) if xs else None


def _by_case(records: list[dict[str, Any]], arm: str) -> dict[str, dict[str, Any]]:
    return {r["case_id"]: r for r in records if r["arm"] == arm and _usable(r)}


def case_rows(runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per (run, case, arm), the per-case result file."""
    rows: list[dict[str, Any]] = []
    for run in runs:
        by = {a: _by_case(run["records"], a) for a in ALL_ARMS}
        for case_id in sorted(set().union(*[set(v) for v in by.values()])):
            base = by[BASELINE].get(case_id)
            e = by[E_ARM].get(case_id)
            ctl = by[CI_CONTROL_ARM].get(case_id)
            for arm in ALL_ARMS:
                r = by[arm].get(case_id)
                if r is None:
                    continue
                tokens = r["input_tokens_actual"]
                ci_orig = ci_sent = ci_red = None
                if arm in (E_ARM, E_CI_ARM) and e and ctl:
                    ci_orig = e["input_tokens_actual"] - ctl["input_tokens_actual"]
                    ci_sent = tokens - ctl["input_tokens_actual"]
                    ci_red = None if not ci_orig else round(100.0 * (1 - ci_sent / ci_orig), 2)
                rows.append({
                    "run": run["label"], "run_id": run["run_id"], "case_id": case_id, "condition": arm,
                    "baseline_input_tokens": base["input_tokens_actual"] if base else None,
                    "input_tokens": tokens, "output_tokens": r["output_tokens_actual"], "latency_s": r["latency_s"],
                    "cached_input_tokens": r["cached_input_tokens"],
                    "total_input_reduction_pct": (None if not base or arm == BASELINE
                                                  else round(100.0 * (1 - tokens / base["input_tokens_actual"]), 2)),
                    "reduction_vs_E_pct": (round(100.0 * (1 - tokens / e["input_tokens_actual"]), 2)
                                           if e and arm in (E_CI_ARM, CI_CONTROL_ARM) else None),
                    "ci_section_tokens_original": ci_orig, "ci_section_tokens_compressed": ci_sent,
                    "ci_log_reduction_pct": ci_red,
                    "ci_log_chars_original": r.get("ci_log_chars_original"), "ci_log_chars_sent": r.get("ci_log_chars_sent"),
                    "detection": _det(r), "strict_evidence_retained": _strict(r), "ci_line_evidence_retained": _ci(r),
                    "primary_evidence_retained": _primary(r),
                    "detection_and_evidence": _both(r) if _strict(r) is not None and _ci(r) is not None else None,
                    "ci_evidence_missing": ";".join(r.get("ci_evidence_missing", [])),
                    "strict_evidence_missing_kinds": ";".join(r.get("evidence_strict_missing", [])),
                })
    return rows


CSV_COLUMNS = [
    "run", "run_id", "case_id", "condition", "baseline_input_tokens", "input_tokens", "output_tokens", "latency_s",
    "cached_input_tokens", "total_input_reduction_pct", "reduction_vs_E_pct", "ci_section_tokens_original",
    "ci_section_tokens_compressed", "ci_log_reduction_pct", "ci_log_chars_original", "ci_log_chars_sent", "detection",
    "strict_evidence_retained", "ci_line_evidence_retained", "primary_evidence_retained", "detection_and_evidence",
    "ci_evidence_missing", "strict_evidence_missing_kinds",
]


def write_case_csv(run_dirs: list[Path], path: Path) -> int:
    rows = case_rows(load_runs(run_dirs))
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLUMNS)
        w.writeheader()
        w.writerows(rows)
    return len(rows)


def _arm_stats(records: list[dict[str, Any]], arm: str) -> dict[str, Any]:
    recs = [r for r in records if r["arm"] == arm and _usable(r) and r.get("quality")]
    n = len(recs)
    has = [r for r in recs if _strict(r) is not None and _ci(r) is not None]
    return {
        "n": n, "detected": sum(_det(r) for r in recs), "primary": sum(_primary(r) for r in recs),
        "strict": sum(bool(_strict(r)) for r in has), "ci_lines": sum(bool(_ci(r)) for r in has),
        "both": sum(_both(r) for r in has), "n_evidence_recorded": len(has),
        "input_mean": _pct(_mean([r["input_tokens_actual"] for r in recs]), 1),
        "output_mean": _pct(_mean([r["output_tokens_actual"] for r in recs]), 1),
        "latency_mean": _pct(_mean([r["latency_s"] for r in recs]), 3),
        "latency_median": _pct(_median([r["latency_s"] for r in recs]), 3),
        "cached_fraction": _pct(sum(r["cached_input_tokens"] or 0 for r in recs) / max(1, sum(r["input_tokens_actual"] for r in recs)), 3),
    }


def _ci_reduction_per_run(records: list[dict[str, Any]]) -> tuple[float | None, dict[str, float]]:
    e, f, c = (_by_case(records, a) for a in (E_ARM, E_CI_ARM, CI_CONTROL_ARM))
    common = sorted(set(e) & set(f) & set(c))
    orig = {k: e[k]["input_tokens_actual"] - c[k]["input_tokens_actual"] for k in common}
    sent = {k: f[k]["input_tokens_actual"] - c[k]["input_tokens_actual"] for k in common}
    total = sum(orig.values())
    per_case = {k: round(100.0 * (1 - sent[k] / orig[k]), 2) for k in common if orig[k]}
    return (None if not total else round(100.0 * (1 - sum(sent.values()) / total), 2)), per_case


def analyse(run_dirs: list[Path], ladder_dirs: list[Path] | None = None) -> dict[str, Any]:
    runs = load_runs(run_dirs)
    per_run: dict[str, dict[str, Any]] = {}
    for run in runs:
        ci_red, _ = _ci_reduction_per_run(run["records"])
        per_run[run["label"]] = {
            "run_id": run["run_id"],
            "arms": {a: {**_arm_stats(run["records"], a), "reduction_pct": run_reduction(run["records"], a)} for a in ALL_ARMS},
            "ci_log_reduction_pct": ci_red,
            "f_vs_e_pct": None,
        }
        e_red, f_red = per_run[run["label"]]["arms"][E_ARM]["reduction_pct"], per_run[run["label"]]["arms"][E_CI_ARM]["reduction_pct"]
        per_run[run["label"]]["f_vs_e_pct"] = None if e_red is None or f_red is None else round(f_red - e_red, 2)

    allrecs = [r for run in runs for r in run["records"]]
    arms: dict[str, Any] = {}
    for a in ALL_ARMS:
        s = _arm_stats(allrecs, a)
        reds = [per_run[k]["arms"][a]["reduction_pct"] for k in per_run if per_run[k]["arms"][a]["reduction_pct"] is not None]
        s.update({"reduction_per_run_pct": reds, "reduction_mean_pct": _pct(_mean(reds)), "reduction_median_pct": _pct(_median(reds))})
        arms[a] = s
    ci_runs = [v["ci_log_reduction_pct"] for v in per_run.values() if v["ci_log_reduction_pct"] is not None]

    per_case: dict[str, dict[str, Any]] = defaultdict(dict)
    for row in case_rows(runs):
        d = per_case[row["case_id"]]
        for key, col in (("f_reduction", "total_input_reduction_pct"), ("ci_reduction", "ci_log_reduction_pct")):
            if row["condition"] == E_CI_ARM and row[col] is not None:
                d.setdefault(key, []).append(row[col])
        if row["condition"] == E_ARM and row["total_input_reduction_pct"] is not None:
            d.setdefault("e_reduction", []).append(row["total_input_reduction_pct"])
        if row["condition"] == E_CI_ARM:
            d.setdefault("detected", []).append(bool(row["detection"]))
            d.setdefault("evidence", []).append(bool(row["detection_and_evidence"]))
    per_case_summary = {
        k: {"e_reduction_mean_pct": _pct(_mean(v.get("e_reduction", []))), "e_ci_reduction_mean_pct": _pct(_mean(v.get("f_reduction", []))),
            "ci_log_reduction_mean_pct": _pct(_mean(v.get("ci_reduction", []))),
            "detected": f"{sum(v.get('detected', []))}/{len(v.get('detected', []))}",
            "detection_and_evidence": f"{sum(v.get('evidence', []))}/{len(v.get('evidence', []))}"}
        for k, v in sorted(per_case.items())
    }

    gates = {}
    for label, v in per_run.items():
        f, e = v["arms"][E_CI_ARM], v["arms"][E_ARM]
        n = f["n"]
        gates[label] = {
            "strict_all": bool(n) and f["strict"] == n == f["n_evidence_recorded"], "ci_lines_all": bool(n) and f["ci_lines"] == n,
            "detection_all": bool(n) and f["detected"] == n, "both_all": bool(n) and f["both"] == n,
            "clearly_better_than_e": v["f_vs_e_pct"] is not None and v["f_vs_e_pct"] >= CLEAR_IMPROVEMENT_PP,
            "e_detection_all": bool(e["n"]) and e["detected"] == e["n"],
        }
        gates[label]["passes"] = all(gates[label][k] for k in ("strict_all", "ci_lines_all", "detection_all", "both_all"))

    stage = _stage_table(runs, ladder_dirs)
    misses = [{"run": run["label"], "case_id": r["case_id"], "arm": r["arm"], "located": bool(r["quality"]["located"]),
               "said": _first_finding(r)}
              for run in runs for r in sorted(run["records"], key=lambda x: (x["case_id"], x["arm"]))
              if _usable(r) and r.get("quality") and not r["quality"]["detected"]]
    return {
        "runs": [r["label"] for r in runs], "n_runs": len(runs), "arms": arms, "per_run": per_run, "gates": gates,
        "misses": misses, "total_tokens": _total_tokens(arms),
        "ci_log_reduction_per_run_pct": ci_runs, "ci_log_reduction_mean_pct": _pct(_mean(ci_runs)),
        "ci_log_reduction_median_pct": _pct(_median(ci_runs)), "per_case": per_case_summary, "stage_table": stage,
        "one_number": _one_number(arms, gates),
    }


def _first_finding(r: dict[str, Any]) -> str:
    import json

    try:
        findings = json.loads(r["response_text"])["findings"]
        return str(findings[0].get("description", ""))[:160] if findings else "no findings"
    except (TypeError, ValueError, KeyError, IndexError, AttributeError):
        return "unparsed"


COST_OUTPUT_PRICE_RATIOS = (1, 4, 8)  # assumed output-price / input-price; NOT measured (no prices were given)


def _total_tokens(arms: dict[str, Any]) -> dict[str, Any]:
    """Provider input + output tokens per request, and what the reduction would be in cost under ASSUMED
    output/input price ratios (cached-input discounts ignored). A sensitivity, not a measured cost."""
    base = arms[BASELINE]
    out: dict[str, Any] = {}
    for arm in (BASELINE, E_ARM, E_CI_ARM):
        s = arms[arm]
        if s["input_mean"] is None or s["output_mean"] is None or base["input_mean"] is None:
            continue
        total = s["input_mean"] + s["output_mean"]
        cost = {str(r): _pct(100.0 * (1 - (s["input_mean"] + r * s["output_mean"]) / (base["input_mean"] + r * base["output_mean"])))
                for r in COST_OUTPUT_PRICE_RATIOS}
        out[arm] = {"input_mean": s["input_mean"], "output_mean": s["output_mean"], "total_mean": _pct(total, 1),
                    "total_reduction_pct": _pct(100.0 * (1 - total / (base["input_mean"] + base["output_mean"]))),
                    "assumed_cost_reduction_pct_by_output_price_ratio": cost}
    return out


def _one_number(arms: dict[str, Any], gates: dict[str, Any]) -> dict[str, Any]:
    f = arms[E_CI_ARM]
    ok = bool(gates) and all(g["passes"] for g in gates.values())
    return {"E_plus_ci_reduction_mean_pct": f["reduction_mean_pct"], "evidence_and_detection_full_in_every_run": ok,
            "value": f["reduction_mean_pct"] if ok else None}


def _stage_table(runs: list[dict[str, Any]], ladder_dirs: list[Path] | None) -> dict[str, Any] | None:
    """Provider input tokens and reduction against the baseline, rung by rung, ending with E + CI."""
    if not ladder_dirs:
        return None
    ladder = load_runs(ladder_dirs)
    steps = []
    prev = None
    for arm, letter in LADDER.items():
        reds = [x for x in (run_reduction(r["records"], arm) for r in ladder) if x is not None]
        toks = [r["input_tokens_actual"] for run in ladder for r in run["records"] if r["arm"] == arm and _usable(r)]
        red = 0.0 if arm == BASELINE else _mean(reds)
        steps.append({"arm": arm, "letter": letter, "input_tokens_mean": _pct(_mean(toks), 1), "reduction_pct": _pct(red),
                      "step_pp": None if arm == BASELINE or prev is None else _pct(red - prev)})
        prev = red
    new = [x for x in (run_reduction(r["records"], E_CI_ARM) for r in runs) if x is not None]
    toks = [r["input_tokens_actual"] for run in runs for r in run["records"] if r["arm"] == E_CI_ARM and _usable(r)]
    f_red = _mean(new)
    steps.append({"arm": E_CI_ARM, "letter": "E+CI", "input_tokens_mean": _pct(_mean(toks), 1), "reduction_pct": _pct(f_red),
                  "step_pp": None if f_red is None or prev is None else _pct(f_red - prev)})

    def per_case_tokens(rs: list[dict[str, Any]], arm: str) -> dict[str, float]:
        acc: dict[str, list[float]] = defaultdict(list)
        for run in rs:
            for cid, r in _by_case(run["records"], arm).items():
                acc[cid].append(r["input_tokens_actual"])
        return {k: sum(v) / len(v) for k, v in acc.items()}

    same = {a: per_case_tokens(ladder, a) == per_case_tokens(runs, a) for a in (BASELINE, E_ARM) if per_case_tokens(runs, a)}
    return {"steps": steps, "same_request_sizes_as_ladder_runs": same}


def _f(x: object) -> str:
    return "-" if x is None else str(x)


def _ratio(k: int, n: int) -> str:
    return f"{k}/{n}"


def render(a: dict[str, Any]) -> str:
    out = ["=== CI-log experiment: E versus E + evidence-preserving CI compression ===", "",
           f"Runs: {a['n_runs']} ({', '.join(a['runs'])}). Token numbers are provider-reported usage; the CI section size is the "
           "difference between requests that differ only in the CI output.", ""]
    e, f, b, c = (a["arms"][k] for k in (E_ARM, E_CI_ARM, BASELINE, CI_CONTROL_ARM))
    ci = "-" if a["ci_log_reduction_mean_pct"] is None else f"{a['ci_log_reduction_mean_pct']}%"
    out += ["| Condition | Input reduction | CI-log reduction | Detection | Strict Evidence | CI-line Evidence | Detection+Evidence |",
            "|---|---:|---:|---:|---:|---:|---:|"]
    for arm, s, cir in ((E_ARM, e, "-"), (E_CI_ARM, f, ci)):
        red = f"{s['reduction_mean_pct']}%"
        if len(s["reduction_per_run_pct"]) > 1:
            red += f" ({', '.join(str(x) for x in s['reduction_per_run_pct'])})"
        out.append(f"| {LABEL[arm]} | {red} | {cir} | {_ratio(s['detected'], s['n'])} | {_ratio(s['strict'], s['n_evidence_recorded'])} | "
                   f"{_ratio(s['ci_lines'], s['n_evidence_recorded'])} | {_ratio(s['both'], s['n_evidence_recorded'])} |")
    out += ["", f"Baseline: {_ratio(b['detected'], b['n'])} detected, mean input {b['input_mean']} tokens/request. "
            f"Control (E without any CI output): {_ratio(c['detected'], c['n'])} detected, mean input {c['input_mean']}.", ""]

    out += ["## Per run", "", "| Run | E reduction | E+CI reduction | E+CI vs E (pp) | CI-log reduction | Detection | Strict | CI lines | Both | Gate |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
    for label, v in a["per_run"].items():
        fr, er, g = v["arms"][E_CI_ARM], v["arms"][E_ARM], a["gates"][label]
        out.append(f"| {label} | {_f(er['reduction_pct'])}% | {_f(fr['reduction_pct'])}% | {_f(v['f_vs_e_pct'])} | {_f(v['ci_log_reduction_pct'])}% | "
                   f"{_ratio(fr['detected'], fr['n'])} | {_ratio(fr['strict'], fr['n_evidence_recorded'])} | "
                   f"{_ratio(fr['ci_lines'], fr['n_evidence_recorded'])} | {_ratio(fr['both'], fr['n_evidence_recorded'])} | "
                   f"{'PASS' if g['passes'] else 'FAIL'}{' (clearly better than E)' if g['clearly_better_than_e'] else ''} |")
    out += ["", f"Across runs: E+CI input reduction mean {f['reduction_mean_pct']}%, median {f['reduction_median_pct']}%; "
            f"CI-log reduction mean {a['ci_log_reduction_mean_pct']}%, median {a['ci_log_reduction_median_pct']}%.", ""]

    out += ["## Latency, output, cache (per request, mean / median)", "",
            "| Condition | Latency s | Output tokens | Cached share of input |", "|---|---:|---:|---:|"]
    for arm in ALL_ARMS:
        s = a["arms"][arm]
        out.append(f"| {LABEL[arm]} | {s['latency_mean']} / {s['latency_median']} | {s['output_mean']} | {s['cached_fraction']} |")
    out += ["", "Identical requests are cached by the provider after the first run, so latency (and any cost) from repeated runs is "
            "contaminated and is not a valid speed comparison.", ""]

    out += ["## Detection by condition, and every miss", "",
            "| Condition | Detected |", "|---|---:|"]
    for arm in ALL_ARMS:
        s = a["arms"][arm]
        out.append(f"| {LABEL[arm]} | {_ratio(s['detected'], s['n'])} |")
    out += [""]
    out += ([f"- {m['run']} {m['case_id']} [{m['arm']}] (located={m['located']}): {m['said']}" for m in a["misses"]]
            or ["- no misses"])
    out += ["", "A miss is a response without a finding that names the defect's concept at the defect's location; the evidence checks "
            "above look at the request, not at the response.", ""]

    tt = a["total_tokens"]
    if tt:
        out += ["## Total tokens and an assumed cost (per request, mean)", "",
                "| Condition | Input | Output | Input+Output | Total-token reduction | Cost reduction if output costs 1x / 4x / 8x input (ASSUMED) |",
                "|---|---:|---:|---:|---:|---|"]
        for arm, s in tt.items():
            cost = s["assumed_cost_reduction_pct_by_output_price_ratio"]
            out.append(f"| {LABEL[arm]} | {s['input_mean']} | {s['output_mean']} | {s['total_mean']} | {s['total_reduction_pct']}% | "
                       f"{' / '.join(str(cost[str(r)]) + '%' for r in COST_OUTPUT_PRICE_RATIOS)} |")
        out += ["", "No prices were given, so cost is NOT measured; the last column is a sensitivity to an assumed output/input price "
                "ratio (cached-input discounts ignored). Output tokens did not fall with the input.", ""]

    st = a["stage_table"]
    out += ["## Stage by stage (provider input tokens, reduction against the baseline)", ""]
    if st is None:
        out.append("No earlier ladder runs were given (--ladder), so the earlier stages are not shown.")
    else:
        out += ["| Stage | Mean input tokens | Reduction vs baseline | Step |", "|---|---:|---:|---:|"]
        names = {"baseline": "Baseline", "dedup": "+ dedup", "dedup_budget": "+ token_budget", "dedup_budget_prcap": "+ pr_body_cap",
                 "dedup_budget_prcap_noschema": "+ no_schema_example", E_CI_ARM: "+ CI compression"}
        for s in st["steps"]:
            step = "-" if s["step_pp"] is None else f"{s['step_pp']:+} pp"
            out.append(f"| {names[s['arm']]} | {s['input_tokens_mean']} | {_f(s['reduction_pct'])}% | {step} |")
        out += ["", "Rungs A-E come from the earlier ladder runs (same requests; provider input tokens were identical in all 3 runs); "
                "E+CI comes from this experiment. Request sizes of baseline and E identical in both: "
                + ", ".join(f"{k}: {'yes' if v else 'NO'}" for k, v in st["same_request_sizes_as_ladder_runs"].items()) + "."]

    out += ["", "## Per case (mean over runs)", "",
            "| Case | E reduction | E+CI reduction | CI-log reduction | Detection | Detection+Evidence |", "|---|---:|---:|---:|---:|---:|"]
    for cid, v in a["per_case"].items():
        out.append(f"| {cid} | {_f(v['e_reduction_mean_pct'])}% | {_f(v['e_ci_reduction_mean_pct'])}% | {_f(v['ci_log_reduction_mean_pct'])}% | "
                   f"{v['detected']} | {v['detection_and_evidence']} |")

    one = a["one_number"]
    out += ["", "## The one number", ""]
    if one["value"] is None:
        out.append("E + CI compression did NOT keep detection, strict evidence, CI-line evidence and detection+evidence at 100% in every run, "
                   "so no reduction is claimed for it.")
    else:
        out.append(f"E + CI compression: {one['value']}% input-token reduction against the baseline with detection, strict evidence and "
                   f"CI-line evidence at 100% in every run. Measured on these 15 synthetic cases; not a claim about other inputs, and not a "
                   f"99% quality claim ({_ratio(f['both'], f['n_evidence_recorded'])}; 95% lower bound "
                   f"{100 * (wilson_lower(f['both'], f['n_evidence_recorded']) or 0):.1f}%).")
    return "\n".join(out) + "\n"
