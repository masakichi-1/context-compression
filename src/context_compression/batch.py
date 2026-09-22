"""OpenAI Batch API: a cheaper, asynchronous execution path for the SAME requests `experiment.py`
already builds (`prepare()`, `ARMS`, `score()`, `strict_evidence_report()` -- all reused unchanged).

This module does not change what is compressed, what is sent, or how quality/evidence is judged --
only HOW the request reaches the model (submitted as a batch job instead of one HTTP call per
request) and, for the small-scale check in `verify.py`-style callers, whether an identical repeat
hits the provider's own automatic prompt cache. No new compression mechanism; no change to
`experiment.run_experiment`'s existing synchronous path (still used by everything that already
depends on it).

Output shape: `run_experiment_batch()` writes the SAME `manifest.json` / `records.jsonl` shape as
`experiment.run_experiment()` (plus a few batch-specific manifest fields), so every existing reader
(`experiment.load_records`, `ca1_report`, `cost.py`, `tools/run_real_pr_phase5.py`) works unchanged
on a batch run's output directory.

Partial failure: a request whose line in the batch output carries an `error`, or whose `custom_id`
never comes back at all (batch marked `failed`/`expired`, or the line is simply missing), is written
as an ordinary `status: "error"` record -- exactly what a synchronous transport failure looks like
in `run_experiment`'s output -- so downstream code needs no batch-specific handling.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from context_compression.experiment import ARMS, Prepared, arm_kind, dataset_hash, prepare
from context_compression.llm import normalize_key
from context_compression.model import Case
from context_compression.quality import score
from context_compression.tokens import Usage

BASE_URL = "https://api.openai.com/v1"
TERMINAL_STATUSES = {"completed", "failed", "expired", "cancelled"}
_KEY_HEADER = "Authorization"

# (method, url, headers, body) -> (status, raw_bytes). Same shape family as llm.Transport, but with
# an explicit method and no request-shape assumption, since batch calls GET as well as POST and one
# call is a multipart upload, not a JSON body.
Requester = Callable[[str, str, dict[str, str], bytes | None], tuple[int, bytes]]


def _default_requester(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:  # noqa: S310 - fixed https URL
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


def _auth_headers(api_key: str, *, content_type: str | None = None) -> dict[str, str]:
    h = {_KEY_HEADER: f"Bearer {api_key}"}
    if content_type:
        h["Content-Type"] = content_type
    return h


def _multipart_body(fields: dict[str, str], file_field: str, filename: str, file_bytes: bytes) -> tuple[bytes, str]:
    boundary = "ccBatchBoundary" + uuid.uuid4().hex
    parts: list[bytes] = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
        f"Content-Type: application/jsonl\r\n\r\n".encode() + file_bytes + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


class BatchAPIError(RuntimeError):
    """A batch-management call (upload/create/retrieve/download) failed. Never carries the key."""


def _scrub(text: str, key: str) -> str:
    return text.replace(key, "[REDACTED_KEY]")


def upload_batch_file(api_key: str, jsonl_bytes: bytes, *, requester: Requester = _default_requester,
                       base_url: str = BASE_URL) -> str:
    key = normalize_key(api_key)
    body, content_type = _multipart_body({"purpose": "batch"}, "file", "batch_input.jsonl", jsonl_bytes)
    status, raw = requester("POST", f"{base_url}/files", _auth_headers(key, content_type=content_type), body)
    if status != 200:
        raise BatchAPIError(f"file upload failed: HTTP {status}: {_scrub(raw[:500].decode('utf-8', 'replace'), key)}")
    data = json.loads(raw)
    file_id = data.get("id")
    if not isinstance(file_id, str):
        raise BatchAPIError(f"file upload response had no usable id: {raw[:300]!r}")
    return file_id


def create_batch(api_key: str, input_file_id: str, *, endpoint: str = "/v1/chat/completions",
                  completion_window: str = "24h", requester: Requester = _default_requester,
                  base_url: str = BASE_URL) -> dict[str, Any]:
    key = normalize_key(api_key)
    payload = json.dumps({
        "input_file_id": input_file_id, "endpoint": endpoint, "completion_window": completion_window,
    }).encode("utf-8")
    status, raw = requester("POST", f"{base_url}/batches", _auth_headers(key, content_type="application/json"), payload)
    if status != 200:
        raise BatchAPIError(f"batch creation failed: HTTP {status}: {_scrub(raw[:500].decode('utf-8', 'replace'), key)}")
    return json.loads(raw)


def retrieve_batch(api_key: str, batch_id: str, *, requester: Requester = _default_requester,
                    base_url: str = BASE_URL) -> dict[str, Any]:
    key = normalize_key(api_key)
    status, raw = requester("GET", f"{base_url}/batches/{batch_id}", _auth_headers(key), None)
    if status != 200:
        raise BatchAPIError(f"batch retrieve failed: HTTP {status}: {_scrub(raw[:500].decode('utf-8', 'replace'), key)}")
    return json.loads(raw)


def download_file_content(api_key: str, file_id: str, *, requester: Requester = _default_requester,
                           base_url: str = BASE_URL) -> bytes:
    key = normalize_key(api_key)
    status, raw = requester("GET", f"{base_url}/files/{file_id}/content", _auth_headers(key), None)
    if status != 200:
        raise BatchAPIError(f"file download failed: HTTP {status}: {_scrub(raw[:500].decode('utf-8', 'replace'), key)}")
    return raw


@dataclass(frozen=True)
class PollResult:
    batch: dict[str, Any]
    timed_out: bool


def poll_batch(api_key: str, batch_id: str, *, requester: Requester = _default_requester, base_url: str = BASE_URL,
                interval_s: float = 10.0, timeout_s: float = 3600.0, sleep: Callable[[float], None] = time.sleep,
                now: Callable[[], float] = time.monotonic, on_poll: Callable[[dict[str, Any]], None] | None = None) -> PollResult:
    """Poll until the batch reaches a terminal status or `timeout_s` elapses. Never raises on timeout --
    returns the last-seen batch object with `timed_out=True` so a caller can resume later (a batch keeps
    running server-side regardless of whether anyone is polling it)."""
    started = now()
    while True:
        b = retrieve_batch(api_key, batch_id, requester=requester, base_url=base_url)
        if on_poll:
            on_poll(b)
        if b.get("status") in TERMINAL_STATUSES:
            return PollResult(b, timed_out=False)
        if now() - started >= timeout_s:
            return PollResult(b, timed_out=True)
        sleep(interval_s)


# --------------------------------------------------------------------------
# Task <-> JSONL <-> record, mirroring experiment.run_experiment's shapes exactly (duplicated rather
# than imported from inside run_experiment's closure, so the existing, tested synchronous path is
# never touched).
# --------------------------------------------------------------------------

@dataclass(frozen=True)
class BatchTask:
    custom_id: str
    case: Case
    arm: str
    repeat: int
    prepared: Prepared


def build_tasks(cases: list[Case], arm_names: list[str], repeats: int) -> list[BatchTask]:
    unknown = [a for a in arm_names if a not in ARMS]
    if unknown:
        raise ValueError(f"unknown arm(s): {unknown}")
    tasks: list[BatchTask] = []
    for c in cases:
        for a in arm_names:
            p = prepare(c, a, ARMS[a])
            for r in range(1, repeats + 1):
                tasks.append(BatchTask(f"{c.case_id}::{a}::{r}", c, a, r, p))
    ids = [t.custom_id for t in tasks]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate custom_id -- case_id/arm names must not contain '::'")
    return tasks


def write_jsonl(tasks: list[BatchTask], *, model: str, max_output_tokens: int = 4096,
                reasoning_effort: str | None = None) -> bytes:
    lines = []
    for t in tasks:
        body: dict[str, Any] = {
            "model": model,
            "messages": [{"role": "system", "content": t.prepared.system}, {"role": "user", "content": t.prepared.user}],
            "max_completion_tokens": max_output_tokens,
            "response_format": {"type": "json_object"},
        }
        if reasoning_effort is not None:
            body["reasoning_effort"] = reasoning_effort
        lines.append(json.dumps({
            "custom_id": t.custom_id, "method": "POST", "url": "/v1/chat/completions", "body": body,
        }, ensure_ascii=False))
    return ("\n".join(lines) + "\n").encode("utf-8")


def parse_output_jsonl(raw: bytes) -> dict[str, dict[str, Any]]:
    """custom_id -> {"body": <chat completion response body> } or {"error": {...}}."""
    out: dict[str, dict[str, Any]] = {}
    for line in raw.decode("utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        rec = json.loads(line)
        cid = rec.get("custom_id")
        if not isinstance(cid, str):
            continue
        if rec.get("error"):
            out[cid] = {"error": rec["error"]}
        else:
            resp = rec.get("response") or {}
            out[cid] = {"status_code": resp.get("status_code"), "body": (resp.get("body") or {})}
    return out


def _base_record(t: BatchTask, *, experiment_id: str, model: str, batch_id: str) -> dict[str, Any]:
    p = t.prepared
    return {
        "experiment_id": experiment_id, "case_id": t.case.case_id, "family": t.case.family, "arm": t.arm,
        "compression_method": t.arm, "baseline_or_compressed": arm_kind(t.arm), "repeat": t.repeat, "model": model,
        "config": ARMS[t.arm].describe(), "input_tokens_estimated": p.est_tokens,
        "request_chars": len(p.system) + len(p.user), "evidence_required": p.evidence_required,
        "evidence_retained": p.evidence_retained, "evidence_missing": list(p.evidence_missing),
        "evidence_strict_required": p.strict_required, "evidence_strict_retained": p.strict_retained,
        "evidence_strict_missing": list(p.strict_missing),
        "ci_evidence_required": p.ci_required, "ci_evidence_retained": p.ci_retained,
        "ci_evidence_missing": list(p.ci_missing),
        "ci_log_chars_original": p.ci_chars_original, "ci_log_chars_sent": p.ci_chars_sent,
        "ci_log_lines_original": p.ci_lines_original, "ci_log_lines_sent": p.ci_lines_sent,
        "ci_log_tokens_estimated_original": p.ci_est_original, "ci_log_tokens_estimated_sent": p.ci_est_sent,
        "pipeline_log": list(p.log), "batch_id": batch_id, "execution": "batch",
    }


def record_for_task(t: BatchTask, result: dict[str, Any] | None, *, experiment_id: str, model: str,
                     batch_id: str) -> dict[str, Any]:
    base = _base_record(t, experiment_id=experiment_id, model=model, batch_id=batch_id)
    if result is None:
        return {**base, "status": "error", "error": "custom_id never returned by the batch (missing output line)",
                "usage_source": None, "input_tokens_actual": None, "output_tokens_actual": None,
                "total_tokens_actual": None, "cached_input_tokens": None, "cache_write_tokens": None,
                "reasoning_tokens": None, "latency_s": None, "attempts": 0, "http_status": None,
                "finish_reason": None, "model_returned": None, "response_text": None, "quality": None}
    if "error" in result:
        err = result["error"]
        msg = err.get("message") if isinstance(err, dict) else str(err)
        return {**base, "status": "error", "error": f"batch line error: {msg}",
                "usage_source": None, "input_tokens_actual": None, "output_tokens_actual": None,
                "total_tokens_actual": None, "cached_input_tokens": None, "cache_write_tokens": None,
                "reasoning_tokens": None, "latency_s": None, "attempts": 1,
                "http_status": result.get("status_code"), "finish_reason": None, "model_returned": None,
                "response_text": None, "quality": None}
    body = result.get("body") or {}
    status_code = result.get("status_code")
    if status_code != 200:
        return {**base, "status": "error", "error": f"batch line HTTP {status_code}",
                "usage_source": None, "input_tokens_actual": None, "output_tokens_actual": None,
                "total_tokens_actual": None, "cached_input_tokens": None, "cache_write_tokens": None,
                "reasoning_tokens": None, "latency_s": None, "attempts": 1, "http_status": status_code,
                "finish_reason": None, "model_returned": None, "response_text": None, "quality": None}
    try:
        choice = body["choices"][0]
        text = choice["message"]["content"]
    except (KeyError, IndexError, TypeError):
        return {**base, "status": "error", "error": "malformed batch response body",
                "usage_source": None, "input_tokens_actual": None, "output_tokens_actual": None,
                "total_tokens_actual": None, "cached_input_tokens": None, "cache_write_tokens": None,
                "reasoning_tokens": None, "latency_s": None, "attempts": 1, "http_status": status_code,
                "finish_reason": None, "model_returned": None, "response_text": None, "quality": None}
    text = text if isinstance(text, str) else ""
    u = Usage.from_openai(body.get("usage"))
    q = score(t.case, text)
    return {
        **base, "status": "ok", "error": None,
        "usage_source": u.source if u else None,
        "input_tokens_actual": u.input_tokens if u else None,
        "output_tokens_actual": u.output_tokens if u else None,
        "total_tokens_actual": u.total_tokens if u else None,
        "cached_input_tokens": u.cached_input_tokens if u else None,
        "cache_write_tokens": u.cache_write_tokens if u else None,
        "reasoning_tokens": u.reasoning_tokens if u else None,
        "latency_s": None, "attempts": 1, "http_status": status_code,
        "finish_reason": choice.get("finish_reason") if isinstance(choice.get("finish_reason"), str) else None,
        "model_returned": body.get("model") if isinstance(body.get("model"), str) else None,
        "response_text": text,
        "quality": {"format_ok": q.format_ok, "n_findings": q.n_findings, "located": q.located,
                    "detected": q.detected, "extra_findings": q.extra_findings},
    }


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def submit_batch(*, cases: list[Case], arm_names: list[str], repeats: int, api_key: str, model: str,
                  out_dir: Path, max_output_tokens: int = 4096, completion_window: str = "24h",
                  reasoning_effort: str | None = None, requester: Requester = _default_requester,
                  base_url: str = BASE_URL) -> Path:
    """Build tasks, write the input JSONL, upload it and create the batch job. Writes
    `out_dir/manifest.json` (status: submitted) and returns `out_dir`; does NOT poll or wait --
    call `await_and_collect_batch` (possibly much later, even a different process) to finish."""
    out_dir.mkdir(parents=True, exist_ok=True)
    tasks = build_tasks(cases, arm_names, repeats)
    ds_hash = dataset_hash(cases)
    experiment_id = f"BATCH-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}-{ds_hash[:6]}"
    jsonl = write_jsonl(tasks, model=model, max_output_tokens=max_output_tokens, reasoning_effort=reasoning_effort)
    (out_dir / "batch_input.jsonl").write_bytes(jsonl)
    file_id = upload_batch_file(api_key, jsonl, requester=requester, base_url=base_url)
    batch = create_batch(api_key, file_id, completion_window=completion_window, requester=requester, base_url=base_url)
    manifest = {
        "experiment_id": experiment_id, "started_at": _now(), "model": model, "repeats": repeats,
        "arms": {a: ARMS[a].describe() for a in arm_names}, "cases": [c.case_id for c in cases],
        "dataset_hash": ds_hash, "max_output_tokens": max_output_tokens, "execution": "batch",
        "input_file_id": file_id, "batch_id": batch.get("id"), "completion_window": completion_window,
        "batch_status": batch.get("status"), "planned_calls": len(tasks), "api_key_present_in_records": False,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
    return out_dir


def collect_batch_with_cases(out_dir: Path, *, cases: list[Case], api_key: str, requester: Requester = _default_requester,
                              base_url: str = BASE_URL, interval_s: float = 10.0, timeout_s: float = 3600.0,
                              sleep: Callable[[float], None] = time.sleep, now: Callable[[], float] = time.monotonic,
                              progress: Callable[[str], None] | None = None) -> Path:
    """The resumable half of `run_experiment_batch`: given the SAME cases (unchanged) and a directory
    `submit_batch` wrote, poll for completion and write records.jsonl. Safe to call again if a
    previous call timed out (poll_batch never cancels the batch)."""
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    arm_names = list(manifest["arms"])
    repeats = manifest["repeats"]
    tasks = build_tasks([c for c in cases if c.case_id in set(manifest["cases"])], arm_names, repeats)
    by_id = {t.custom_id: t for t in tasks}

    poll = poll_batch(api_key, manifest["batch_id"], requester=requester, base_url=base_url,
                       interval_s=interval_s, timeout_s=timeout_s, sleep=sleep, now=now,
                       on_poll=(lambda b: progress(f"batch {b.get('id')}: {b.get('status')}")) if progress else None)
    manifest["batch_status"] = poll.batch.get("status")
    manifest["timed_out_waiting"] = poll.timed_out
    if poll.timed_out:
        (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
        return out_dir  # not finished yet -- call again later

    results: dict[str, dict[str, Any]] = {}
    out_file_id = poll.batch.get("output_file_id")
    if out_file_id:
        results.update(parse_output_jsonl(download_file_content(api_key, out_file_id, requester=requester, base_url=base_url)))
    err_file_id = poll.batch.get("error_file_id")
    if err_file_id:
        for cid, e in parse_output_jsonl(download_file_content(api_key, err_file_id, requester=requester, base_url=base_url)).items():
            results.setdefault(cid, e)

    records_path = out_dir / "records.jsonl"
    with records_path.open("w", encoding="utf-8", newline="\n") as fh:
        for t in tasks:
            rec = record_for_task(t, results.get(t.custom_id), experiment_id=manifest["experiment_id"],
                                   model=manifest["model"], batch_id=manifest["batch_id"])
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
    manifest["finished_at"] = _now()
    manifest["records_written"] = len(tasks)
    manifest["records_missing_or_errored"] = sum(1 for t in tasks if by_id[t.custom_id].custom_id not in results
                                                  or "error" in results.get(t.custom_id, {}))
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8", newline="\n")
    return out_dir


def run_experiment_batch(*, cases: list[Case], arm_names: list[str], api_key: str, model: str, repeats: int,
                          out_dir: Path, max_output_tokens: int = 4096, completion_window: str = "24h",
                          reasoning_effort: str | None = None, requester: Requester = _default_requester,
                          base_url: str = BASE_URL, interval_s: float = 10.0, timeout_s: float = 3600.0,
                          sleep: Callable[[float], None] = time.sleep, now: Callable[[], float] = time.monotonic,
                          progress: Callable[[str], None] | None = None) -> Path:
    """Submit + wait (bounded by `timeout_s`) + collect, in one call -- the batch-API analogue of
    `experiment.run_experiment`, writing the same `manifest.json`/`records.jsonl` shape. If the batch
    has not reached a terminal status within `timeout_s`, returns with `manifest["timed_out_waiting"]
    = True` and no records.jsonl yet; call `collect_batch_with_cases(out_dir, cases=cases, ...)` again
    later (a fresh, larger `timeout_s` if needed) to finish -- the batch itself keeps running
    server-side regardless."""
    submit_batch(cases=cases, arm_names=arm_names, repeats=repeats, api_key=api_key, model=model, out_dir=out_dir,
                 max_output_tokens=max_output_tokens, completion_window=completion_window,
                 reasoning_effort=reasoning_effort, requester=requester, base_url=base_url)
    if progress:
        progress(f"batch submitted, waiting up to {timeout_s:.0f}s")
    return collect_batch_with_cases(out_dir, cases=cases, api_key=api_key, requester=requester, base_url=base_url,
                                     interval_s=interval_s, timeout_s=timeout_s, sleep=sleep, now=now, progress=progress)
