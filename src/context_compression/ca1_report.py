"""CC-A1 repeated trials: is the detection difference sampling noise or an effect of the CI compression?

Four conditions on the ONE case CC-A1, many independent trials each (a model with no temperature setting
gives a different sample every call): baseline, E, E + CI compression, and E without any CI output.

The rule that turns the counts into a reading was fixed BEFORE the trials were looked at:

  * Every pair of conditions is compared on detection rate with a 95% Newcombe interval for the difference
    of two proportions. A pair is "clearly different" only if that interval excludes 0.
  * No pair clearly different                          -> ALL_SIMILAR   (all conditions alike within noise)
  * Only pairs that contain E+CI are clearly different  -> E+CI lower than the others: E_CI_ONLY_WORSE;
                                                          higher than the others:          E_CI_ONLY_BETTER
  * Anything else                                       -> OTHER_DIFFERENCES (the clear pairs are listed; a difference that
                                                          also separates conditions WITHOUT the CI compression cannot be
                                                          attributed to it)

The reading is about these trials on this case. It is never a causal claim about the mechanism; what the
CI compression changes in the request is shown separately (`what_changed`).
"""

from __future__ import annotations

import csv
import json
import math
import re
import statistics
from itertools import combinations
from pathlib import Path
from typing import Any

from context_compression.experiment import CI_CONTROL_ARM, E_ARM, E_CI_ARM
from context_compression.repeated import BASELINE, load_runs

ARMS = (BASELINE, E_ARM, E_CI_ARM, CI_CONTROL_ARM)
LABEL = {BASELINE: "baseline", E_ARM: "E", E_CI_ARM: "E + CI compression", CI_CONTROL_ARM: "control (E, no CI output)"}
_IMPORT_CLAIM = re.compile(r"nameerror|not imported|never imported|missing import|undefined name|is not defined|no import|without import|"
                           r"import(?:ed)? (?:is|are) missing|not (?:been )?(?:imported|defined)", re.I)


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    p = k / n
    denom = 1 + z * z / n
    centre = p + z * z / (2 * n)
    margin = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (centre - margin) / denom), min(1.0, (centre + margin) / denom)


def newcombe_diff(k1: int, n1: int, k2: int, n2: int) -> tuple[float, float, float]:
    """(difference p1 - p2, lower, upper) of a 95% Newcombe hybrid-score interval."""
    p1, p2 = k1 / n1, k2 / n2
    l1, u1 = wilson(k1, n1)
    l2, u2 = wilson(k2, n2)
    d = p1 - p2
    return d, d - math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2), d + math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2)


def fisher_two_sided(k1: int, n1: int, k2: int, n2: int) -> float:
    """Two-sided Fisher exact p-value for detected counts k1/n1 vs k2/n2."""
    total, hits = n1 + n2, k1 + k2

    def prob(a: int) -> float:
        return math.comb(n1, a) * math.comb(n2, hits - a) / math.comb(total, hits)

    lo, hi = max(0, hits - n2), min(n1, hits)
    p_obs = prob(k1)
    return min(1.0, sum(p for a in range(lo, hi + 1) if (p := prob(a)) <= p_obs * (1 + 1e-9)))


def classify(detected: dict[str, tuple[int, int]]) -> dict[str, Any]:
    """The pre-declared reading (see the module docstring). `detected` maps arm -> (k detected, n trials)."""
    arms = [a for a in ARMS if a in detected and detected[a][1] > 0]
    pairs = []
    for a, b in combinations(arms, 2):
        (k1, n1), (k2, n2) = detected[a], detected[b]
        d, lo, hi = newcombe_diff(k1, n1, k2, n2)
        pairs.append({"a": a, "b": b, "diff_a_minus_b": round(d, 4), "ci_low": round(lo, 4), "ci_high": round(hi, 4),
                      "fisher_p": round(fisher_two_sided(k1, n1, k2, n2), 4), "clear": lo > 0 or hi < 0})
    clear = [p for p in pairs if p["clear"]]
    if not clear:
        label = "ALL_SIMILAR"
    elif all(E_CI_ARM in (p["a"], p["b"]) for p in clear):
        lower = all((p["diff_a_minus_b"] < 0) == (p["a"] == E_CI_ARM) for p in clear)
        label = "E_CI_ONLY_WORSE" if lower else "E_CI_ONLY_BETTER"
    else:
        label = "OTHER_DIFFERENCES"
    return {"reading": label, "pairs": pairs, "clear_pairs": [f"{LABEL[p['a']]} vs {LABEL[p['b']]}" for p in clear]}


def _first_finding(r: dict[str, Any]) -> str:
    try:
        f = json.loads(r["response_text"])["findings"]
        return " | ".join(str(x.get("description", "")) for x in f)[:400] if f else "no findings"
    except (TypeError, ValueError, KeyError, AttributeError):
        return "unparsed"


def trials(run_dirs: list[Path]) -> list[dict[str, Any]]:
    """One row per trial (every record of every directory), in the order stored."""
    rows: list[dict[str, Any]] = []
    for batch, d in enumerate(run_dirs, start=1):
        for r in (json.loads(line) for line in (d / "records.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()):
            said = _first_finding(r) if r["status"] == "ok" else ""
            rows.append({
                "batch": batch, "trial": r["repeat"], "case_id": r["case_id"], "condition": r["arm"], "status": r["status"],
                "error": r.get("error") or "", "detected": bool(r["quality"] and r["quality"]["detected"]) if r["status"] == "ok" else None,
                "located": bool(r["quality"] and r["quality"]["located"]) if r["status"] == "ok" else None,
                "input_tokens": r["input_tokens_actual"], "output_tokens": r["output_tokens_actual"], "latency_s": r["latency_s"],
                "cached_input_tokens": r["cached_input_tokens"], "reasoning_tokens": r["reasoning_tokens"],
                "strict_evidence_retained": r["evidence_strict_retained"] >= r["evidence_strict_required"],
                "ci_line_evidence_retained": r["ci_evidence_retained"] >= r["ci_evidence_required"],
                "claims_missing_import": bool(_IMPORT_CLAIM.search(said)) if said else None, "model_output": r.get("response_text") or "",
                "said": said,
            })
    return rows


CSV_COLUMNS = ["batch", "trial", "case_id", "condition", "status", "detected", "located", "claims_missing_import", "input_tokens",
               "output_tokens", "reasoning_tokens", "cached_input_tokens", "latency_s", "strict_evidence_retained",
               "ci_line_evidence_retained", "error", "said", "model_output"]


def write_trials_csv(rows: list[dict[str, Any]], path: Path) -> int:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    return len(rows)


def analyse(run_dirs: list[Path], what_changed: dict[str, Any] | None = None) -> dict[str, Any]:
    rows = trials(run_dirs)
    per_arm: dict[str, Any] = {}
    detected: dict[str, tuple[int, int]] = {}
    for arm in ARMS:
        rs = [r for r in rows if r["condition"] == arm]
        ok = [r for r in rs if r["status"] == "ok"]
        k = sum(bool(r["detected"]) for r in ok)
        lo, hi = wilson(k, len(ok))
        detected[arm] = (k, len(ok))
        misses = [r for r in ok if not r["detected"]]
        per_arm[arm] = {
            "trials": len(rs), "ok": len(ok), "errors": len(rs) - len(ok), "detected": k,
            "detection_rate": round(k / len(ok), 4) if ok else None, "ci95": [round(lo, 4), round(hi, 4)] if ok else None,
            "miss_claims_missing_import": sum(bool(r["claims_missing_import"]) for r in misses), "misses": len(misses),
            "responses_claiming_missing_import": sum(bool(r["claims_missing_import"]) for r in ok),
            "strict_evidence": sum(r["strict_evidence_retained"] for r in ok), "ci_line_evidence": sum(r["ci_line_evidence_retained"] for r in ok),
            "input_tokens_mean": round(statistics.fmean(r["input_tokens"] for r in ok), 1) if ok else None,
            "input_tokens_distinct": sorted({r["input_tokens"] for r in ok}),
            "output_tokens_mean": round(statistics.fmean(r["output_tokens"] for r in ok), 1) if ok else None,
            "latency_mean": round(statistics.fmean(r["latency_s"] for r in ok), 3) if ok else None,
            "latency_median": round(statistics.median(r["latency_s"] for r in ok), 3) if ok else None,
            "cached_share": round(sum(r["cached_input_tokens"] or 0 for r in ok) / max(1, sum(r["input_tokens"] for r in ok)), 3) if ok else None,
        }
    return {"batches": len(run_dirs), "arms": per_arm, "classification": classify(detected), "what_changed": what_changed}


def render(a: dict[str, Any]) -> str:
    c = a["classification"]
    out = ["=== CC-A1 repeated trials: sampling noise or CI-compression effect? ===", "",
           f"{a['batches']} batch(es); every trial is an independent call of the same request. Provider-reported usage.", "",
           "| Condition | Trials (ok) | Detected | Detection rate | 95% interval | Misses that claim a missing import | Strict evidence | CI-line evidence |",
           "|---|---:|---:|---:|---|---:|---:|---:|"]
    for arm, s in a["arms"].items():
        out.append(f"| {LABEL[arm]} | {s['trials']} ({s['ok']}) | {s['detected']} | {s['detection_rate']} | {s['ci95']} | "
                   f"{s['miss_claims_missing_import']}/{s['misses']} | {s['strict_evidence']}/{s['ok']} | {s['ci_line_evidence']}/{s['ok']} |")
    out += ["", "Trials that did not complete (an API error, or skipped by the token brake; excluded from the rates): "
            + ", ".join(f"{LABEL[k]} {v['errors']}" for k, v in a["arms"].items()) + ".", ""]
    out += ["## Pairwise differences in detection rate (first minus second), 95% Newcombe interval, Fisher exact p", "",
            "| Pair | Difference | 95% interval | Fisher p | Clearly different |", "|---|---:|---|---:|---|"]
    for p in c["pairs"]:
        out.append(f"| {LABEL[p['a']]} vs {LABEL[p['b']]} | {p['diff_a_minus_b']:+.3f} | [{p['ci_low']:+.3f}, {p['ci_high']:+.3f}] | "
                   f"{p['fisher_p']} | {'YES' if p['clear'] else 'no'} |")
    out += ["", f"## Reading (rule fixed before looking): {c['reading']}", ""]
    out.append({"ALL_SIMILAR": "No pair of conditions is clearly different: all four look alike within the sampling noise of these trials.",
                "E_CI_ONLY_WORSE": "E + CI compression is clearly lower than the others and no other pair differs.",
                "E_CI_ONLY_BETTER": "E + CI compression is clearly higher than the others and no other pair differs.",
                "OTHER_DIFFERENCES": "Some pair differs clearly, but not only pairs that contain E + CI: "
                                     + "; ".join(c["clear_pairs"]) + ". A difference that also separates conditions without the CI "
                                     "compression cannot be attributed to it."}[c["reading"]])
    out += ["", "This describes these trials on this one case. It is not a causal claim and not an estimate for other cases.", ""]
    out += ["## Latency and tokens (per trial, mean / median)", "", "| Condition | Input tokens (distinct values) | Output tokens | Latency s | Cached share |", "|---|---|---:|---:|---:|"]
    for arm, s in a["arms"].items():
        out.append(f"| {LABEL[arm]} | {s['input_tokens_mean']} ({', '.join(str(x) for x in s['input_tokens_distinct'][:3])}) | "
                   f"{s['output_tokens_mean']} | {s['latency_mean']} / {s['latency_median']} | {s['cached_share']} |")
    out += ["", "Input tokens are identical in every trial of a condition (the request is identical); the cached share is high because the "
            "same request was repeated, so latency and as-billed cost from these trials are not comparable across conditions.", ""]
    wc = a.get("what_changed")
    if wc:
        out += ["## What the CI compression changes in CC-A1's request", ""]
        out += [f"- {line}" for line in wc["lines"]]
    return "\n".join(out) + "\n"


def what_changed_for_ca1() -> dict[str, Any]:
    """Compare CC-A1's E request with its E + CI request: which words of the request carry the disputed judgement?"""
    from context_compression.dataset import build_cases
    from context_compression.experiment import ARMS
    from context_compression.pipeline import build_bundle
    from context_compression.prompt import render as render_prompt

    case = {c.case_id: c for c in build_cases()}["CC-A1"]
    (_s, ue), (_s2, uc) = render_prompt(build_bundle(case, ARMS[E_ARM])), render_prompt(build_bundle(case, ARMS[E_CI_ARM]))
    cut = "## CI test output"
    head_same = ue.split(cut)[0] == uc.split(cut)[0]
    log_e, log_c = ue.split(cut)[1], uc.split(cut)[1]
    words = ("import", "NameError", "unit_price", "catalog", "None")
    counts = {w: (ue.count(w), uc.count(w)) for w in words}
    ci_mentions = {w: (log_e.count(w), log_c.count(w)) for w in ("import", "NameError", "unit_price", "None", "Error", "error")}
    import_visible = "from pricing.catalog import unit_price" in ue or "from pricing.catalog import unit_price" in uc
    service_related = any(r.path == "pricing/service.py" for r in build_bundle(case, ARMS[E_ARM]).related)
    ci_silent = all(ci_mentions[w] == (0, 0) for w in ("import", "NameError", "unit_price"))
    return {"same_before_ci_section": head_same, "counts": counts, "ci_section_mentions": ci_mentions,
            "import_line_visible_in_request": import_visible, "service_file_shown_as_related": service_related, "lines": [
        f"Everything before the '## CI test output' section is byte-identical in the E and E + CI requests: {head_same}.",
        "Occurrences in the whole request, E vs E + CI: " + ", ".join(f"'{w}' {a} vs {b}" for w, (a, b) in counts.items()) + ".",
        "Occurrences inside the CI section only, E vs E + CI: " + ", ".join(f"'{w}' {a} vs {b}" for w, (a, b) in ci_mentions.items()) + ".",
        f"CI section: {len(log_e.splitlines())} lines vs {len(log_c.splitlines())} lines. The line `from pricing.catalog import unit_price` "
        f"(line 2 of pricing/service.py) is visible in the request: {import_visible}; pricing/service.py is shown as a related file: "
        f"{service_related}. The CI log mentions no import, NameError or unit_price in either version: {ci_silent}.",
    ]}
