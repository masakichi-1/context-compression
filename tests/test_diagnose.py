"""The connectivity diagnosis and key normalisation. Offline: requests are faked."""

from __future__ import annotations

import json

import pytest

from context_compression.diagnose import diagnose, key_shape
from context_compression.llm import OpenAIChatClient, normalize_key

KEY = "sk-proj-TESTKEY0123456789abcdefghijklmnop"


def test_a_pasted_key_is_trimmed_of_whitespace_and_quotes():
    assert normalize_key(f'  "{KEY}"\r\n') == KEY
    assert normalize_key(f"'{KEY}'") == KEY


def test_a_failed_paste_is_caught_before_any_request_is_made():
    """A hidden prompt that received only a Ctrl+V control character once produced 195 empty HTTP 400s."""
    for pasted in ("*", "\x16", "sk-", " \x16 "):
        with pytest.raises(ValueError, match="too short"):
            OpenAIChatClient(pasted)


@pytest.mark.parametrize("bad", ["", "   ", KEY[:20] + " " + KEY[20:], KEY[:20] + "é" + KEY[21:], KEY[:20] + "\t" + KEY[20:]])
def test_a_key_with_inner_spaces_or_non_ascii_is_refused_without_echoing_it(bad):
    with pytest.raises(ValueError) as e:
        normalize_key(bad)
    assert bad.strip() not in str(e.value) or not bad.strip()


def test_the_client_uses_the_normalised_key_in_its_header():
    seen = {}

    def transport(url, headers, body, timeout):
        seen.update(headers)
        return 200, json.dumps({"choices": [{"message": {"content": "{}"}}]}).encode()

    OpenAIChatClient(f" {KEY}\n", transport=transport).complete(system="s", user="u", model="m", max_output_tokens=9)
    assert seen["Authorization"] == f"Bearer {KEY}"


def test_key_shape_reports_facts_and_never_the_key():
    lines = "\n".join(key_shape(f" {KEY} "))
    assert KEY not in lines and "length: " in lines and "leading/trailing whitespace: True" in lines
    assert "prefix kind: sk-proj-" in lines


def test_diagnose_prints_statuses_and_scrubs_the_key_from_provider_text():
    calls = []

    def fake(method, url, headers, body):
        calls.append((method, url))
        if method == "GET":
            return 401, f'{{"error": {{"message": "Incorrect API key provided: {KEY}"}}}}', "content-type=application/json"
        return 200, json.dumps({"model": "m", "usage": {"prompt_tokens": 9, "completion_tokens": 3}}), "x-request-id=req_1"

    text = "\n".join(diagnose("gpt-x", key=KEY, request=fake))
    assert KEY not in text and "[REDACTED_KEY]" in text
    assert "HTTP 401" in text and "HTTP 200" in text and "'prompt_tokens': 9" in text
    assert [m for m, _ in calls] == ["GET", "POST"] and calls[0][1].endswith("/v1/models/gpt-x")


def test_the_key_is_read_from_a_file_notepad_style_and_never_from_the_command_line(tmp_path, monkeypatch):
    from context_compression.cli import load_key

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    f = tmp_path / "k.txt"
    f.write_bytes(b"\xef\xbb\xbf" + f"\n  {KEY}  \r\nignored second line\r\n".encode())  # UTF-8 with BOM, CRLF
    assert load_key(str(f)) == KEY
    f.write_bytes(f"{KEY}\r\n".encode("utf-16"))  # Notepad's "Unicode" save
    assert load_key(str(f)) == KEY
    f.write_text("\n \n")
    assert load_key(str(f)) is None
    monkeypatch.setenv("OPENAI_API_KEY", KEY)
    assert load_key(None) == KEY
    with pytest.raises(OSError):
        load_key(str(tmp_path / "missing.txt"))


def test_diagnose_says_so_when_the_key_is_missing(monkeypatch):
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert "not set" in "\n".join(diagnose("m"))
