"""OpenAI Batch API path: offline only (a fake requester stands in for the network -- no real HTTP,
no API key needed). Locks in the JSONL shapes, the manifest/records.jsonl format compatibility with
`experiment.load_records`, partial-failure handling, and that the API key is never leaked into an
error message."""

from __future__ import annotations

import json

import pytest

from context_compression import batch
from context_compression.dataset import build_cases
from context_compression.experiment import ARMS, load_records

CASES = build_cases()
A1 = next(c for c in CASES if c.case_id == "CC-A1")
A2 = next(c for c in CASES if c.case_id == "CC-A2")


def test_build_tasks_shape_and_unique_custom_ids():
    tasks = batch.build_tasks([A1, A2], ["baseline", "dedup"], repeats=2)
    assert len(tasks) == 2 * 2 * 2
    ids = [t.custom_id for t in tasks]
    assert len(set(ids)) == len(ids)
    assert {t.custom_id for t in tasks if t.case.case_id == "CC-A1" and t.arm == "baseline"} == {
        "CC-A1::baseline::1", "CC-A1::baseline::2",
    }


def test_build_tasks_rejects_unknown_arm():
    with pytest.raises(ValueError, match="unknown arm"):
        batch.build_tasks([A1], ["not-a-real-arm"], repeats=1)


def test_write_jsonl_matches_prepared_request_and_model():
    tasks = batch.build_tasks([A1], ["baseline"], repeats=1)
    raw = batch.write_jsonl(tasks, model="gpt-5.6-luna", max_output_tokens=999)
    lines = [json.loads(x) for x in raw.decode("utf-8").splitlines() if x.strip()]
    assert len(lines) == 1
    line = lines[0]
    assert line["custom_id"] == "CC-A1::baseline::1"
    assert line["method"] == "POST" and line["url"] == "/v1/chat/completions"
    assert line["body"]["model"] == "gpt-5.6-luna"
    assert line["body"]["max_completion_tokens"] == 999
    assert line["body"]["messages"][0] == {"role": "system", "content": tasks[0].prepared.system}
    assert line["body"]["messages"][1] == {"role": "user", "content": tasks[0].prepared.user}


def test_parse_output_jsonl_success_and_error_lines():
    raw = "\n".join([
        json.dumps({"custom_id": "a", "response": {"status_code": 200, "body": {"choices": []}}, "error": None}),
        json.dumps({"custom_id": "b", "response": None, "error": {"code": "x", "message": "boom"}}),
        "",  # trailing blank line must be tolerated
    ]).encode("utf-8")
    out = batch.parse_output_jsonl(raw)
    assert out["a"] == {"status_code": 200, "body": {"choices": []}}
    assert out["b"] == {"error": {"code": "x", "message": "boom"}}


def _findings_body(case, correct: bool) -> dict:
    d = case.defect
    desc = " ".join(d.keywords) if correct else "NameError: not imported"
    text = json.dumps({"findings": [{"file": d.file, "line": d.line, "severity": "high", "description": desc}]})
    return {
        "id": "chatcmpl-x", "model": "gpt-5.6-luna",
        "choices": [{"message": {"content": text}, "finish_reason": "stop"}],
        "usage": {"prompt_tokens": 1234, "completion_tokens": 56, "total_tokens": 1290,
                   "prompt_tokens_details": {"cached_tokens": 111}},
    }


def test_record_for_task_ok_error_and_missing_all_produce_load_records_compatible_rows(tmp_path):
    tasks = batch.build_tasks([A1], ["baseline"], repeats=1)
    t = tasks[0]

    ok = batch.record_for_task(t, {"status_code": 200, "body": _findings_body(A1, correct=True)},
                                experiment_id="E1", model="gpt-5.6-luna", batch_id="batch_1")
    assert ok["status"] == "ok" and ok["quality"]["detected"] is True
    assert ok["input_tokens_actual"] == 1234 and ok["cached_input_tokens"] == 111
    assert ok["usage_source"] == "provider" and ok["execution"] == "batch"

    err = batch.record_for_task(t, {"error": {"message": "rate limited"}},
                                 experiment_id="E1", model="gpt-5.6-luna", batch_id="batch_1")
    assert err["status"] == "error" and "rate limited" in err["error"]
    assert err["input_tokens_actual"] is None

    missing = batch.record_for_task(t, None, experiment_id="E1", model="gpt-5.6-luna", batch_id="batch_1")
    assert missing["status"] == "error" and "never returned" in missing["error"]

    # Written through the normal jsonl + load_records path, exactly like a synchronous run's output.
    out_dir = tmp_path / "run"
    out_dir.mkdir()
    (out_dir / "records.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in (ok, err, missing)) + "\n", encoding="utf-8")
    rows = load_records(out_dir)
    assert len(rows) == 3 and {r["status"] for r in rows} == {"ok", "error"}


class FakeRequester:
    """A minimal, deterministic stand-in for the OpenAI HTTP surface `batch.py` calls. No network."""

    def __init__(self, *, output_lines: list[dict], error_lines: list[dict] | None = None,
                 statuses_before_completed: int = 2, api_key: str = "sk-test-key-0123456789abcdef"):
        self.output_lines = output_lines
        self.error_lines = error_lines or []
        self.statuses_before_completed = statuses_before_completed
        self.retrieve_calls = 0
        self.api_key = api_key
        self.uploaded_files: dict[str, bytes] = {}
        self._next_file_id = 1

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, bytes]:
        assert headers["Authorization"] == f"Bearer {self.api_key}"
        if url.endswith("/files") and method == "POST":
            fid = f"file-in-{self._next_file_id}"
            self._next_file_id += 1
            self.uploaded_files[fid] = body
            return 200, json.dumps({"id": fid, "purpose": "batch"}).encode()
        if url.endswith("/batches") and method == "POST":
            return 200, json.dumps({"id": "batch_abc", "status": "validating"}).encode()
        if "/batches/batch_abc" in url and method == "GET":
            self.retrieve_calls += 1
            if self.retrieve_calls <= self.statuses_before_completed:
                return 200, json.dumps({"id": "batch_abc", "status": "in_progress"}).encode()
            resp = {"id": "batch_abc", "status": "completed", "output_file_id": "file-out-1"}
            if self.error_lines:
                resp["error_file_id"] = "file-err-1"
            return 200, json.dumps(resp).encode()
        if url.endswith("/files/file-out-1/content") and method == "GET":
            return 200, ("\n".join(json.dumps(x) for x in self.output_lines) + "\n").encode()
        if url.endswith("/files/file-err-1/content") and method == "GET":
            return 200, ("\n".join(json.dumps(x) for x in self.error_lines) + "\n").encode()
        raise AssertionError(f"unexpected call: {method} {url}")


def test_submit_and_collect_batch_end_to_end_with_partial_failure(tmp_path):
    tasks = batch.build_tasks([A1], ["baseline", "dedup"], repeats=1)
    ids = sorted(t.custom_id for t in tasks)
    assert len(ids) == 2
    ok_id, missing_id = ids[0], ids[1]

    requester = FakeRequester(output_lines=[
        {"custom_id": ok_id, "response": {"status_code": 200, "body": _findings_body(A1, correct=True)}, "error": None},
        # missing_id deliberately never appears -> must surface as a "missing" error record
    ])

    out_dir = tmp_path / "batchrun"
    result_dir = batch.run_experiment_batch(
        cases=[A1], arm_names=["baseline", "dedup"], repeats=1, api_key=requester.api_key, model="gpt-5.6-luna",
        out_dir=out_dir, requester=requester, interval_s=0.0, timeout_s=10.0, sleep=lambda s: None,
    )
    assert result_dir == out_dir
    rows = {r["case_id"] + "::" + r["arm"] + "::" + str(r["repeat"]): r for r in load_records(out_dir)}
    assert len(rows) == 2
    ok_row = rows[ok_id]
    assert ok_row["status"] == "ok" and ok_row["quality"]["detected"] is True and ok_row["execution"] == "batch"
    missing_row = rows[missing_id]
    assert missing_row["status"] == "error" and "never returned" in missing_row["error"]

    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["batch_status"] == "completed" and manifest["records_missing_or_errored"] == 1
    assert manifest["execution"] == "batch"
    # the uploaded input file really does contain both custom_ids
    uploaded = list(requester.uploaded_files.values())[0].decode("utf-8")
    assert ok_id in uploaded and missing_id in uploaded


def test_error_line_in_output_becomes_an_error_record(tmp_path):
    tasks = batch.build_tasks([A1], ["baseline"], repeats=1)
    cid = tasks[0].custom_id
    requester = FakeRequester(output_lines=[
        {"custom_id": cid, "response": None, "error": {"code": "server_error", "message": "boom"}},
    ], statuses_before_completed=0)
    out_dir = tmp_path / "batchrun2"
    batch.run_experiment_batch(cases=[A1], arm_names=["baseline"], repeats=1, api_key=requester.api_key,
                                model="gpt-5.6-luna", out_dir=out_dir, requester=requester, interval_s=0.0,
                                timeout_s=10.0, sleep=lambda s: None)
    rows = load_records(out_dir)
    assert len(rows) == 1 and rows[0]["status"] == "error" and "boom" in rows[0]["error"]


def test_poll_batch_stops_as_soon_as_terminal_and_never_sleeps_after():
    requester = FakeRequester(output_lines=[], statuses_before_completed=3)
    sleeps: list[float] = []
    clock = {"t": 0.0}
    result = batch.poll_batch(requester.api_key, "batch_abc", requester=requester, interval_s=5.0, timeout_s=1000.0,
                               sleep=lambda s: (sleeps.append(s), clock.__setitem__("t", clock["t"] + s)),
                               now=lambda: clock["t"])
    assert result.timed_out is False and result.batch["status"] == "completed"
    assert len(sleeps) == 3  # slept once per non-terminal poll (3 in_progress responses), none after completed


def test_poll_batch_returns_timed_out_instead_of_raising():
    requester = FakeRequester(output_lines=[], statuses_before_completed=10_000)
    clock = {"t": 0.0}
    result = batch.poll_batch(requester.api_key, "batch_abc", requester=requester, interval_s=5.0, timeout_s=12.0,
                               sleep=lambda s: clock.__setitem__("t", clock["t"] + s), now=lambda: clock["t"])
    assert result.timed_out is True
    assert result.batch["status"] == "in_progress"


def test_collect_batch_with_cases_is_resumable_after_a_timeout(tmp_path):
    """First collect call times out (batch still in progress); a second call, once it finishes, writes records."""
    tasks = batch.build_tasks([A1], ["baseline"], repeats=1)
    cid = tasks[0].custom_id
    requester = FakeRequester(output_lines=[
        {"custom_id": cid, "response": {"status_code": 200, "body": _findings_body(A1, correct=True)}, "error": None},
    ], statuses_before_completed=5)
    out_dir = tmp_path / "resumable"
    batch.submit_batch(cases=[A1], arm_names=["baseline"], repeats=1, api_key=requester.api_key, model="gpt-5.6-luna",
                        out_dir=out_dir, requester=requester)
    clock = {"t": 0.0}
    r1 = batch.collect_batch_with_cases(out_dir, cases=[A1], api_key=requester.api_key, requester=requester,
                                         interval_s=1.0, timeout_s=2.0, sleep=lambda s: clock.__setitem__("t", clock["t"] + s),
                                         now=lambda: clock["t"])
    assert not (r1 / "records.jsonl").exists()
    assert json.loads((r1 / "manifest.json").read_text(encoding="utf-8"))["timed_out_waiting"] is True

    r2 = batch.collect_batch_with_cases(out_dir, cases=[A1], api_key=requester.api_key, requester=requester,
                                         interval_s=1.0, timeout_s=100.0, sleep=lambda s: None, now=lambda: 0.0)
    assert (r2 / "records.jsonl").exists()
    rows = load_records(r2)
    assert len(rows) == 1 and rows[0]["status"] == "ok"


def test_management_call_errors_never_leak_the_api_key():
    key = "sk-super-secret-key-abcdefghijklmnop"

    def echoes_key_back(method, url, headers, body):
        return 500, f"internal error, saw key {key} in request".encode()

    with pytest.raises(batch.BatchAPIError) as exc_info:
        batch.upload_batch_file(key, b'{"a":1}\n', requester=echoes_key_back)
    assert key not in str(exc_info.value)
    assert "[REDACTED_KEY]" in str(exc_info.value)


def test_upload_and_create_and_retrieve_and_download_send_expected_method_and_url():
    seen = []

    def recorder(method, url, headers, body):
        seen.append((method, url))
        if url.endswith("/files"):
            return 200, b'{"id": "file-1"}'
        if url.endswith("/batches"):
            return 200, b'{"id": "batch-1", "status": "validating"}'
        if url.endswith("/batches/batch-1"):
            return 200, b'{"id": "batch-1", "status": "completed", "output_file_id": "file-out"}'
        if url.endswith("/files/file-out/content"):
            return 200, b'{"custom_id": "x", "response": {"status_code": 200, "body": {}}, "error": null}\n'
        raise AssertionError(url)

    key = "sk-abc0123456789xyz-longenough"
    fid = batch.upload_batch_file(key, b"{}\n", requester=recorder)
    b = batch.create_batch(key, fid, requester=recorder)
    got = batch.retrieve_batch(key, b["id"], requester=recorder)
    content = batch.download_file_content(key, got["output_file_id"], requester=recorder)
    assert fid == "file-1" and got["status"] == "completed"
    assert b"custom_id" in content
    assert [m for m, _ in seen] == ["POST", "POST", "GET", "GET"]
