"""Token accounting, the OpenAI client (offline, fake transport), scoring and
the request-vs-evidence check."""

from __future__ import annotations

import json

import pytest

from context_compression.dataset import build_cases
from context_compression.llm import LLMResult, OpenAIChatClient, ScriptedClient
from context_compression.model import Case
from context_compression.pipeline import PipelineConfig, build_bundle
from context_compression.prompt import render
from context_compression.quality import evidence_report, score
from context_compression.tokens import Usage, estimate_tokens

CASES = build_cases()
KEY = "sk-proj-TESTKEY0123456789abcdefghijklmnop"


def test_estimate_is_ceil_chars_over_four():
    assert estimate_tokens("") == 0
    assert estimate_tokens("a") == 1
    assert estimate_tokens("abcd") == 1
    assert estimate_tokens("abcde") == 2


def test_usage_is_parsed_from_the_providers_own_object_and_never_guessed():
    u = Usage.from_openai({
        "prompt_tokens": 1000, "completion_tokens": 50, "total_tokens": 1050,
        "prompt_tokens_details": {"cached_tokens": 512}, "completion_tokens_details": {"reasoning_tokens": 30},
    })
    assert (u.input_tokens, u.output_tokens, u.total_tokens, u.cached_input_tokens, u.reasoning_tokens) == (1000, 50, 1050, 512, 30)
    assert u.source == "provider"
    assert Usage.from_openai(None) is None
    assert Usage.from_openai({}) is None
    assert Usage.from_openai({"prompt_tokens": True, "completion_tokens": 1}) is None  # bool is not a count
    assert Usage.from_openai({"prompt_tokens": 5}) is None  # no completion count: not usable


def _ok_body(usage=None, content='{"findings": []}'):
    body = {"model": "m-1", "choices": [{"message": {"content": content}, "finish_reason": "stop"}]}
    if usage is not None:
        body["usage"] = usage
    return json.dumps(body).encode()


def test_client_returns_provider_usage_and_sends_the_expected_request():
    seen = {}

    def transport(url, headers, body, timeout):
        seen.update(url=url, headers=headers, body=json.loads(body))
        return 200, _ok_body({"prompt_tokens": 12, "completion_tokens": 3, "total_tokens": 15})

    r = OpenAIChatClient(KEY, transport=transport).complete(system="S", user="U", model="m", max_output_tokens=99)
    assert r.ok and r.usage.input_tokens == 12 and r.usage.source == "provider"
    assert r.model_returned == "m-1" and r.finish_reason == "stop"
    b = seen["body"]
    assert b["max_completion_tokens"] == 99 and "temperature" not in b and b["model"] == "m"
    assert [m["role"] for m in b["messages"]] == ["system", "user"]


def test_a_response_without_usage_has_no_usage_not_an_estimate():
    client = OpenAIChatClient(KEY, transport=lambda *a: (200, _ok_body(None)))
    r = client.complete(system="S", user="U", model="m", max_output_tokens=9)
    assert r.ok and r.usage is None


def test_retries_a_429_then_succeeds_and_reports_attempts():
    calls = []

    def transport(url, headers, body, timeout):
        calls.append(1)
        return (429, b"slow down") if len(calls) == 1 else (200, _ok_body({"prompt_tokens": 1, "completion_tokens": 1}))

    r = OpenAIChatClient(KEY, transport=transport, sleep=lambda s: None).complete(system="S", user="U", model="m", max_output_tokens=9)
    assert r.ok and r.attempts == 2


def test_the_key_never_appears_in_repr_or_errors():
    def transport(url, headers, body, timeout):
        return 401, f"Incorrect API key provided: {KEY}. Also sk-other-abcdef123456 here".encode()

    client = OpenAIChatClient(KEY, transport=transport)
    r = client.complete(system="S", user="U", model="m", max_output_tokens=9)
    assert not r.ok and r.http_status == 401
    assert KEY not in (r.error or "") and "sk-other" not in (r.error or "")
    assert KEY not in repr(client) and KEY not in str(vars(r))

    def boom(url, headers, body, timeout):
        raise OSError(f"cannot reach host with {KEY}")

    r2 = OpenAIChatClient(KEY, transport=boom, max_attempts=1).complete(system="S", user="U", model="m", max_output_tokens=9)
    assert not r2.ok and KEY not in (r2.error or "")


def test_an_empty_key_is_refused():
    with pytest.raises(ValueError):
        OpenAIChatClient("")


def test_scripted_usage_is_marked_synthetic():
    r = ScriptedClient(lambda s, u: "{}").complete(system="S", user="U", model="m", max_output_tokens=9)
    assert isinstance(r, LLMResult) and r.usage.source == "synthetic"


def _case(family: str) -> Case:
    return next(c for c in CASES if c.family == family)


def test_scoring_requires_the_right_file_line_and_concept():
    c = _case("contract_none")
    d = c.defect

    def resp(file=d.file, line=d.line, desc="returns None for an unknown sku"):
        return json.dumps({"findings": [{"file": file, "line": line, "severity": "high", "description": desc}]})

    assert score(c, resp()).detected
    assert score(c, resp(line=d.line + d.tolerance)).detected
    far = score(c, resp(line=d.line + d.tolerance + 1))
    assert not far.located and far.extra_findings == 1
    wrong_file = score(c, resp(file="other/file.py"))
    assert not wrong_file.located
    no_concept = score(c, resp(desc="style nit about naming"))
    assert no_concept.located and not no_concept.detected
    assert score(c, "```json\n" + resp() + "\n```").detected  # a fenced answer is still parsed
    assert score(c, "b/" + resp().replace(d.file, "b/" + d.file)).format_ok is False  # garbage prefix is not JSON
    assert score(c, "not json") == score(c, None) == score(c, "")
    assert not score(c, json.dumps({"findings": "x"})).format_ok


def test_every_case_baseline_request_contains_all_required_evidence():
    for c in CASES:
        system, user = render(build_bundle(c, PipelineConfig()))
        rep = evidence_report(c, system, user)
        assert rep.complete, (c.case_id, rep.missing)


def test_the_evidence_check_notices_a_removed_string():
    c = _case("deep_contract")
    system, user = render(build_bundle(c, PipelineConfig(related_window=40)))
    assert not evidence_report(c, system, user).complete  # the contract sits past the window
