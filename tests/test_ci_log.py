"""Evidence-preserving CI-log reduction: the compressor, the independent evidence check, the arms."""

from __future__ import annotations

import json
import random
from dataclasses import replace

import pytest

from context_compression import ci_log
from context_compression.dataset import build_cases
from context_compression.experiment import (
    ARM_GROUPS, ARMS, CI_CONTROL_ARM, CI_LOG_ARMS, CONTROL_ARMS, E_ARM, E_CI_ARM, expand_arms, load_records, prepare,
    run_experiment,
)
from context_compression.llm import LLMResult
from context_compression.model import Case, Defect
from context_compression.pipeline import PipelineConfig, build_bundle
from context_compression.prompt import render
from context_compression.quality import ci_evidence_lines, ci_evidence_report
from context_compression.tokens import Usage

CASES = build_cases()
BY_ID = {c.case_id: c for c in CASES}


def passed(n: int, start: int = 0, pkg: str = "svc") -> list[str]:
    return [f"tests/{pkg}/test_case_{i:04d}.py::test_case_{i} PASSED" for i in range(start, start + n)]


def lines_of(res: ci_log.CiLogResult) -> list[str]:
    return res.text.split("\n")


# ---- the compressor ----------------------------------------------------------------------------

def test_a_run_of_same_form_lines_becomes_its_first_line_and_one_marker():
    log = "\n".join(passed(50) + ["===== 50 passed in 1.0s ====="])
    res = ci_log.compress(log)
    out = lines_of(res)
    assert out[0] == passed(1)[0] and out[-1] == "===== 50 passed in 1.0s ====="
    assert out[1] == ci_log.marker(49) and len(out) == 3
    assert res.runs == ((0, 50),) and res.omitted_lines == 49 and res.original_lines == 51 and res.kept_lines == 3


def test_a_short_run_is_left_alone_and_min_run_is_respected():
    log = "\n".join(passed(3) + ["===== 3 passed ====="])
    assert ci_log.compress(log).text == log
    long = "\n".join([f"step {i:03d} " + "x" * 60 for i in range(5)] + ["done"])  # long enough for a marker to pay off
    assert ci_log.compress(long, min_run=5).runs == ((0, 5),)
    assert ci_log.compress(long, min_run=6).text == long  # one line short of the threshold
    assert ci_log.compress(long).runs == ((0, 5),)  # the default is 4
    with pytest.raises(ValueError):
        ci_log.compress(log, min_run=1)


def test_a_marker_that_would_not_save_characters_is_not_used():
    log = "\n".join(["ok 1", "ok 2", "ok 3", "ok 4", "===== 4 passed ====="])
    assert ci_log.compress(log).text == log  # four 4-character lines cost less than the marker


def test_a_unique_line_is_never_removed_and_order_is_kept():
    body = ["setup step alpha", "setup step beta", *passed(10), "teardown gamma", *passed(10, 10), "===== 20 passed ====="]
    res = ci_log.compress("\n".join(body))
    out = lines_of(res)
    assert [ln for ln in out if not ln.startswith("[...")] == ["setup step alpha", "setup step beta", passed(1)[0],
                                                              "teardown gamma", passed(1, 10)[0], "===== 20 passed ====="]
    assert len(res.runs) == 2


def test_a_failure_line_inside_a_run_stays_and_splits_the_run():
    body = passed(10) + ["tests/svc/test_case_0010.py::test_case_10 FAILED"] + passed(10, 11) + ["===== 1 failed, 20 passed ====="]
    out = lines_of(ci_log.compress("\n".join(body)))
    assert "tests/svc/test_case_0010.py::test_case_10 FAILED" in out
    assert out.count(ci_log.marker(9)) == 2 and len(out) == 1 + 1 + 1 + 1 + 1 + 1


def test_repeated_failure_lines_are_all_kept():
    body = ["ERROR: connection refused (attempt)"] * 30 + ["Traceback (most recent call last):"] * 5 + ["done"]
    res = ci_log.compress("\n".join(body))
    assert res.text == "\n".join(body) and res.runs == ()


def test_a_value_after_equals_is_information_and_breaks_the_run():
    hb = [f"debug[{i:05d}] worker heartbeat ok queue=0 lag={0 if i != 20 else 97}ms" for i in range(40)]
    out = lines_of(ci_log.compress("\n".join(hb + ["done"])))
    assert any("lag=97ms" in ln for ln in out)
    assert sum(1 for ln in out if ln.startswith("[...")) == 2  # the run before and the run after the spike


def test_the_last_non_empty_line_is_never_collapsed():
    body = ["progress step ok"] * 12
    out = lines_of(ci_log.compress("\n".join(body)))
    assert out[-1] == "progress step ok" and out[0] == "progress step ok" and len(out) == 3


def test_blank_lines_and_a_trailing_newline_are_kept():
    log = "header\n\n" + "\n".join(passed(10)) + "\n\n===== 10 passed =====\n"
    out = ci_log.compress(log).text
    assert out.startswith("header\n\n") and out.endswith("\n\n===== 10 passed =====\n")


def test_it_is_idempotent_and_never_longer_than_its_input():
    for text in ("", "\n", "one line", "\n".join(passed(30) + ["FAILED x"] + passed(30, 30) + ["end"])):
        once = ci_log.compress(text)
        assert len(once.text) <= len(text)
        assert ci_log.compress(once.text).text == once.text


def test_form_ignores_counters_but_not_words():
    assert ci_log.shape("tests/a/test_case_0007.py::test_case_7 PASSED") == ci_log.shape("tests/a/test_case_0123.py::test_case_123 PASSED")
    assert ci_log.shape("x PASSED") != ci_log.shape("x FAILED")
    assert ci_log.shape("lag=1ms") != ci_log.shape("lag=2ms") and ci_log.shape("took 1.5s") == ci_log.shape("took 22.75s")


@pytest.mark.parametrize("line", [
    "E       assert 11 == 10", ">       assert result == EXPECTED", "tests/test_pages.py:14: AssertionError", "FAILED tests/x.py::t",
    "ValueError: bad", "Process exited with code 137", "===== 3 failed, 10 passed in 1s =====", "src/a.py:10:5: unused import",
    "=== short test summary info ===", "ERROR collecting tests", "Segmentation fault", "connection timed out",
])
def test_signal_lines_are_recognised(line):
    assert ci_log.is_signal(line)


@pytest.mark.parametrize("line", [
    "tests/svc/test_case_0001.py::test_case_1 PASSED", "debug[00001] worker heartbeat ok queue=0 lag=0ms",
    "tests/summary/test_case_0001.py::test_case_1 PASSED", "collecting ...", "",
])
def test_routine_lines_are_not_signals(line):
    assert not ci_log.is_signal(line)


# ---- the independent evidence check --------------------------------------------------------------

def fake_case(log: str, patch: str = "@@ -1 +1 @@\n-def foo():\n+def foo(x):\n") -> Case:
    return Case("X", "f", "d", "t", "b", {}, (("pkg/mod.py", patch),), log, Defect("pkg/mod.py", 1, 4, ("k",)), ())


def random_log(rng: random.Random) -> str:
    parts: list[str] = []
    for _ in range(rng.randint(3, 14)):
        kind = rng.choice(["passed", "heartbeat", "unique", "fail", "error", "blank", "changed", "assert", "repeat_error"])
        n = rng.randint(1, 60)
        if kind == "passed":
            parts += passed(n, rng.randint(0, 900), rng.choice(["svc", "errors", "summary", "core"]))
        elif kind == "heartbeat":
            parts += [f"debug[{i:05d}] worker heartbeat ok queue={rng.choice([0, 0, 3])} lag=0ms" for i in range(n)]
        elif kind == "unique":
            parts += [f"step {rng.randint(0, 10**6)} alpha{rng.randint(0, 99)}"]
        elif kind == "fail":
            parts += [f"tests/svc/test_case_{rng.randint(0, 999):04d}.py::t FAILED"]
        elif kind == "error":
            parts += [f"ValueError: boom {rng.randint(0, 99)}"]
        elif kind == "blank":
            parts += [""]
        elif kind == "changed":
            parts += [f"called foo with x={rng.randint(0, 9)}", "raised from pkg/mod.py in foo"]
        elif kind == "assert":
            parts += ["E       assert 1 == 2", ">       assert a == b"]
        else:
            parts += ["Traceback (most recent call last):"] * rng.randint(1, 6)
    parts.append(rng.choice(["===== 5 passed in 1s =====", "FAILED tests/x.py::t", "Process exited with code 1", "done"]))
    return "\n".join(parts) + rng.choice(["", "\n"])


@pytest.mark.parametrize("seed", range(150))
def test_random_logs_keep_every_line_the_independent_check_requires(seed):
    log = random_log(random.Random(seed))
    case = fake_case(log)
    sent = ci_log.compress(log).text
    report = ci_evidence_report(ci_evidence_lines(case), sent)
    assert report.complete, (seed, report.missing)
    assert len(sent) <= len(log)


def test_the_check_is_not_vacuous_it_fails_a_dropped_a_shortened_and_a_reordered_log():
    log = "\n".join(["setup", "E       assert 1 == 2", "tests/a.py:3: AssertionError", *passed(10), "FAILED tests/a.py::t"])
    spec = ci_evidence_lines(fake_case(log))
    assert ci_evidence_report(spec, log).complete
    assert ci_evidence_report(spec, log.replace("E       assert 1 == 2\n", "")).missing == ("E       assert 1 == 2",)
    assert not ci_evidence_report(spec, log.splitlines()[-1]).complete  # only the result line left
    assert not ci_evidence_report(spec, None).complete and ci_evidence_report((), None).complete
    a, b = "E       assert 1 == 2", "tests/a.py:3: AssertionError"
    assert not ci_evidence_report(spec, log.replace(f"{a}\n{b}", f"{b}\n{a}")).complete  # order matters


def test_lines_naming_a_changed_file_or_function_are_required_even_without_failure_words():
    log = "\n".join(["quiet start", "loaded pkg/mod.py ok", "called foo(1)", "unrelated", "===== 1 passed ====="])
    spec = ci_evidence_lines(fake_case(log))
    assert "loaded pkg/mod.py ok" in spec and "called foo(1)" in spec and "unrelated" not in spec
    assert spec[-1] == "===== 1 passed ====="


def test_a_bare_word_summary_in_a_path_is_not_evidence():
    log = "\n".join(passed(8, pkg="summary") + ["===== 8 passed in 1s ====="])
    assert ci_evidence_lines(fake_case(log)) == ("===== 8 passed in 1s =====",)


def test_the_check_needs_only_the_result_line_of_an_all_passing_log_and_the_whole_failure_block_of_a_failing_one():
    ok = BY_ID["CC-A1"]
    assert ci_evidence_lines(ok) == (ok.test_output.split("\n")[-1],)
    d1 = ci_evidence_lines(BY_ID["CC-D1"])
    assert any("assert 11 == 10" in ln for ln in d1) and d1[-1].startswith("FAILED tests/test_pages.py")
    assert not any("heartbeat" in ln for ln in d1)


# ---- the arms, on the 15 cases -------------------------------------------------------------------

def test_the_ci_arms_differ_from_e_only_in_the_ci_log_setting():
    e = ARMS[E_ARM].describe()
    for arm, mode in ((E_CI_ARM, "evidence_preserving"), (CI_CONTROL_ARM, "omit")):
        d = ARMS[arm].describe()
        assert {k for k in d if d[k] != e[k]} == {"ci_log"} and d["ci_log"] == mode
    assert ARMS[E_ARM].ci_log == "full" and PipelineConfig().ci_log == "full"
    assert CI_LOG_ARMS == ["baseline", E_ARM, E_CI_ARM, CI_CONTROL_ARM] and expand_arms("ci_log") == CI_LOG_ARMS
    assert CI_CONTROL_ARM in CONTROL_ARMS and set(ARM_GROUPS["ci_log"]) <= set(ARMS)


def test_an_unknown_ci_log_mode_is_rejected_and_the_stage_level_keeps_the_setting():
    with pytest.raises(ValueError):
        PipelineConfig(ci_log="tail")
    assert PipelineConfig(stage="COMPRESSED", ci_log="evidence_preserving").effective().ci_log == "evidence_preserving"
    assert PipelineConfig(stage="COMPRESSED").effective().ci_log == "full"  # the stage levels did not start compressing CI logs


@pytest.mark.parametrize("case", CASES, ids=[c.case_id for c in CASES])
def test_e_plus_ci_keeps_every_kind_of_evidence_on_every_case(case):
    p = prepare(case, E_CI_ARM, ARMS[E_CI_ARM])
    assert not p.evidence_missing and not p.strict_missing and not p.ci_missing, (p.evidence_missing, p.strict_missing, p.ci_missing)
    e = prepare(case, E_ARM, ARMS[E_ARM])
    assert not e.ci_missing and e.ci_chars_sent == e.ci_chars_original  # E sends the CI log unchanged
    assert p.ci_chars_sent <= e.ci_chars_sent and p.est_tokens <= e.est_tokens
    assert p.ci_chars_original == e.ci_chars_original


def test_everything_except_the_ci_section_is_identical_between_e_and_e_plus_ci():
    for c in CASES:
        (se, ue), (sc, uc) = render(build_bundle(c, ARMS[E_ARM])), render(build_bundle(c, ARMS[E_CI_ARM]))
        assert se == sc
        cut = "## CI test output"
        assert ue.split(cut)[0] == uc.split(cut)[0]


def test_the_naive_tail_is_caught_by_the_check_on_the_trace_at_head_cases_and_only_those():
    lost = sorted(c.case_id for c in CASES if prepare(c, "test_output_tail", ARMS["test_output_tail"]).ci_missing)
    assert lost == ["CC-D1", "CC-D2", "CC-D3"]


def test_the_control_sends_no_ci_section_and_no_other_change():
    c = BY_ID["CC-A1"]
    _s, user = render(build_bundle(c, ARMS[CI_CONTROL_ARM]))
    assert "## CI test output" not in user and "test_case_0000" not in user
    _s, user_e = render(build_bundle(c, ARMS[E_ARM]))
    assert user.rstrip("\n") == user_e.split("## CI test output")[0].rstrip("\n")
    p = prepare(c, CI_CONTROL_ARM, ARMS[CI_CONTROL_ARM])
    assert p.ci_chars_sent == 0 and p.ci_missing  # it is a control: the CI evidence is (deliberately) gone


def test_the_failure_block_of_a_failing_log_survives_in_full():
    c = BY_ID["CC-D2"]
    sent = build_bundle(c, ARMS[E_CI_ARM]).test_output
    head = c.test_output.split("debug[00000]")[0]
    assert sent.startswith(head) and sent.rstrip().endswith(c.test_output.rstrip().split("\n")[-1])
    assert "[... 419 more routine lines" in sent


# ---- records -------------------------------------------------------------------------------------

class Provider:
    """Answers every case correctly; input tokens = chars / 4 * 0.9, so the CI section's size shows up."""

    def complete(self, *, system, user, model, max_output_tokens):
        n = int((len(system) + len(user)) / 4 * 0.9)
        for c in CASES:
            if c.pr_title in user and c.defect.file in user:
                text = json.dumps({"findings": [{"file": c.defect.file, "line": c.defect.line, "severity": "high",
                                                 "description": " ".join(c.defect.keywords)}]})
                break
        else:
            text = json.dumps({"findings": []})
        return LLMResult(True, text, Usage(n, 20, n + 20, 0, 0, "provider"), 0.2, 1, 200, None, "m", "stop")


def test_records_carry_the_ci_fields(tmp_path):
    d = run_experiment(cases=CASES, arm_names=CI_LOG_ARMS, client=Provider(), model="m", repeats=1, out_dir=tmp_path / "r")
    recs = load_records(d)
    assert len(recs) == len(CASES) * 4
    for r in recs:
        assert {"ci_evidence_required", "ci_evidence_retained", "ci_evidence_missing", "ci_log_chars_original",
                "ci_log_chars_sent", "ci_log_lines_original", "ci_log_lines_sent", "ci_log_tokens_estimated_original",
                "ci_log_tokens_estimated_sent"} <= set(r)
        if r["arm"] == E_CI_ARM:
            assert r["ci_evidence_retained"] == r["ci_evidence_required"]
            assert r["ci_log_chars_sent"] < r["ci_log_chars_original"] and r["ci_log_lines_sent"] < r["ci_log_lines_original"]
        if r["arm"] == E_ARM:
            assert r["ci_log_chars_sent"] == r["ci_log_chars_original"]
        assert r["config"]["ci_log"] in ("full", "evidence_preserving", "omit")
