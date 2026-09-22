"""Phase A: which of E's four existing mechanisms (dedup, token_budget, pr_body_cap, no_schema_example) is
associated with CC-A1's Baseline -> E detection drop?

Six conditions on the ONE case CC-A1, each its own repeated trials: baseline, each mechanism ALONE
(the arms already used in the first experiments: `dedup`, `token_budget`, `pr_body_cap`,
`no_schema_example`), and E (all four combined, `dedup_budget_prcap_noschema`). No new mechanism; every
arm is an existing `PipelineConfig` unchanged.

The rule that turns the counts into a reading was fixed BEFORE the trials were looked at, per mechanism:

  * Newcombe 95% interval of (detection_rate(baseline) - detection_rate(mechanism)).
      lower bound > 0  -> DROPS_ALONE      (baseline is clearly higher than this mechanism alone)
      otherwise         -> NOT_SHOWN_ALONE  (no clear drop from baseline with this mechanism alone)
  * For a mechanism that DROPS_ALONE, a second interval, (detection_rate(mechanism) - detection_rate(E)):
      interval excludes 0 -> PARTIAL   (drops some, but is still clearly different from E: does not explain the whole gap)
      interval includes 0 -> STRONG    (drops to a rate not clearly different from E's: consistent with explaining most of the gap)

This is a per-mechanism association, not a proof of causation (more than one mechanism could each
contribute a part, and this design does not separate additive from interacting effects because E applies
all four together rather than in combination sub-sets). `what_changed` for the strongest candidate(s) is
reported the same way ca1_report.py reports it for the CI compression: literal, request-level differences,
not an inferred mechanism.
"""

from __future__ import annotations

import csv
import statistics
from pathlib import Path
from typing import Any

from context_compression.ca1_report import fisher_two_sided, newcombe_diff, wilson
from context_compression.experiment import E_ARM
from context_compression.repeated import BASELINE

MECHANISMS = ("dedup", "token_budget", "pr_body_cap", "no_schema_example")
ARMS = (BASELINE, *MECHANISMS, E_ARM)
LABEL = {BASELINE: "baseline", "dedup": "+ dedup alone", "token_budget": "+ token_budget alone", "pr_body_cap": "+ pr_body_cap alone",
         "no_schema_example": "+ no_schema_example alone", E_ARM: "E (all four combined)"}


def trials(run_dirs: list[Path]) -> list[dict[str, Any]]:
    """One row per trial, any arm. Re-exports ca1_report's extraction so a Phase-A run directory needs no separate reader."""
    from context_compression.ca1_report import trials as _trials

    return _trials(run_dirs)


CSV_COLUMNS = ["batch", "trial", "case_id", "condition", "status", "detected", "located", "claims_missing_import", "input_tokens",
               "output_tokens", "reasoning_tokens", "cached_input_tokens", "latency_s", "strict_evidence_retained",
               "ci_line_evidence_retained", "error", "said", "model_output"]


def write_trials_csv(rows: list[dict[str, Any]], path: Path) -> int:
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    return len(rows)


def classify_mechanism(detected: dict[str, tuple[int, int]]) -> dict[str, Any]:
    """`detected` maps arm -> (k detected, n trials) for at least baseline and E. Returns the per-mechanism reading."""
    if BASELINE not in detected or E_ARM not in detected:
        raise ValueError("classify_mechanism needs at least baseline and E in `detected`")
    kb, nb = detected[BASELINE]
    ke, ne = detected[E_ARM]
    base_vs_e = _pair(kb, nb, ke, ne)
    out: dict[str, Any] = {"baseline_vs_E": base_vs_e, "mechanisms": {}}
    for m in MECHANISMS:
        if m not in detected or detected[m][1] == 0:
            out["mechanisms"][m] = {"reading": "NO_DATA"}
            continue
        km, nm = detected[m]
        vs_base = _pair(kb, nb, km, nm)
        vs_e = _pair(km, nm, ke, ne)
        if not vs_base["clear"]:
            reading = "NOT_SHOWN_ALONE"
        elif not vs_e["clear"]:
            reading = "STRONG"
        else:
            reading = "PARTIAL"
        out["mechanisms"][m] = {"reading": reading, "vs_baseline": vs_base, "vs_E": vs_e, "rate": round(km / nm, 4), "ci95": list(wilson(km, nm))}
    out["mechanisms_dropping_alone"] = [m for m, v in out["mechanisms"].items() if v["reading"] in ("STRONG", "PARTIAL")]
    out["strong_candidates"] = [m for m, v in out["mechanisms"].items() if v["reading"] == "STRONG"]
    return out


def _pair(k1: int, n1: int, k2: int, n2: int) -> dict[str, Any]:
    d, lo, hi = newcombe_diff(k1, n1, k2, n2)
    return {"diff": round(d, 4), "ci_low": round(lo, 4), "ci_high": round(hi, 4), "fisher_p": round(fisher_two_sided(k1, n1, k2, n2), 4),
            "clear": lo > 0 or hi < 0}


def _mechanism_deltas(case_id: str = "CC-A1") -> dict[str, Any]:
    """What each mechanism, alone, actually changes in the request (byte-level facts, not an inferred cause).

    For `dedup`, this also identifies the SPECIFIC verified mechanism on CC-A1: `pricing/service.py` imports
    `unit_price` from two modules whose content is byte-identical (`pricing/catalog.py` and `legacy/catalog.py`,
    one a decoy). The import-graph's edge_confidence check matches on the imported NAME against the diff's
    changed lines, not on which import statement is actually used, so BOTH edges resolve `imported_name="unit_price"`
    and both come back "confirmed". `content_limits()`'s dedup keeps whichever confirmed file sorts first
    alphabetically and hides the other's content as "duplicate content of ...". On CC-A1 that keeps
    `legacy/catalog.py` (the decoy, aliased `_legacy_unit_price`) and hides `pricing/catalog.py` (the one the
    diff's `unit_price` actually resolves to). The identical text is still present (so strict evidence counts
    it as retained), but it is shown under the decoy's path. This tie-break is arbitrary path-name alphabetical
    order, not a rule that favours the decoy: on CC-A2 (`inventory/stock.py` vs `legacy/stock.py`) it keeps the
    non-decoy instead.
    """
    from context_compression.dataset import build_cases
    from context_compression.experiment import ARMS as PIPE_ARMS
    from context_compression.pipeline import build_bundle
    from context_compression.prompt import render as render_prompt

    case = {c.case_id: c for c in build_cases()}[case_id]
    base_sys, base_user = render_prompt(build_bundle(case, PIPE_ARMS[BASELINE]))
    out = {}
    for m in MECHANISMS:
        bundle_m = build_bundle(case, PIPE_ARMS[m])
        sys_m, user_m = render_prompt(bundle_m)
        entry = {"system_identical_to_baseline": sys_m == base_sys, "user_identical_to_baseline": user_m == base_user,
                 "system_chars_delta": len(sys_m) - len(base_sys), "user_chars_delta": len(user_m) - len(base_user)}
        if m == "dedup":
            hidden = [r for r in bundle_m.related if r.note and "duplicate content of" in r.note]
            entry["hidden_by_dedup"] = [{"path": r.path, "confirmed": r.confirmed, "kept_instead": r.note.removeprefix("duplicate content of ")}
                                        for r in hidden]
            entry["dedup_path_aware"] = PIPE_ARMS[m].dedup_path_aware
        out[m] = entry
    return out


def analyse(run_dirs: list[Path]) -> dict[str, Any]:
    rows = trials(run_dirs)
    per_arm: dict[str, Any] = {}
    detected: dict[str, tuple[int, int]] = {}
    for arm in ARMS:
        rs = [r for r in rows if r["condition"] == arm]
        ok = [r for r in rs if r["status"] == "ok"]
        k = sum(bool(r["detected"]) for r in ok)
        lo, hi = wilson(k, len(ok)) if ok else (0.0, 1.0)
        detected[arm] = (k, len(ok))
        misses = [r for r in ok if not r["detected"]]
        per_arm[arm] = {
            "trials": len(rs), "ok": len(ok), "errors": len(rs) - len(ok), "detected": k,
            "detection_rate": round(k / len(ok), 4) if ok else None, "ci95": [round(lo, 4), round(hi, 4)] if ok else None,
            "miss_claims_missing_import": sum(bool(r["claims_missing_import"]) for r in misses), "misses": len(misses),
            "strict_evidence": sum(r["strict_evidence_retained"] for r in ok),
            "input_tokens_mean": round(statistics.fmean(r["input_tokens"] for r in ok), 1) if ok else None,
            "input_tokens_distinct": sorted({r["input_tokens"] for r in ok}),
            "output_tokens_mean": round(statistics.fmean(r["output_tokens"] for r in ok), 1) if ok else None,
        }
    usable = {a: v for a, v in detected.items() if v[1] > 0}
    classification = classify_mechanism(usable) if BASELINE in usable and E_ARM in usable else {"mechanisms": {}, "mechanisms_dropping_alone": [], "strong_candidates": []}
    return {"batches": len(run_dirs), "arms": per_arm, "classification": classification, "request_deltas": _mechanism_deltas()}


def render(a: dict[str, Any]) -> str:
    out = ["=== Phase A: which of E's mechanisms is associated with CC-A1's detection drop? ===", "",
           f"{a['batches']} batch(es); every trial is an independent call of the same request on the ONE case CC-A1. "
           "Provider-reported usage. Rule fixed before looking (see the module docstring).", "",
           "| Condition | Trials (ok) | Detected | Rate | 95% interval | Misses claiming missing import | Strict evidence |",
           "|---|---:|---:|---:|---|---:|---:|"]
    for arm, s in a["arms"].items():
        out.append(f"| {LABEL[arm]} | {s['trials']} ({s['ok']}) | {s['detected']} | {s['detection_rate']} | {s['ci95']} | "
                   f"{s['miss_claims_missing_import']}/{s['misses']} | {s['strict_evidence']}/{s['ok']} |")
    out += ["", "## Per-mechanism reading", "",
            "| Mechanism | Reading | vs baseline (diff, 95% CI, clear?) | vs E (diff, 95% CI, clear?) |", "|---|---|---|---|"]
    for m, v in a["classification"]["mechanisms"].items():
        if v["reading"] == "NO_DATA":
            out.append(f"| {LABEL[m]} | NO_DATA | - | - |")
            continue
        vb, ve = v["vs_baseline"], v["vs_E"]
        out.append(f"| {LABEL[m]} | **{v['reading']}** | {vb['diff']:+.3f} [{vb['ci_low']:+.3f},{vb['ci_high']:+.3f}] {'YES' if vb['clear'] else 'no'} | "
                   f"{ve['diff']:+.3f} [{ve['ci_low']:+.3f},{ve['ci_high']:+.3f}] {'YES' if ve['clear'] else 'no'} |")
    out += ["", "STRONG = clearly lower than baseline alone, AND not clearly different from E (consistent with explaining most of the "
            "Baseline->E gap by itself). PARTIAL = clearly lower than baseline alone, but still clearly different from E (drops some, not "
            "all). NOT_SHOWN_ALONE = no clear drop from baseline with this mechanism alone. This design applies each mechanism alone, not in "
            "combinations of two or three, so it cannot separate an additive effect from an interaction between mechanisms; it also cannot "
            "prove causation -- only that a mechanism does or does not show an association in isolation, on this one case.", ""]
    strong = a["classification"]["strong_candidates"]
    dropping = a["classification"]["mechanisms_dropping_alone"]
    out += [f"Mechanisms clearly lower than baseline alone: {', '.join(LABEL[m] for m in dropping) or 'none'}.",
            f"Mechanisms consistent with explaining most of the gap alone (STRONG): {', '.join(LABEL[m] for m in strong) or 'none'}.", ""]
    out += ["## What each mechanism changes in CC-A1's request (byte-level facts)", ""]
    for m, d in a["request_deltas"].items():
        out.append(f"- {LABEL[m]}: system prompt identical to baseline: {d['system_identical_to_baseline']} "
                   f"(delta {d['system_chars_delta']:+d} chars); user message identical: {d['user_identical_to_baseline']} "
                   f"(delta {d['user_chars_delta']:+d} chars).")
        aware = d.get("dedup_path_aware")
        rule = "chosen for being closest in directory to the changed file (the 2026-09-22 fix)" if aware else \
               "chosen by alphabetical path order, not relevance (the pre-fix tie-break)"
        for h in d.get("hidden_by_dedup", []):
            out.append(f"  - dedup hides {h['path']} (confirmed={h['confirmed']}) and keeps {h['kept_instead']} instead "
                       f"(both import `unit_price`, byte-identical content; the kept one is {rule}).")
    dedup_aware = a["request_deltas"].get("dedup", {}).get("dedup_path_aware")
    if dedup_aware:
        out += ["", "This does not by itself explain a rate difference; it only shows what changed. `dedup` here uses the "
                "2026-09-22 path-aware fix (see stages.content_limits): among byte-identical confirmed duplicates, it keeps the "
                "file closest in directory to a changed file instead of whichever sorts first alphabetically. On CC-A1 this now "
                "keeps `pricing/catalog.py` (what the diff's `unit_price` call resolves to) and hides the decoy `legacy/catalog.py`; "
                "before the fix it was the other way round."]
    else:
        out += ["", "This does not by itself explain a rate difference; it only shows what changed. For `dedup`, a specific verified "
                "mechanism is known (see e_ablation.py's `_mechanism_deltas` docstring): CC-A1's diff imports `unit_price` from two "
                "modules with byte-identical bodies (one a decoy, aliased); both are marked 'confirmed' because the confidence check "
                "matches on the imported NAME, not on which import statement is used; dedup keeps whichever sorts first alphabetically "
                "and hides the other's content (shown only as 'duplicate content of ...'). On CC-A1 that keeps the decoy "
                "(legacy/catalog.py) and hides the one the diff's `unit_price` call actually resolves to (pricing/catalog.py); the "
                "hidden text is byte-identical so strict evidence still counts it as retained, but it is shown under the decoy's path. "
                "This tie-break is arbitrary alphabetical order, not a decoy preference: on CC-A2 it keeps the non-decoy instead."]
    return "\n".join(out) + "\n"
