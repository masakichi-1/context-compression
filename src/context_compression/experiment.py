"""Run baseline and compressed arms on the same cases, and record every call.

One record per (case, arm, repeat), written to records.jsonl as it completes,
with everything needed to re-score or re-compare later (section 9 of the
project brief): experiment id, case, model, arm and its exact config,
estimated AND provider-measured tokens (kept in separate fields), latency,
quality, evidence retention, errors, and the raw response text.
"""

from __future__ import annotations

import hashlib
import json
import random
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from context_compression.llm import LLMClient
from context_compression.model import Case
from context_compression.pipeline import PipelineConfig, build_bundle
from context_compression.prompt import render
from context_compression.quality import (
    ci_evidence_lines,
    ci_evidence_report,
    evidence_report,
    score,
    strict_evidence_report,
    strict_evidence_spec,
)
from context_compression.tokens import estimate_tokens

# Budget used by the token-budget arms (ESTIMATED tokens of related-file content).
BUDGET_TOKENS = 1500

ARMS: dict[str, PipelineConfig] = {
    "baseline": PipelineConfig(),
    # 1. symbol-level filtering
    "symbol_filter": PipelineConfig(symbol_filter=True),
    # 2. deduplication. dedup_path_aware=True from 2026-09-22: CC-A1's ablation (Phase A) found dedup's plain
    # alphabetical tie-break keeps a byte-identical DECOY import over the one the diff actually uses on 2 of 3
    # "contract_none" cases; this fixes only that tie-break (see stages.content_limits's docstring). Historical
    # records made before this date used the old tie-break; new runs of this arm use the fix.
    "dedup": PipelineConfig(dedup=True, dedup_path_aware=True),
    # 3. token budget (with and without symbol-confirmed-first ordering)
    "token_budget": PipelineConfig(token_budget=BUDGET_TOKENS, prioritize=True),
    "token_budget_noprio": PipelineConfig(token_budget=BUDGET_TOKENS, prioritize=False),
    # 4. prompt / context compression, one mechanism at a time
    "pr_body_cap": PipelineConfig(pr_body_cap=1200),
    "test_output_tail": PipelineConfig(test_output_tail=2000),
    "related_window": PipelineConfig(related_window=40),
    "no_schema_example": PipelineConfig(schema_example=False),
    # 5. stage levels
    "stage_relevant": PipelineConfig(stage="RELEVANT"),
    "stage_compressed": PipelineConfig(stage="COMPRESSED"),
    # 6. everything together
    "combined": PipelineConfig(
        symbol_filter=True, dedup=True, token_budget=BUDGET_TOKENS, pr_body_cap=1200,
        test_output_tail=2000, related_window=40, schema_example=False,
    ),
    # Control, not a compression method: related-file text is never sent. Shows whether the
    # cases actually need related context (if quality is unchanged here, the cases do not
    # discriminate).
    "control_no_related_content": PipelineConfig(token_budget=0),
}
STANDARD_ARMS = list(ARMS)  # the 13 arms of the first two experiments, unchanged

# Evidence-preserving ladder: each step adds ONE existing mechanism to the previous step. No new algorithm.
#   A baseline -> B dedup -> C + token_budget -> D + pr_body_cap -> E + no_schema_example
# All dedup=True rungs carry dedup_path_aware=True from 2026-09-22 (see the "dedup" arm's comment above).
ARMS.update({
    "dedup_budget": PipelineConfig(dedup=True, dedup_path_aware=True, token_budget=BUDGET_TOKENS, prioritize=True),
    "dedup_budget_prcap": PipelineConfig(dedup=True, dedup_path_aware=True, token_budget=BUDGET_TOKENS, prioritize=True, pr_body_cap=1200),
    "dedup_budget_prcap_noschema": PipelineConfig(
        dedup=True, dedup_path_aware=True, token_budget=BUDGET_TOKENS, prioritize=True, pr_body_cap=1200, schema_example=False
    ),
})
LADDER = {"baseline": "A", "dedup": "B", "dedup_budget": "C", "dedup_budget_prcap": "D", "dedup_budget_prcap_noschema": "E"}

# CI-log experiment: E (the evidence-preserving combination above) is fixed; ONLY the CI output changes.
#   E   = dedup_budget_prcap_noschema
#   E+CI = E with the CI log's repeated routine lines collapsed (ci_log.py)
#   control = E with no CI output at all -- not a compression method; the difference to E / E+CI is the
#             provider-measured size of the CI section, so the CI-log reduction is a measured number.
E_ARM = "dedup_budget_prcap_noschema"
ARMS.update({
    "dedup_budget_prcap_noschema_cilog": replace(ARMS[E_ARM], ci_log="evidence_preserving"),
    "control_e_no_ci_log": replace(ARMS[E_ARM], ci_log="omit"),
})
CI_LOG_ARMS = ["baseline", E_ARM, "dedup_budget_prcap_noschema_cilog", "control_e_no_ci_log"]
E_CI_ARM = "dedup_budget_prcap_noschema_cilog"
CI_CONTROL_ARM = "control_e_no_ci_log"

# Named sets of arms for `--arms`. "standard" is the 13 arms of the first two experiments, unchanged.
ARM_GROUPS: dict[str, list[str]] = {"standard": STANDARD_ARMS, "evidence_ladder": list(LADDER), "ci_log": CI_LOG_ARMS}
CONTROL_ARMS = frozenset({"control_no_related_content", CI_CONTROL_ARM})


def expand_arms(spec: str) -> list[str]:
    """'standard', 'evidence_ladder' or a comma list of arm names / group names."""
    out: list[str] = []
    for token in (t.strip() for t in spec.split(",") if t.strip()):
        for name in ARM_GROUPS.get(token, [token]):
            if name not in out:
                out.append(name)
    return out


def arm_kind(name: str) -> str:
    if name == "baseline":
        return "baseline"
    return "control" if name in CONTROL_ARMS else "compressed"


@dataclass(frozen=True)
class Prepared:
    case: Case
    arm: str
    system: str
    user: str
    est_tokens: int
    evidence_required: int
    evidence_retained: int
    evidence_missing: tuple[str, ...]
    log: tuple[str, ...]
    strict_required: int = 0
    strict_retained: int = 0
    strict_missing: tuple[str, ...] = ()
    ci_required: int = 0
    ci_retained: int = 0
    ci_missing: tuple[str, ...] = ()
    ci_chars_original: int = 0
    ci_chars_sent: int = 0
    ci_lines_original: int = 0
    ci_lines_sent: int = 0
    ci_est_original: int = 0  # ESTIMATES (ceil(chars/4)); the measured CI size comes from provider usage
    ci_est_sent: int = 0


_STRICT_SPECS: dict[str, tuple[tuple[str, str], ...]] = {}
_CI_SPECS: dict[str, tuple[str, ...]] = {}


def strict_spec_for(case: Case) -> tuple[tuple[str, str], ...]:
    """The strict evidence list, derived from what the BASELINE request offers for this case."""
    if case.case_id not in _STRICT_SPECS:
        baseline = build_bundle(case, PipelineConfig())
        _STRICT_SPECS[case.case_id] = strict_evidence_spec(case, baseline.related)
    return _STRICT_SPECS[case.case_id]


def prepare(case: Case, arm: str, config: PipelineConfig) -> Prepared:
    bundle = build_bundle(case, config)
    system, user = render(bundle)
    ev = evidence_report(case, system, user)
    strict = strict_evidence_report(strict_spec_for(case), system, user)
    if case.case_id not in _CI_SPECS:
        _CI_SPECS[case.case_id] = ci_evidence_lines(case)
    ci = ci_evidence_report(_CI_SPECS[case.case_id], bundle.test_output)
    original, sent = case.test_output or "", bundle.test_output or ""
    return Prepared(
        case, arm, system, user, estimate_tokens(system) + estimate_tokens(user),
        ev.required, ev.retained, ev.missing, bundle.log,
        strict.required, strict.retained, strict.missing_kinds,
        ci.required, ci.retained, ci.missing,
        len(original), len(sent), len(original.split("\n")) if original else 0, len(sent.split("\n")) if sent else 0,
        estimate_tokens(original) if original else 0, estimate_tokens(sent) if sent else 0,
    )


def dataset_hash(cases: list[Case]) -> str:
    blob = json.dumps([c.to_dict() for c in cases], sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def run_experiment(
    *,
    cases: list[Case],
    arm_names: list[str],
    client: LLMClient,
    model: str,
    repeats: int,
    out_dir: Path,
    max_output_tokens: int = 4096,
    workers: int = 4,
    max_total_tokens: int | None = None,
    seed: int = 0,
    synthetic: bool = False,
    progress: Callable[[str], None] | None = None,
) -> Path:
    """Run and write out_dir/{manifest.json, records.jsonl}. Returns out_dir.

    `max_total_tokens` is a hard brake: once the running total (provider
    total tokens, or the estimate when no usage came back) reaches it, the
    remaining calls are recorded as skipped instead of sent.
    """
    unknown = [a for a in arm_names if a not in ARMS]
    if unknown:
        raise ValueError(f"unknown arm(s): {unknown}")
    out_dir.mkdir(parents=True, exist_ok=True)
    ds_hash = dataset_hash(cases)
    experiment_id = f"EXP-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}-{ds_hash[:6]}"

    prepared = {(c.case_id, a): prepare(c, a, ARMS[a]) for c in cases for a in arm_names}
    tasks = [(c.case_id, a, r) for c in cases for a in arm_names for r in range(1, repeats + 1)]
    random.Random(seed).shuffle(tasks)  # interleave arms so drift or caching cannot line up with one arm

    manifest = {
        "experiment_id": experiment_id, "started_at": _now(), "model": model, "repeats": repeats,
        "arms": {a: ARMS[a].describe() for a in arm_names}, "cases": [c.case_id for c in cases],
        "dataset_hash": ds_hash, "max_output_tokens": max_output_tokens, "seed": seed,
        "max_total_tokens": max_total_tokens, "synthetic_client": synthetic,
        "api_key_present_in_records": False, "planned_calls": len(tasks),
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")

    lock = threading.Lock()
    used = {"tokens": 0, "done": 0}
    records_path = out_dir / "records.jsonl"
    fh = records_path.open("w", encoding="utf-8", newline="\n")

    def one(task: tuple[str, str, int]) -> None:
        case_id, arm, repeat = task
        p = prepared[(case_id, arm)]
        base = {
            "experiment_id": experiment_id, "case_id": case_id, "family": p.case.family, "arm": arm,
            "compression_method": arm, "baseline_or_compressed": arm_kind(arm), "repeat": repeat, "model": model,
            "config": ARMS[arm].describe(), "input_tokens_estimated": p.est_tokens,
            "request_chars": len(p.system) + len(p.user), "evidence_required": p.evidence_required,
            "evidence_retained": p.evidence_retained, "evidence_missing": list(p.evidence_missing),
            "evidence_strict_required": p.strict_required, "evidence_strict_retained": p.strict_retained,
            "evidence_strict_missing": list(p.strict_missing),
            "ci_evidence_required": p.ci_required, "ci_evidence_retained": p.ci_retained,
            "ci_evidence_missing": list(p.ci_missing),
            "ci_log_chars_original": p.ci_chars_original, "ci_log_chars_sent": p.ci_chars_sent,
            "ci_log_lines_original": p.ci_lines_original, "ci_log_lines_sent": p.ci_lines_sent,
            "ci_log_tokens_estimated_original": p.ci_est_original, "ci_log_tokens_estimated_sent": p.ci_est_sent,
            "pipeline_log": list(p.log),
        }
        with lock:
            over = max_total_tokens is not None and used["tokens"] >= max_total_tokens
        if over:
            rec = {**base, "status": "skipped_budget", "error": "max_total_tokens reached", "usage_source": None,
                   "input_tokens_actual": None, "output_tokens_actual": None, "total_tokens_actual": None,
                   "cached_input_tokens": None, "reasoning_tokens": None, "latency_s": None, "attempts": 0,
                   "http_status": None, "finish_reason": None, "model_returned": None, "response_text": None,
                   "quality": None}
        else:
            started = time.monotonic()
            res = client.complete(system=p.system, user=p.user, model=model, max_output_tokens=max_output_tokens)
            wall = time.monotonic() - started
            u = res.usage
            q = score(p.case, res.text) if res.ok else None
            rec = {
                **base, "status": "ok" if res.ok else "error", "error": res.error,
                "usage_source": u.source if u else None,
                "input_tokens_actual": u.input_tokens if u else None,
                "output_tokens_actual": u.output_tokens if u else None,
                "total_tokens_actual": u.total_tokens if u else None,
                "cached_input_tokens": u.cached_input_tokens if u else None,
                "cache_write_tokens": u.cache_write_tokens if u else None,
                "reasoning_tokens": u.reasoning_tokens if u else None,
                "latency_s": round(res.latency_s, 4), "wall_s": round(wall, 4), "attempts": res.attempts,
                "http_status": res.http_status, "finish_reason": res.finish_reason,
                "model_returned": res.model_returned, "response_text": res.text,
                "quality": None if q is None else {
                    "format_ok": q.format_ok, "n_findings": q.n_findings, "located": q.located,
                    "detected": q.detected, "extra_findings": q.extra_findings,
                },
            }
            with lock:
                used["tokens"] += (u.total_tokens if u else p.est_tokens)
        with lock:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            fh.flush()
            used["done"] += 1
            if progress and used["done"] % 10 == 0:
                progress(f"{used['done']}/{len(tasks)} calls, {used['tokens']} tokens so far")

    try:
        with ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
            list(ex.map(one, tasks))
    finally:
        fh.close()
    manifest["finished_at"] = _now()
    manifest["tokens_used_running_total"] = used["tokens"]
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
    return out_dir


def load_records(out_dir: Path) -> list[dict[str, Any]]:
    with (out_dir / "records.jsonl").open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]
