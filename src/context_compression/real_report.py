"""Aggregate and render the real-log test: deterministic results per log, probe results, per-log file.

Hosted-CI logs and local-runner logs are always reported separately, and never together with the synthetic data set.
Reads `analysis.json` (from `real-logs-analyse`) and probe records (from `real-logs-probe`); calls no model.
"""

from __future__ import annotations

import csv
import statistics
from collections import defaultdict
from pathlib import Path
from typing import Any

from context_compression.real_logs import ARM_CI, ARM_FRAME, ARM_FULL, PROBE_ARMS

GROUPS = ("hosted_ci", "local_runner")
GROUP_LABEL = {"hosted_ci": "hosted CI (Azure Pipelines, conda-forge)", "local_runner": "local runner (pytest / script on this PC)"}


def _pct(x: float | None, nd: int = 2) -> float | None:
    return None if x is None else round(x, nd)


def group_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"n": 0}
    counted = [r for r in rows if r["tokens_provider"] is not None]
    red = [r["token_reduction_pct"] for r in counted if r["token_reduction_pct"] is not None]
    o, c = sum(r["tokens_provider"] for r in counted), sum(r["tokens_provider_compressed"] for r in counted)
    return {
        "n": len(rows), "n_counted": len(counted), "tokens_original": o, "tokens_compressed": c,
        "token_weighted_reduction_pct": _pct(100.0 * (1 - c / o)) if o else None,
        "per_log_reduction_mean_pct": _pct(statistics.fmean(red)) if red else None,
        "per_log_reduction_median_pct": _pct(statistics.median(red)) if red else None,
        "per_log_reduction_min_pct": _pct(min(red)) if red else None, "per_log_reduction_max_pct": _pct(max(red)) if red else None,
        "logs_with_no_reduction": sum(1 for x in red if x == 0), "logs_ge_10pct": sum(1 for x in red if x >= 10),
        "logs_ge_30pct": sum(1 for x in red if x >= 30), "logs_ge_50pct": sum(1 for x in red if x >= 50),
        "evidence_complete": sum(bool(r["evidence_complete"]) for r in rows),
        "broad_complete": sum(r["broad_retained"] == r["broad_required"] for r in rows),
        "native_complete": sum(r["native_retained"] == r["native_required"] for r in rows),
        "broad_lines_required": sum(r["broad_required"] for r in rows), "native_lines_required": sum(r["native_required"] for r in rows),
        "estimated_reduction_pct_for_comparison": _pct(100.0 * (1 - sum(r["tokens_estimated_compressed"] for r in rows) / sum(r["tokens_estimated"] for r in rows))),
    }


def probe_summary(records: list[dict[str, Any]], rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Per group and condition: probe correctness, evidence, request tokens; and the constant frame's tokens."""
    group_of = {r["log_id"]: r["group"] for r in rows}
    frame = [r for r in records if r["arm"] == ARM_FRAME and r["status"] == "ok"]
    frame_tokens = statistics.fmean(r["input_tokens_actual"] for r in frame) if frame else None
    out: dict[str, Any] = {"frame_tokens": _pct(frame_tokens, 1), "groups": {}}
    for g in GROUPS:
        arms: dict[str, Any] = {}
        for arm in PROBE_ARMS:
            rs = [r for r in records if r["arm"] == arm and group_of.get(r["log_id"]) == g]
            ok = [r for r in rs if r["status"] == "ok" and r.get("probe")]
            arms[arm] = {
                "requests": len(rs), "ok": len(ok), "correct": sum(r["probe"]["correct"] for r in ok),
                "result_correct": sum(bool(r["probe"]["result_correct"]) for r in ok),
                "cited_line_in_sent_log": sum(r["probe"]["cited_in_sent_log"] for r in ok),
                "evidence_complete": sum(bool(r["evidence"]["evidence_complete"]) for r in ok),
                "both": sum(bool(r["probe"]["correct"]) and bool(r["evidence"]["evidence_complete"]) for r in ok),
                "input_tokens": sum(r["input_tokens_actual"] for r in ok), "output_tokens": sum(r["output_tokens_actual"] for r in ok),
                "cached_tokens": sum(r["cached_input_tokens"] or 0 for r in ok),
                "latency_mean": _pct(statistics.fmean(r["latency_s"] for r in ok), 3) if ok else None,
                "latency_median": _pct(statistics.median(r["latency_s"] for r in ok), 3) if ok else None,
                "output_mean": _pct(statistics.fmean(r["output_tokens_actual"] for r in ok), 1) if ok else None,
            }
        f, c = arms[ARM_FULL], arms[ARM_CI]
        out["groups"][g] = {"arms": arms, "request_input_reduction_pct": _pct(100.0 * (1 - c["input_tokens"] / f["input_tokens"])) if f["input_tokens"] else None}
    return out


def per_log_rows(rows: list[dict[str, Any]], records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per (log, probe repeat pair) collapsed to the log: the deterministic result plus what the probe did."""
    frame = [r for r in records if r["arm"] == ARM_FRAME and r["status"] == "ok"]
    frame_tokens = statistics.fmean(r["input_tokens_actual"] for r in frame) if frame else None
    by: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for r in records:
        if r["arm"] in PROBE_ARMS and r["status"] == "ok" and r.get("probe"):
            by[(r["log_id"], r["arm"])].append(r)
    out = []
    for row in rows:
        f, c = by.get((row["log_id"], ARM_FULL), []), by.get((row["log_id"], ARM_CI), [])
        in_f = statistics.fmean(r["input_tokens_actual"] for r in f) if f else None
        in_c = statistics.fmean(r["input_tokens_actual"] for r in c) if c else None
        out.append({
            **row, "probe_runs": len(f), "probe_correct_E": sum(r["probe"]["correct"] for r in f) if f else None,
            "probe_correct_E_plus_CI": sum(r["probe"]["correct"] for r in c) if c else None,
            "request_input_tokens_E": _pct(in_f, 1), "request_input_tokens_E_plus_CI": _pct(in_c, 1),
            "request_input_reduction_pct": _pct(100.0 * (1 - in_c / in_f)) if in_f and in_c else None,
            "ci_section_tokens_E": _pct(in_f - frame_tokens, 1) if in_f and frame_tokens else None,
            "ci_section_tokens_E_plus_CI": _pct(in_c - frame_tokens, 1) if in_c and frame_tokens else None,
            "output_tokens_E": _pct(statistics.fmean(r["output_tokens_actual"] for r in f), 1) if f else None,
            "output_tokens_E_plus_CI": _pct(statistics.fmean(r["output_tokens_actual"] for r in c), 1) if c else None,
            "latency_s_E": _pct(statistics.fmean(r["latency_s"] for r in f), 3) if f else None,
            "latency_s_E_plus_CI": _pct(statistics.fmean(r["latency_s"] for r in c), 3) if c else None,
        })
    return out


def analyse(rows: list[dict[str, Any]], records: list[dict[str, Any]] | None, excluded: list[dict[str, str]] | None = None) -> dict[str, Any]:
    by_group = {g: [r for r in rows if r["group"] == g] for g in GROUPS}
    strata: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in by_group["hosted_ci"]:
        strata[r.get("stratum", "?")].append(r)
    res: dict[str, Any] = {
        "groups": {g: group_summary(v) for g, v in by_group.items()},
        "hosted_by_stratum": {k: group_summary(v) for k, v in sorted(strata.items())},
        "probe": probe_summary(records, rows) if records else None,
        "probe_excluded": excluded or [], "per_log": per_log_rows(rows, records or []),
    }
    return res


CSV_COLUMNS = [
    "log_id", "group", "stratum", "feedstock", "step", "produced_by", "truth", "lines", "chars", "signal_lines", "runs_collapsed", "lines_omitted",
    "tokens_provider", "tokens_provider_compressed", "token_reduction_pct", "tokens_estimated", "tokens_estimated_compressed",
    "broad_required", "broad_retained", "native_required", "native_retained", "evidence_complete", "probe_runs", "probe_correct_E",
    "probe_correct_E_plus_CI", "request_input_tokens_E", "request_input_tokens_E_plus_CI", "request_input_reduction_pct",
    "ci_section_tokens_E", "ci_section_tokens_E_plus_CI", "output_tokens_E", "output_tokens_E_plus_CI", "latency_s_E", "latency_s_E_plus_CI",
]


def write_csv(per_log: list[dict[str, Any]], path: Path) -> int:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(per_log)
    return len(per_log)


def _f(x: object) -> str:
    return "-" if x is None else str(x)


def render(a: dict[str, Any]) -> str:
    out = ["=== Real CI logs: does the CI compression generalise? (REAL DATA ONLY; no synthetic case is mixed in) ===", "",
           "Tokens are the provider's own count of the log text (input-token counting endpoint), original vs compressed with the "
           "unchanged rule. Evidence = every required CI line still present, verbatim and in order (broad rule set + the lines the "
           "CI system / test runner itself marks as errors).", ""]
    out += ["| Group | Logs | Token reduction (token-weighted) | Per log: mean / median / min / max | Logs with 0% | >=10% | >=30% | >=50% | Evidence complete (all / broad / native) |",
            "|---|---:|---:|---|---:|---:|---:|---:|---|"]
    for g in GROUPS:
        s = a["groups"][g]
        if not s["n"]:
            continue
        counted = "" if s["n_counted"] == s["n"] else f" ({s['n_counted']} counted)"
        out.append(f"| {GROUP_LABEL[g]} | {s['n']}{counted} | {s['token_weighted_reduction_pct']}% | {s['per_log_reduction_mean_pct']} / "
                   f"{s['per_log_reduction_median_pct']} / {s['per_log_reduction_min_pct']} / {s['per_log_reduction_max_pct']} % | "
                   f"{s['logs_with_no_reduction']} | {s['logs_ge_10pct']} | {s['logs_ge_30pct']} | {s['logs_ge_50pct']} | "
                   f"{s['evidence_complete']}/{s['n']} / {s['broad_complete']}/{s['n']} / {s['native_complete']}/{s['n']} |")
    out += ["", "Hosted CI by stratum (result / length, chosen before anything was compressed):", "",
            "| Stratum | Logs | Token reduction (weighted) | Median per log | Evidence complete |", "|---|---:|---:|---:|---:|"]
    for k, s in a["hosted_by_stratum"].items():
        out.append(f"| {k} | {s['n']} | {s['token_weighted_reduction_pct']}% | {s['per_log_reduction_median_pct']}% | {s['evidence_complete']}/{s['n']} |")

    pr = a["probe"]
    out += ["", "## Model probe (E vs E + CI compression on the same real log)", ""]
    if not pr:
        out.append("No probe records were given.")
    else:
        out += ["The probe asks the model for the CI result and one line copied from the log. Ground truth is the CI system's own verdict "
                "(or the pytest summary). It is NOT defect detection: a real log has no diff and no planted defect. Correct = right result "
                "AND a cited line that really is in the log that was sent AND (for a failure) a failure-bearing line.", "",
                f"Constant frame without a log: {pr['frame_tokens']} provider input tokens.", "",
                "| Group | Condition | Requests (ok) | Probe correct | Result correct | Cited line in sent log | Evidence complete | Probe correct AND evidence complete |",
                "|---|---|---:|---:|---:|---:|---:|---:|"]
        for g in GROUPS:
            for arm in PROBE_ARMS:
                s = pr["groups"][g]["arms"][arm]
                if not s["requests"]:
                    continue
                label = "E (log unchanged)" if arm == ARM_FULL else "E + CI compression"
                out.append(f"| {GROUP_LABEL[g].split(' (')[0]} | {label} | {s['requests']} ({s['ok']}) | {s['correct']}/{s['ok']} | {s['result_correct']}/{s['ok']} | "
                           f"{s['cited_line_in_sent_log']}/{s['ok']} | {s['evidence_complete']}/{s['ok']} | {s['both']}/{s['ok']} |")
        out += ["", "| Group | Request input tokens E | E + CI | Request reduction | Output tokens (mean) E / E+CI | Latency s (mean) E / E+CI |", "|---|---:|---:|---:|---|---|"]
        for g in GROUPS:
            s = pr["groups"][g]
            f, c = s["arms"][ARM_FULL], s["arms"][ARM_CI]
            if not f["requests"]:
                continue
            out.append(f"| {GROUP_LABEL[g].split(' (')[0]} | {f['input_tokens']} | {c['input_tokens']} | {_f(s['request_input_reduction_pct'])}% | "
                       f"{f['output_mean']} / {c['output_mean']} | {f['latency_mean']} / {c['latency_mean']} |")
        out += ["", "The request here is the probe frame plus the log, so its reduction is close to the log's; in a real review request the frame "
                "(PR text, diff, related files) is much larger and the reduction of the whole request is correspondingly smaller. "
                "Repeated requests are cached by the provider, so latency is not a clean comparison.", ""]
        if a["probe_excluded"]:
            out += ["Not sent to the model:", ""] + [f"- {e['log_id']}: {e['reason']}" for e in a["probe_excluded"]] + [""]

    out += ["## Per log", "",
            "| Log | Group | Truth | Lines | Chars | Tokens (provider) | Compressed | Reduction | Runs collapsed | Evidence | Probe E / E+CI |", "|---|---|---|---:|---:|---:|---:|---:|---:|---|---|"]
    for r in a["per_log"]:
        probe = "-" if not r["probe_runs"] else f"{r['probe_correct_E']}/{r['probe_runs']} / {r['probe_correct_E_plus_CI']}/{r['probe_runs']}"
        out.append(f"| {r['log_id']} | {r['group'].split('_')[0]} | {_f(r['truth'])} | {r['lines']} | {r['chars']} | {r['tokens_provider']} | "
                   f"{r['tokens_provider_compressed']} | {r['token_reduction_pct']}% | {r['runs_collapsed']} | "
                   f"{'complete' if r['evidence_complete'] else 'LOST'} | {probe} |")
    out += ["", "These are small samples of real logs (one CI project's builds and one developer's test runs), not an estimate for CI logs in general."]
    return "\n".join(out) + "\n"
