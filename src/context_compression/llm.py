"""LLM clients that report what the provider actually measured.

`OpenAIChatClient` posts to the chat-completions endpoint with the standard
library only and returns the response's own `usage` object. It never
estimates: if the response carries no usable usage, `LLMResult.usage` is
None and the report says so.

The API key is held privately, is never part of `repr`, an error message, a
log line or a stored record (error text is scrubbed of the key and of any
`sk-...` token the provider echoes back).
"""

from __future__ import annotations

import json
import re
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from context_compression.tokens import Usage, estimate_tokens

OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions"
OPENAI_COUNT_URL = "https://api.openai.com/v1/responses/input_tokens"
_RETRYABLE = {429, 500, 502, 503, 504}
_KEY_LIKE = re.compile(r"sk-[A-Za-z0-9_\-]{6,}")

Transport = Callable[[str, dict[str, str], bytes, float], tuple[int, bytes]]


@dataclass(frozen=True)
class LLMResult:
    ok: bool
    text: str | None
    usage: Usage | None
    latency_s: float
    attempts: int
    http_status: int | None
    error: str | None
    model_returned: str | None = None
    finish_reason: str | None = None


class LLMClient(Protocol):
    def complete(self, *, system: str, user: str, model: str, max_output_tokens: int) -> LLMResult: ...


_SHOWN_HEADERS = ("content-type", "server", "x-request-id", "cf-ray", "openai-organization", "retry-after")


def describe_headers(headers: object) -> str:
    """The few response headers that help locate a failure. Never request headers, so never the key."""
    try:
        return ", ".join(f"{h}={headers.get(h)}" for h in _SHOWN_HEADERS if headers.get(h))  # type: ignore[attr-defined]
    except Exception:  # noqa: BLE001
        return "(headers unavailable)"


def _default_transport(url: str, headers: dict[str, str], body: bytes, timeout: float) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https URL
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        raw = exc.read()
        if not raw:  # an empty error body says nothing; the response headers may
            raw = f"(empty body) response headers: {describe_headers(exc.headers)}".encode()
        return exc.code, raw


def normalize_key(api_key: str) -> str:
    """Trim whitespace and surrounding quotes a paste often adds, then insist on printable ASCII with no
    spaces. The error never contains the key."""
    key = api_key.strip().strip("\"'").strip()
    if len(key) < 20:
        raise ValueError(f"the API key is too short ({len(key)} characters); the paste probably did not work")
    if not re.fullmatch(r"[\x21-\x7e]+", key):
        raise ValueError(
            f"the API key contains spaces / non-ASCII / control characters; paste it again (length seen: {len(key)})"
        )
    return key


class OpenAIChatClient:
    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = OPENAI_CHAT_URL,
        timeout_s: float = 180.0,
        max_attempts: int = 2,
        transport: Transport = _default_transport,
        sleep: Callable[[float], None] = time.sleep,
        reasoning_effort: str | None = None,
    ) -> None:
        if not api_key:
            raise ValueError("an API key is required")
        self.__key = normalize_key(api_key)
        self._url = base_url
        self._timeout = timeout_s
        self._max_attempts = max(1, max_attempts)
        self._transport = transport
        self._sleep = sleep
        self._reasoning_effort = reasoning_effort

    def __repr__(self) -> str:
        return f"OpenAIChatClient(url={self._url!r}, key=[REDACTED])"

    def _scrub(self, text: str) -> str:
        return _KEY_LIKE.sub("[REDACTED_KEY]", text.replace(self.__key, "[REDACTED_KEY]"))

    def complete(self, *, system: str, user: str, model: str, max_output_tokens: int) -> LLMResult:
        body: dict[str, object] = {
            "model": model,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "max_completion_tokens": max_output_tokens,
            "response_format": {"type": "json_object"},
        }
        if self._reasoning_effort is not None:
            body["reasoning_effort"] = self._reasoning_effort
        payload = json.dumps(body).encode("utf-8")
        headers = {"Authorization": f"Bearer {self.__key}", "Content-Type": "application/json"}

        last_error: str | None = None
        last_status: int | None = None
        latency = 0.0
        for attempt in range(1, self._max_attempts + 1):
            started = time.monotonic()
            try:
                status, raw = self._transport(self._url, headers, payload, self._timeout)
            except Exception as exc:  # noqa: BLE001 - transport failures are data, not crashes
                latency = time.monotonic() - started
                last_status, last_error = None, self._scrub(f"transport error: {type(exc).__name__}: {exc}")
                if attempt < self._max_attempts:
                    self._sleep(2.0 * attempt)
                continue
            latency = time.monotonic() - started
            last_status = status
            if status in _RETRYABLE and attempt < self._max_attempts:
                last_error = f"HTTP {status}"
                self._sleep(2.0 * attempt)
                continue
            if status != 200:
                snippet = self._scrub(raw[:500].decode("utf-8", errors="replace"))
                return LLMResult(False, None, None, latency, attempt, status, f"HTTP {status}: {snippet}")
            try:
                data = json.loads(raw)
                choice = data["choices"][0]
                text = choice["message"]["content"]
            except (ValueError, KeyError, IndexError, TypeError):
                return LLMResult(False, None, None, latency, attempt, status, "malformed response body")
            return LLMResult(
                ok=True,
                text=text if isinstance(text, str) else "",
                usage=Usage.from_openai(data.get("usage")),
                latency_s=latency,
                attempts=attempt,
                http_status=status,
                error=None,
                model_returned=data.get("model") if isinstance(data.get("model"), str) else None,
                finish_reason=choice.get("finish_reason") if isinstance(choice.get("finish_reason"), str) else None,
            )
        return LLMResult(False, None, None, latency, self._max_attempts, last_status, last_error or "failed")

    def count_input_tokens(self, text: str, *, model: str, url: str = OPENAI_COUNT_URL) -> int:
        """The provider's own token count of `text` as model input (no generation, no completion tokens).
        Raises RuntimeError (key scrubbed) when the provider does not return a count -- it never estimates.
        On the CI logs of this project it agrees with the difference of two chat requests' `usage` to within
        the few tokens of a section heading."""
        payload = json.dumps({"model": model, "input": text}).encode("utf-8")
        headers = {"Authorization": f"Bearer {self.__key}", "Content-Type": "application/json"}
        last = "failed"
        for attempt in range(1, self._max_attempts + 1):
            try:
                status, raw = self._transport(url, headers, payload, self._timeout)
            except Exception as exc:  # noqa: BLE001
                last = self._scrub(f"transport error: {type(exc).__name__}: {exc}")
            else:
                if status == 200:
                    try:
                        n = json.loads(raw)["input_tokens"]
                    except (ValueError, KeyError, TypeError):
                        raise RuntimeError("malformed token-count response") from None
                    if isinstance(n, int) and n >= 0:
                        return n
                    raise RuntimeError("token-count response carried no usable count")
                last = f"HTTP {status}: {self._scrub(raw[:300].decode('utf-8', errors='replace'))}"
                if status not in _RETRYABLE:
                    break
            if attempt < self._max_attempts:
                self._sleep(2.0 * attempt)
        raise RuntimeError(last)


class ScriptedClient:
    """Offline stand-in for tests and dry runs. Its usage is marked
    `synthetic` and is never accepted as evidence by the report."""

    def __init__(self, responder: Callable[[str, str], str]) -> None:
        self._responder = responder
        self.calls = 0

    def complete(self, *, system: str, user: str, model: str, max_output_tokens: int) -> LLMResult:
        self.calls += 1
        text = self._responder(system, user)
        usage = Usage(
            input_tokens=estimate_tokens(system) + estimate_tokens(user),
            output_tokens=estimate_tokens(text),
            total_tokens=estimate_tokens(system) + estimate_tokens(user) + estimate_tokens(text),
            source="synthetic",
        )
        return LLMResult(True, text, usage, 0.0, 1, 200, None, model_returned="scripted", finish_reason="stop")
