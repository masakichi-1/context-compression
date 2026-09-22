"""Real-log test: corpus loading, provider token counts, evidence checks, the probe, the report, the counting client."""

from __future__ import annotations

import csv
import json

import pytest

from context_compression import ci_log, real_logs, real_report
from context_compression.cli import main
from context_compression.llm import LLMResult, OpenAIChatClient
from context_compression.real_logs import ARM_CI, ARM_FRAME, ARM_FULL, RealLog
from context_compression.tokens import Usage

PASSED = [f"2026-09-21T10:00:{i % 60:02d}.{i:07d}Z tests/svc/test_case_{i:04d}.py::test_case_{i} PASSED" for i in range(60)]
HOSTED_OK = "\n".join(["2026-09-21T10:00:00.0000000Z ##[section]Starting: job", *PASSED, "2026-09-21T10:01:00.0000000Z ##[section]Finishing: job"]) + "\n"
HOSTED_FAIL = "\n".join(["2026-09-21T10:00:00.0000000Z ##[section]Starting: job", *PASSED,
                         "2026-09-21T10:00:59.0000000Z error: linker command failed with exit code 1",
                         "2026-09-21T10:01:00.0000000Z ##[error]Bash exited with code '1'.",
                         "2026-09-21T10:01:01.0000000Z ##[section]Finishing: job"]) + "\n"
HOSTED_FAIL_INVISIBLE = "\n".join(["2026-09-21T10:00:00.0000000Z ##[section]Starting: Prepare job", "2026-09-21T10:00:01.0000000Z done"]) + "\n"
PYTEST_FAIL = ("..........F..........   [100%]\n=== FAILURES ===\n___ test_x ___\nE   assert 1 == 2\n\ntests/t.py:3: AssertionError\n"
               "=== short test summary info ===\nFAILED tests/t.py::test_x\n=== 1 failed, 20 passed in 1.23s ===\n")


def entry(log_id, text, **extra):
    return {"log_id": log_id, "source": "s", "url": "u", "feedstock": "f", "step": "st", "stratum": "succeeded/short", "ci_build_result": "succeeded",
            "ci_step_result": "succeeded", "finish_time": "t", **extra}


@pytest.fixture()
def real_dir(tmp_path):
    (tmp_path / "corpus").mkdir()
    logs = {"H01": (HOSTED_OK, "succeeded"), "H02": (HOSTED_FAIL, "failed"), "H03": (HOSTED_FAIL_INVISIBLE, "failed")}
    for k, (t, _r) in logs.items():
        (tmp_path / "corpus" / f"{k}.log").write_text(t, encoding="utf-8", newline="\n")
    (tmp_path / "corpus" / "L01.log").write_text(PYTEST_FAIL, encoding="utf-8", newline="\n")
    (tmp_path / "hosted_manifest.json").write_text(json.dumps({"logs": [entry(k, t, ci_step_result=r) for k, (t, r) in logs.items()]}), encoding="utf-8")
    (tmp_path / "local_manifest.json").write_text(json.dumps({"logs": [{"log_id": "L01", "truth": "failed", "truth_source": "pytest summary",
                                                                       "source": "x", "produced_by": "pytest -q", "file_modified": "t"}]}), encoding="utf-8")
    return tmp_path


def count(text: str) -> int:
    return max(1, len(text) // 4)


def test_ground_truth_comes_from_the_ci_verdict_and_an_invisible_failure_is_excluded(real_dir):
    logs = {lg.log_id: lg for lg in real_logs.load_corpus(real_dir)}
    assert logs["H01"].truth == "passed" and logs["H02"].truth == "failed" and logs["L01"].truth == "failed" and logs["L01"].group == "local_runner"
    assert logs["H03"].truth is None and "not visible" in logs["H03"].truth_source
    ex = real_logs.probe_excluded(list(logs.values()), max_chars=10**6)
    assert [e["log_id"] for e in ex] == ["H03"]


def test_too_large_logs_are_excluded_from_the_probe_with_the_reason(real_dir):
    logs = real_logs.load_corpus(real_dir)
    ex = {e["log_id"]: e["reason"] for e in real_logs.probe_excluded(logs, max_chars=len(PYTEST_FAIL) + 5)}
    assert "H01" in ex and "not sent to the model" in ex["H01"] and "L01" not in ex and "H03" in ex


def test_native_evidence_is_the_ci_systems_own_error_marks(real_dir):
    logs = {lg.log_id: lg for lg in real_logs.load_corpus(real_dir)}
    assert real_logs.native_evidence_lines(logs["H02"]) == ("2026-09-21T10:01:00.0000000Z ##[error]Bash exited with code '1'.",)
    assert real_logs.native_evidence_lines(logs["H01"]) == ()
    nat = real_logs.native_evidence_lines(logs["L01"])
    assert nat[0] == "FAILED tests/t.py::test_x" and nat[-1].endswith("1 failed, 20 passed in 1.23s ===")


def test_a_log_is_compressed_counted_and_checked(real_dir):
    lg = {x.log_id: x for x in real_logs.load_corpus(real_dir)}["H02"]
    row = real_logs.analyse_log(lg, count)
    assert row["tokens_provider"] == count(lg.text) and row["tokens_provider_compressed"] == count(ci_log.compress(lg.text).text)
    assert row["token_reduction_pct"] > 0 and row["runs_collapsed"] >= 1
    assert row["evidence_complete"] and row["native_required"] == 1 and row["broad_required"] >= 2
    assert row["tokens_estimated"] > row["tokens_estimated_compressed"]


def test_a_refused_token_count_is_recorded_not_replaced_by_an_estimate(real_dir):
    def refuse(_t):
        raise RuntimeError("HTTP 400: context length exceeded")

    row = real_logs.analyse_log({x.log_id: x for x in real_logs.load_corpus(real_dir)}["H01"], refuse)
    assert row["tokens_provider"] is None and row["token_reduction_pct"] is None and "context length" in row["count_error"]
    assert row["tokens_estimated"] > 0 and row["char_reduction_pct"] > 0  # the deterministic parts are still there
    assert real_report.group_summary([row])["token_weighted_reduction_pct"] is None


def test_the_evidence_checks_notice_a_lossy_log(real_dir):
    lg = {x.log_id: x for x in real_logs.load_corpus(real_dir)}["H02"]
    assert real_logs.evidence_check(lg, lg.text)["evidence_complete"]
    lossy = lg.text.replace("2026-09-21T10:01:00.0000000Z ##[error]Bash exited with code '1'.\n", "")
    ev = real_logs.evidence_check(lg, lossy)
    assert not ev["evidence_complete"] and ev["native_retained"] == 0 and ev["native_missing"]
    ev2 = real_logs.evidence_check(lg, "\n".join(lg.text.split("\n")[-2:]))
    assert not ev2["evidence_complete"] and ev2["broad_retained"] < ev2["broad_required"]


def L(text, truth):
    return RealLog("X", "hosted_ci", text, truth, "t")


def answer(result, line):
    return json.dumps({"ci_result": result, "evidence_line": line, "reason": "r"})


def test_probe_scoring_needs_the_right_result_and_a_real_failure_bearing_line():
    lg = L(HOSTED_FAIL, "failed")
    good = real_logs.score_probe(lg, HOSTED_FAIL, answer("failed", "##[error]Bash exited with code '1'."))
    assert good["correct"] and good["cited_in_sent_log"] and good["cited_failure_bearing"]
    assert not real_logs.score_probe(lg, HOSTED_FAIL, answer("passed", "##[error]Bash exited with code '1'."))["correct"]
    assert not real_logs.score_probe(lg, HOSTED_FAIL, answer("failed", "an invented line that is not in the log"))["correct"]
    boring = real_logs.score_probe(lg, HOSTED_FAIL, answer("failed", "tests/svc/test_case_0001.py::test_case_1 PASSED"))
    assert boring["cited_in_original_log"] and boring["cited_failure_bearing"] is False and not boring["correct"]
    assert not real_logs.score_probe(lg, HOSTED_FAIL, "not json")["correct"]
    assert not real_logs.score_probe(lg, HOSTED_FAIL, None)["parsed"]


def test_a_line_that_the_compression_removed_cannot_be_cited_from_the_sent_log():
    lg = L(HOSTED_OK, "passed")
    sent = ci_log.compress(HOSTED_OK).text
    removed = "tests/svc/test_case_0030.py::test_case_30 PASSED"
    s = real_logs.score_probe(lg, sent, answer("passed", removed))
    assert s["cited_in_original_log"] and not s["cited_in_sent_log"] and not s["correct"]
    assert real_logs.score_probe(lg, sent, answer("passed", "##[section]Finishing: job"))["correct"]


def test_a_log_whose_truth_is_unknown_is_never_scored_correct():
    s = real_logs.score_probe(L(HOSTED_FAIL_INVISIBLE, None), HOSTED_FAIL_INVISIBLE, answer("passed", "2026-09-21T10:00:01.0000000Z done"))
    assert s["result_correct"] is None and not s["correct"]


class Reader:
    """A model that reads the log in the request: says failed iff it sees the error marker; cites that line (or the last line)."""

    def __init__(self):
        self.calls = 0

    def complete(self, *, system, user, model, max_output_tokens):
        self.calls += 1
        lines = user.split("\n")
        err = next((ln for ln in lines if "##[error]" in ln), None)
        text = answer("failed", err[err.index("##[error]"):]) if err else answer("passed", "##[section]Finishing: job")
        n = len(system + user) // 4
        return LLMResult(True, text, Usage(n, 30, n + 30, n // 3, 0, "provider"), 0.1, 1, 200, None, "m", "stop")


def test_the_probe_runs_both_conditions_on_eligible_logs_plus_the_constant_frame(real_dir):
    logs = real_logs.load_corpus(real_dir)
    client = Reader()
    d = real_logs.run_probe(logs=logs, client=client, model="m", repeats=2, out_dir=real_dir / "probe", seed=3)
    recs = real_logs.load_probe_records(d)
    man = json.loads((d / "manifest.json").read_text(encoding="utf-8"))
    assert man["logs"] == ["H01", "H02", "L01"] and [e["log_id"] for e in man["excluded"]] == ["H03"]
    assert len(recs) == 3 * 2 * 2 + 2 == client.calls
    by = {(r["log_id"], r["arm"], r["repeat"]): r for r in recs}
    assert by[("H02", ARM_FULL, 1)]["chars_sent"] == len(HOSTED_FAIL) and by[("H02", ARM_CI, 1)]["chars_sent"] < len(HOSTED_FAIL)
    assert all(r["probe"]["correct"] for r in recs if r["arm"] in (ARM_FULL, ARM_CI) and r["log_id"] in ("H01", "H02"))
    assert by[("H02", ARM_CI, 1)]["input_tokens_actual"] < by[("H02", ARM_FULL, 1)]["input_tokens_actual"]
    assert {r["arm"] for r in recs} == {ARM_FULL, ARM_CI, ARM_FRAME}


def test_the_token_brake_skips_calls_and_records_it(real_dir):
    d = real_logs.run_probe(logs=real_logs.load_corpus(real_dir), client=Reader(), model="m", repeats=1, out_dir=real_dir / "p2", max_total_tokens=1, workers=1)
    st = [r["status"] for r in real_logs.load_probe_records(d)]
    assert st.count("ok") == 1 and st.count("skipped_budget") == len(st) - 1


class FlakyReader(Reader):
    """Fails the first `fail` calls with a rate-limit error, like the provider's TPM limit."""

    def __init__(self, fail):
        super().__init__()
        self.fail = fail

    def complete(self, **kw):
        if self.calls < self.fail:
            self.calls += 1
            return LLMResult(False, None, None, 0.1, 2, 429, "HTTP 429: rate limit")
        return super().complete(**kw)


def test_only_the_tasks_that_did_not_complete_are_redone_and_the_merge_prefers_completed_records(real_dir):
    logs = real_logs.load_corpus(real_dir)
    first = real_logs.run_probe(logs=logs, client=FlakyReader(fail=5), model="m", repeats=1, out_dir=real_dir / "a", workers=1, seed=2)
    recs_a = real_logs.load_probe_records(first)
    failed = {(r["log_id"], r["arm"], r["repeat"]) for r in recs_a if r["status"] != "ok"}
    assert len(failed) == 5
    client = Reader()
    second = real_logs.run_probe(logs=logs, client=client, model="m", repeats=1, out_dir=real_dir / "b", redo_from=first, workers=1, seed=9)
    recs_b = real_logs.load_probe_records(second)
    assert client.calls == 5 and {(r["log_id"], r["arm"], r["repeat"]) for r in recs_b} == failed
    merged = real_logs.merge_probe_records([recs_a, recs_b])
    assert len(merged) == len(recs_a) and all(r["status"] == "ok" for r in merged)
    assert json.loads((second / "manifest.json").read_text(encoding="utf-8"))["redo_from"] == str(first)
    # merging in the other order gives the same completed set
    assert all(r["status"] == "ok" for r in real_logs.merge_probe_records([recs_b, recs_a]))


def test_a_further_pass_gets_its_own_repeat_numbers_and_merges_without_loss(real_dir):
    logs = real_logs.load_corpus(real_dir)
    a = real_logs.run_probe(logs=logs, client=Reader(), model="m", repeats=1, out_dir=real_dir / "p1", seed=1)
    b = real_logs.run_probe(logs=logs, client=Reader(), model="m", repeats=2, repeat_start=2, out_dir=real_dir / "p2", seed=2)
    ra, rb = real_logs.load_probe_records(a), real_logs.load_probe_records(b)
    assert {r["repeat"] for r in ra} == {1} and {r["repeat"] for r in rb} == {2, 3}
    merged = real_logs.merge_probe_records([ra, rb])
    assert len(merged) == len(ra) + len(rb) and {r["repeat"] for r in merged} == {1, 2, 3}


def test_pacing_keeps_every_60_second_window_under_the_limit(real_dir):
    now = {"t": 0.0}
    sent: list[tuple[float, int]] = []

    class Clocked(Reader):
        def complete(self, *, system, user, model, max_output_tokens):
            sent.append((now["t"], int((len(system) + len(user)) / 4 * 1.25)))
            return super().complete(system=system, user=user, model=model, max_output_tokens=max_output_tokens)

    def sleep(s):
        now["t"] += s

    limit = 4000
    real_logs.run_probe(logs=real_logs.load_corpus(real_dir), client=Clocked(), model="m", repeats=2, out_dir=real_dir / "paced",
                        workers=1, seed=1, tokens_per_minute=limit, clock=lambda: now["t"], sleep=sleep)
    assert len(sent) > 10 and now["t"] > 0  # it did have to wait
    for i, (ti, _n) in enumerate(sent):
        window = [n for tj, n in sent[: i + 1] if ti - tj < 60.0]  # what had been sent in the 60 seconds up to and including this call
        assert sum(window) <= limit or len(window) == 1  # only a lone request larger than the whole limit may exceed it


@pytest.fixture()
def analysed(real_dir):
    rows = [real_logs.analyse_log(lg, count) for lg in real_logs.load_corpus(real_dir)]
    d = real_logs.run_probe(logs=real_logs.load_corpus(real_dir), client=Reader(), model="m", repeats=2, out_dir=real_dir / "probe", seed=1)
    (real_dir / "analysis.json").write_text(json.dumps({"rows": rows}), encoding="utf-8")
    return rows, real_logs.load_probe_records(d), d


def test_the_report_keeps_hosted_and_local_apart_and_reports_probe_and_request_tokens(analysed):
    rows, recs, _ = analysed
    a = real_report.analyse(rows, recs, [{"log_id": "H03", "reason": "invisible"}])
    assert a["groups"]["hosted_ci"]["n"] == 3 and a["groups"]["local_runner"]["n"] == 1
    p = a["probe"]["groups"]["hosted_ci"]["arms"]
    assert p[ARM_FULL]["correct"] == p[ARM_FULL]["ok"] == 4 and p[ARM_CI]["both"] == 4
    assert a["probe"]["groups"]["hosted_ci"]["request_input_reduction_pct"] > 0
    per = {r["log_id"]: r for r in a["per_log"]}
    assert per["H02"]["probe_runs"] == 2 and per["H02"]["request_input_reduction_pct"] > 0 and per["H03"]["probe_runs"] == 0
    assert per["H02"]["ci_section_tokens_E"] > per["H02"]["ci_section_tokens_E_plus_CI"]
    text = real_report.render(a)
    assert "REAL DATA ONLY" in text and "NOT defect detection" in text and "H03: invisible" in text and "hosted CI" in text and "local runner" in text


def test_the_report_without_a_probe_says_so(analysed):
    rows, _r, _d = analysed
    assert "No probe records were given" in real_report.render(real_report.analyse(rows, None))


def test_the_cli_writes_the_real_log_report_and_the_per_log_file(analysed, real_dir, capsys):
    _rows, _recs, d = analysed
    out = real_dir / "rep"
    assert main(["report-real", str(real_dir), "--probe", str(d), "--out", str(out)]) == 0
    assert {p.name for p in out.iterdir()} == {"real_ci_report.md", "real_ci_summary.json", "per_log_real_ci.csv"}
    rows = list(csv.DictReader((out / "per_log_real_ci.csv").open(encoding="utf-8")))
    assert [r["log_id"] for r in rows] == ["H01", "H02", "H03", "L01"] and list(rows[0]) == real_report.CSV_COLUMNS
    assert "4 per-log rows" in capsys.readouterr().out


def test_the_cost_cli_reports_tokens_without_prices_and_cost_with_them(analysed, real_dir, capsys):
    _rows, _recs, d = analysed
    assert main(["report-cost", "--real-probe", str(d), "--out", str(real_dir / "c1")]) == 0
    assert "NOT computed" in capsys.readouterr().out
    assert main(["report-cost", "--real-probe", str(d), "--price-input", "1", "--price-cached-input", "0.1", "--price-output", "4",
                 "--price-source", "test", "--out", str(real_dir / "c2")]) == 0
    shown = capsys.readouterr().out
    assert "COLD basis" in shown and "AS-BILLED basis" in shown and "Source: test" in shown
    assert "hosted CI logs" in shown and "local runner logs" in shown  # hosted and local logs are costed separately, never pooled
    assert "priced as plain input" in shown  # no cache-write price was given, and the report says how writes were priced
    with pytest.raises(SystemExit):
        main(["report-cost", "--real-probe", str(d), "--price-input", "1", "--price-cached-input", "0.1", "--price-output", "4", "--out", str(real_dir / "c3")])


# ---- the provider token-count call --------------------------------------------------------------

KEY = "sk-test-" + "a" * 30


def make_client(responses):
    seen = []

    def transport(url, headers, body, timeout):
        seen.append((url, json.loads(body)))
        return responses.pop(0)

    return OpenAIChatClient(KEY, transport=transport, sleep=lambda s: None, max_attempts=3), seen


def test_count_input_tokens_returns_the_providers_number():
    c, seen = make_client([(200, json.dumps({"object": "response.input_tokens", "input_tokens": 107}).encode())])
    assert c.count_input_tokens("hello", model="m") == 107
    assert seen[0][0].endswith("/v1/responses/input_tokens") and seen[0][1] == {"model": "m", "input": "hello"}


def test_count_input_tokens_retries_a_rate_limit_and_gives_up_on_a_client_error():
    c, seen = make_client([(429, b"slow down"), (200, b'{"input_tokens": 5}')])
    assert c.count_input_tokens("x", model="m") == 5 and len(seen) == 2
    c2, seen2 = make_client([(400, f"bad request echoing {KEY}".encode())])
    with pytest.raises(RuntimeError) as e:
        c2.count_input_tokens("x", model="m")
    assert "HTTP 400" in str(e.value) and KEY not in str(e.value) and len(seen2) == 1


def test_count_input_tokens_never_invents_a_count():
    for body in (b"not json", b'{"other": 1}', b'{"input_tokens": "many"}'):
        c, _ = make_client([(200, body)])
        with pytest.raises(RuntimeError):
            c.count_input_tokens("x", model="m")
