"""One-shot connectivity diagnosis for the real-model run.

`python -m context_compression diagnose` reads OPENAI_API_KEY from the
environment and prints, without ever printing the key:

  1. the key's SHAPE (length, prefix kind, any whitespace/quote/non-ASCII characters)
  2. GET /v1/models/<model>   -- no tokens spent; tells whether the key and the model name are accepted
  3. a minimal chat request   -- a few tokens; shows the provider's own usage object

Each step prints the HTTP status, the response body (scrubbed of anything key-like) and the response
headers that help locate a failure (content-type, server, x-request-id).
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from collections.abc import Callable

from context_compression.llm import _KEY_LIKE, describe_headers

MODELS_URL = "https://api.openai.com/v1/models/"
CHAT_URL = "https://api.openai.com/v1/chat/completions"

Request = Callable[[str, str, dict[str, str], bytes | None], tuple[int, str, str]]


def _urllib_request(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, str, str]:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 - fixed https URLs
            return resp.status, resp.read().decode("utf-8", errors="replace"), describe_headers(resp.headers)
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", errors="replace"), describe_headers(exc.headers)
    except Exception as exc:  # noqa: BLE001 - a network failure is a finding, not a crash
        return 0, f"{type(exc).__name__}: {exc}", ""


def key_shape(key: str) -> list[str]:
    """Facts about the key that never reveal it."""
    lines = [f"length: {len(key)}"]
    trimmed = key.strip().strip(chr(34) + chr(39)).strip()
    prefix = ("sk-proj-" if trimmed.startswith("sk-proj-")
              else ("sk-" if trimmed.startswith("sk-") else "other (does not start with sk-)"))
    lines.append(f"prefix kind: {prefix}")
    lines.append(f"leading/trailing whitespace: {key != key.strip()}")
    lines.append(f"contains a space or newline inside: {bool(re.search(r'\s', key.strip()))}")
    lines.append(f"contains quote characters: {any(c in key for c in chr(34) + chr(39))}")
    lines.append(f"contains non-ASCII or control characters: {bool(re.search(r'[^\x21-\x7e]', key.strip()))}")
    return lines


def diagnose(model: str, *, key: str | None = None, request: Request = _urllib_request) -> list[str]:
    key = os.environ.get("OPENAI_API_KEY", "") if key is None else key
    scrub = lambda s: _KEY_LIKE.sub("[REDACTED_KEY]", s.replace(key, "[REDACTED_KEY]") if key else s)  # noqa: E731
    out = ["== key shape (the key itself is never printed)"]
    if not key:
        return out + ["OPENAI_API_KEY is empty or not set in this window."]
    out += ["  " + line for line in key_shape(key)]
    clean = key.strip().strip("\"'").strip()
    auth = {"Authorization": f"Bearer {clean}"}

    out.append(f"== step 1: GET /v1/models/{model}  (spends no tokens)")
    status, body, hdrs = request("GET", MODELS_URL + model, auth, None)
    out += [f"  HTTP {status}", f"  headers: {hdrs or '-'}", f"  body: {scrub(body)[:600] or '(empty)'}"]

    out.append("== step 2: minimal chat request  (a few tokens)")
    payload = json.dumps({
        "model": model, "messages": [{"role": "user", "content": 'Reply with the JSON {"ok": true}.'}],
        "max_completion_tokens": 64, "response_format": {"type": "json_object"},
    }).encode()
    status, body, hdrs = request("POST", CHAT_URL, {**auth, "Content-Type": "application/json"}, payload)
    out += [f"  HTTP {status}", f"  headers: {hdrs or '-'}"]
    try:
        data = json.loads(body)
        out.append(f"  usage: {data.get('usage')}")
        if "error" in data:
            out.append(f"  error: {scrub(json.dumps(data['error']))[:600]}")
        else:
            out.append(f"  model returned: {data.get('model')}")
    except ValueError:
        out.append(f"  body: {scrub(body)[:600] or '(empty)'}")
    return out
