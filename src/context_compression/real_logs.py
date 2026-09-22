"""Real-log generalisation test of the CI-log compression (no new mechanism).

The compressor (ci_log.py) and the evidence checks (quality.py) are used exactly as they are. This module only
loads a corpus of REAL CI / test-runner logs, measures them, and runs a small model probe on them.

Nothing here mixes with the synthetic data set: the logs come from `real_logs/corpus/*.log` with a manifest that
records where each one came from, and every result is reported per group (hosted CI, local runner).

Three measurements per log

  tokens     the provider's own token count of the log text (`count_input_tokens`), original and compressed;
  evidence   is every required CI line still in the compressed log, verbatim and in order?
               - broad     quality.ci_evidence_lines (failure / error / assertion / exit / summary wording, lines naming a
                           file or function of a diff (none here), and the CI result line);
               - native    lines the CI system or test runner itself marks as errors: Azure Pipelines' `##[error]` lines,
                           pytest's `FAILED ...` lines and its summary line. This does not depend on any rule of ours;
  probe      a model reads the (original or compressed) log and states the CI result and copies the line that shows it.
             Ground truth is the CI system's own verdict for that step (or the pytest summary line). The probe is NOT
             defect detection: there is no diff and no planted defect in a real log. A logged failure that the log itself
             does not show (a step that failed while its log ends normally) is excluded before any model is called.

The probe has two conditions, identical except for the log text: E (the log is sent as it is) and E + CI compression.
"""

from __future__ import annotations

import json
import random
import re
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from context_compression import ci_log
from context_compression.llm import LLMClient
from context_compression.model import Case, Defect
from context_compression.quality import ci_evidence_lines, ci_evidence_report
from context_compression.tokens import estimate_tokens

ARM_FULL = "E_log_unchanged"
ARM_CI = "E_plus_ci_compression"
ARM_FRAME = "frame_only"
PROBE_ARMS = (ARM_FULL, ARM_CI)
PROBE_MAX_CHARS = 230_000  # logs above this are measured (tokens, evidence) but not sent to the model

PROBE_SYSTEM = (
    "You read continuous-integration (CI) logs. Reply with a single JSON object of the form "
    '{"ci_result": "passed" | "failed", "evidence_line": string, "reason": string}. '
    '"ci_result" says whether the step that produced this log passed or failed. "evidence_line" is ONE line copied '
    "character for character from the log: for a failure, the line that reports the failure or error; for a success, "
    'the line that reports how the step ended. "reason" is one sentence.'
)


def probe_user(text: str) -> str:
    return "## CI log\n```text\n" + text.rstrip("\n") + "\n```"


@dataclass(frozen=True)
class RealLog:
    log_id: str
    group: str  # "hosted_ci" | "local_runner"
    text: str
    truth: str | None  # "passed" | "failed" | None (not visible in the log, excluded from the probe)
    truth_source: str
    meta: dict[str, Any] = field(default_factory=dict)


def _fake_case(text: str) -> Case:
    """A case with only a CI log: no changed files, no defect. Used to reuse the CI-line evidence check."""
    return Case("REAL", "real", "real log", "t", "b", {}, (), text, Defect("x", 1, 4, ("k",)), ())


def load_corpus(real_dir: Path) -> list[RealLog]:
    """Hosted logs (hosted_manifest.json) then local logs (local_manifest.json) from real_dir/corpus."""
    logs: list[RealLog] = []
    hosted = real_dir / "hosted_manifest.json"
    if hosted.exists():
        for e in json.loads(hosted.read_text(encoding="utf-8"))["logs"]:
            text = (real_dir / "corpus" / f"{e['log_id']}.log").read_text(encoding="utf-8")
            step = e["ci_step_result"]
            if step in ("succeeded", "succeededWithIssues"):
                truth, why = "passed", "CI system's own result for this step"
            elif step == "failed" and "##[error]" in text:
                truth, why = "failed", "CI system's own result for this step; the log carries its ##[error] marker"
            else:
                truth, why = None, "the step failed but its log shows no error marker, so the failure is not visible in the text"
            logs.append(RealLog(e["log_id"], "hosted_ci", text, truth, why, {k: e[k] for k in
                               ("source", "url", "feedstock", "step", "stratum", "ci_build_result", "ci_step_result", "finish_time")}))
    local = real_dir / "local_manifest.json"
    if local.exists():
        for e in json.loads(local.read_text(encoding="utf-8"))["logs"]:
            text = (real_dir / "corpus" / f"{e['log_id']}.log").read_text(encoding="utf-8")
            logs.append(RealLog(e["log_id"], "local_runner", text, e["truth"], e["truth_source"],
                                {k: e[k] for k in ("source", "produced_by", "file_modified") if k in e}))
    return logs


def native_evidence_lines(log: RealLog) -> tuple[str, ...]:
    """Lines the CI system / test runner itself marks as errors, in log order (independent of every rule of ours)."""
    lines = log.text.split("\n")
    if log.group == "hosted_ci":
        return tuple(ln for ln in lines if "##[error]" in ln)
    out = [ln for ln in lines if ln.startswith("FAILED ") or ln.startswith("ERROR ")]
    summary = [ln for ln in lines if re.match(r"^=+ .*\b(?:passed|failed|error|errors)\b.* in [\d.]+s", ln)]
    return tuple(out + summary[-1:])


def evidence_check(log: RealLog, sent: str) -> dict[str, Any]:
    spec = ci_evidence_lines(_fake_case(log.text))
    broad = ci_evidence_report(spec, sent)
    native_spec = native_evidence_lines(log)
    native = ci_evidence_report(tuple(sorted(set(native_spec), key=native_spec.index)), sent)
    return {"broad_required": broad.required, "broad_retained": broad.retained, "broad_missing": list(broad.missing[:5]),
            "native_required": native.required, "native_retained": native.retained, "native_missing": list(native.missing[:5]),
            "evidence_complete": broad.complete and native.complete}


def analyse_log(log: RealLog, count: Callable[[str], int]) -> dict[str, Any]:
    """Compression, provider token counts (original and compressed) and both evidence checks for one log."""
    res = ci_log.compress(log.text)
    same = res.text == log.text
    count_error = None
    try:
        tok_o = count(log.text)
        tok_c = tok_o if same else count(res.text)
    except RuntimeError as exc:  # e.g. the provider refuses a log longer than the model's context window
        tok_o = tok_c = None
        count_error = str(exc)[:200]
    ev = evidence_check(log, res.text)
    signal = sum(ci_log.is_signal(ln) for ln in log.text.split("\n"))
    return {
        "log_id": log.log_id, "group": log.group, "truth": log.truth, "lines": res.original_lines, "lines_kept": res.kept_lines,
        "runs_collapsed": len(res.runs), "lines_omitted": res.omitted_lines, "signal_lines": signal,
        "chars": len(log.text), "chars_compressed": len(res.text), "char_reduction_pct": round(100.0 * (1 - len(res.text) / len(log.text)), 2),
        "tokens_provider": tok_o, "tokens_provider_compressed": tok_c, "count_error": count_error,
        "token_reduction_pct": round(100.0 * (1 - tok_c / tok_o), 2) if tok_o else None,
        "tokens_estimated": estimate_tokens(log.text), "tokens_estimated_compressed": estimate_tokens(res.text),
        "identical_after_compression": same, **ev,
        **{k: log.meta.get(k) for k in ("stratum", "feedstock", "step", "produced_by") if k in log.meta},
    }


def parse_probe(text: str | None) -> dict[str, Any] | None:
    if not text:
        return None
    t = text.strip()
    m = re.match(r"^```[a-zA-Z]*\n(.*)\n```$", t, re.DOTALL)
    try:
        d = json.loads(m.group(1) if m else t)
    except ValueError:
        return None
    return d if isinstance(d, dict) else None


def score_probe(log: RealLog, sent: str, response: str | None) -> dict[str, Any]:
    """Score one probe answer. `correct` needs the right CI result AND a cited line that really is in what was sent AND, for a
    failure, that the cited line is one the broad evidence check calls failure-bearing."""
    d = parse_probe(response)
    result = d.get("ci_result") if d else None
    cited = str(d.get("evidence_line", "")).strip() if d else ""
    result_ok = None if log.truth is None else result == log.truth
    real = len(cited) >= 8
    in_sent = real and any(cited in ln for ln in sent.split("\n"))
    in_original = real and any(cited in ln for ln in log.text.split("\n"))
    bearing = None
    if log.truth == "failed":
        spec = set(ci_evidence_lines(_fake_case(log.text)))
        bearing = bool(in_original and any(cited in ln and ln in spec for ln in log.text.split("\n")))
    correct = bool(result_ok) and in_sent and (bearing is None or bearing)
    return {"parsed": d is not None, "ci_result": result, "result_correct": result_ok, "cited_line": cited[:300],
            "cited_in_sent_log": in_sent, "cited_in_original_log": in_original, "cited_failure_bearing": bearing, "correct": correct}


def probe_excluded(logs: list[RealLog], max_chars: int) -> list[dict[str, str]]:
    out = []
    for lg in logs:
        if lg.truth is None:
            out.append({"log_id": lg.log_id, "reason": lg.truth_source})
        elif len(lg.text) > max_chars:
            out.append({"log_id": lg.log_id, "reason": f"log has {len(lg.text)} characters (> {max_chars}); measured, not sent to the model"})
    return out


def run_probe(
    *,
    logs: list[RealLog],
    client: LLMClient,
    model: str,
    repeats: int,
    out_dir: Path,
    workers: int = 4,
    max_total_tokens: int | None = None,
    seed: int = 0,
    max_chars: int = PROBE_MAX_CHARS,
    max_output_tokens: int = 1024,
    progress: Callable[[str], None] | None = None,
    tokens_per_minute: int | None = None,
    redo_from: Path | None = None,
    repeat_start: int = 1,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
) -> Path:
    """Send every eligible log to the model in both conditions (`repeats` times), plus the constant frame without a log.

    `tokens_per_minute` paces the sending so that the (roughly estimated, chars/4 * 1.25) tokens sent in any 60 seconds stay
    under the provider's rate limit; the estimate is used for pacing only and is never reported. `redo_from` re-sends only the
    tasks that did not complete (error / skipped) in an earlier probe directory; merge the two with `merge_probe_records`.
    """
    excluded = probe_excluded(logs, max_chars)
    skip = {e["log_id"] for e in excluded}
    eligible = [lg for lg in logs if lg.log_id not in skip]
    compressed = {lg.log_id: ci_log.compress(lg.text).text for lg in eligible}
    numbers = range(repeat_start, repeat_start + repeats)  # a further pass gets its own repeat numbers, so a merge never mixes passes
    tasks: list[tuple[str, str, int]] = [(lg.log_id, arm, r) for lg in eligible for arm in PROBE_ARMS for r in numbers]
    tasks += [("FRAME", ARM_FRAME, r) for r in numbers]
    if redo_from is not None:
        todo = {(r["log_id"], r["arm"], r["repeat"]) for r in load_probe_records(redo_from) if r["status"] != "ok"}
        tasks = [t for t in tasks if t in todo]
    random.Random(seed).shuffle(tasks)
    by_id = {lg.log_id: lg for lg in eligible}
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest = {"started_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "model": model, "repeats": repeats, "seed": seed,
                "arms": list(PROBE_ARMS) + [ARM_FRAME], "logs": [lg.log_id for lg in eligible], "excluded": excluded,
                "max_chars": max_chars, "max_total_tokens": max_total_tokens, "probe_system": PROBE_SYSTEM,
                "planned_calls": len(tasks), "tokens_per_minute": tokens_per_minute, "redo_from": None if redo_from is None else str(redo_from),
                "repeat_start": repeat_start}
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
    lock = threading.Lock()
    used = {"tokens": 0, "done": 0}
    window: list[tuple[float, int]] = []  # (send time, estimated tokens) of the last 60 seconds
    fh = (out_dir / "records.jsonl").open("w", encoding="utf-8", newline="\n")

    def pace(estimated: int) -> None:
        if not tokens_per_minute:
            return
        while True:
            with lock:
                now = clock()
                window[:] = [(t, n) for t, n in window if now - t < 60.0]
                if not window or sum(n for _t, n in window) + estimated <= tokens_per_minute:
                    window.append((now, estimated))
                    return
                wait = 60.0 - (now - window[0][0]) + 0.05
            sleep(max(0.05, wait))

    def one(task: tuple[str, str, int]) -> None:
        log_id, arm, repeat = task
        lg = by_id.get(log_id)
        sent = "" if lg is None else (lg.text if arm == ARM_FULL else compressed[log_id])
        base: dict[str, Any] = {"log_id": log_id, "group": lg.group if lg else "frame", "arm": arm, "repeat": repeat, "model": model,
                                "chars_sent": len(sent), "truth": lg.truth if lg else None}
        with lock:
            over = max_total_tokens is not None and used["tokens"] >= max_total_tokens
        if over:
            rec = {**base, "status": "skipped_budget", "error": "max_total_tokens reached"}
        else:
            user = probe_user(sent) if lg else "## CI log\n```text\n\n```"
            pace(int((len(PROBE_SYSTEM) + len(user)) / 4 * 1.25))
            res = client.complete(system=PROBE_SYSTEM, user=user, model=model, max_output_tokens=max_output_tokens)
            u = res.usage
            rec = {**base, "status": "ok" if res.ok else "error", "error": res.error, "usage_source": u.source if u else None,
                   "input_tokens_actual": u.input_tokens if u else None, "output_tokens_actual": u.output_tokens if u else None,
                   "cached_input_tokens": u.cached_input_tokens if u else None, "cache_write_tokens": u.cache_write_tokens if u else None,
                   "reasoning_tokens": u.reasoning_tokens if u else None,
                   "latency_s": round(res.latency_s, 4), "response_text": res.text, "finish_reason": res.finish_reason}
            if res.ok and lg is not None:
                rec["probe"] = score_probe(lg, sent, res.text)
                rec["evidence"] = evidence_check(lg, sent)
            with lock:
                used["tokens"] += (u.total_tokens if u else 0)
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
    manifest["finished_at"] = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest["tokens_used_running_total"] = used["tokens"]
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
    return out_dir


def load_probe_records(out_dir: Path) -> list[dict[str, Any]]:
    with (out_dir / "records.jsonl").open(encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def merge_probe_records(lists: list[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    """Combine a probe with its `redo_from` follow-ups: one record per (log, condition, repeat), a completed one in preference
    to a failed or skipped one (a rate-limit error is a scheduling accident, not a result)."""
    best: dict[tuple[str, str, int], dict[str, Any]] = {}
    for recs in lists:
        for r in recs:
            key = (r["log_id"], r["arm"], r["repeat"])
            if key not in best or (best[key]["status"] != "ok" and r["status"] == "ok"):
                best[key] = r
    return list(best.values())


