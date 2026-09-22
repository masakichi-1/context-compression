"""Token accounting that never mixes an estimate with a measurement.

Two kinds of numbers exist and they are different types on purpose:

- `Estimate`: ceil(characters / 4). Cheap, offline, provider-agnostic. Only
  ever a helper (used to drive the token *budget* and as a sanity column).
- `Usage`: what the provider's response reported (`usage` object). The only
  thing that may be quoted as an actual token count.

A `Usage` whose `source` is not "provider" (for example the scripted test
client's) is flagged `synthetic` and is refused by the report as evidence.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal


def estimate_tokens(text: str) -> int:
    """ceil(len / 4). An ESTIMATE -- see the module docstring."""
    if not text:
        return 0
    return -(-len(text) // 4)


@dataclass(frozen=True)
class Usage:
    """Provider-reported token usage for one request."""

    input_tokens: int
    output_tokens: int
    total_tokens: int
    cached_input_tokens: int | None = None
    reasoning_tokens: int | None = None
    source: Literal["provider", "synthetic"] = "provider"
    cache_write_tokens: int | None = None  # billed at the cache-write price; None when the provider did not say (older runs)

    def to_dict(self) -> dict[str, Any]:
        return {
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "total_tokens": self.total_tokens,
            "cached_input_tokens": self.cached_input_tokens,
            "cache_write_tokens": self.cache_write_tokens,
            "reasoning_tokens": self.reasoning_tokens,
            "source": self.source,
        }

    @staticmethod
    def from_openai(raw: Any) -> Usage | None:
        """Parse an OpenAI chat-completions `usage` object. None when the
        response carried no usable usage -- never a guess."""
        if not isinstance(raw, dict):
            return None
        inp, out = raw.get("prompt_tokens"), raw.get("completion_tokens")
        if not isinstance(inp, int) or isinstance(inp, bool) or not isinstance(out, int) or isinstance(out, bool):
            return None
        total = raw.get("total_tokens")
        if not isinstance(total, int) or isinstance(total, bool):
            total = inp + out
        details = raw.get("prompt_tokens_details")
        cached = details.get("cached_tokens") if isinstance(details, dict) else None
        written = details.get("cache_write_tokens") if isinstance(details, dict) else None
        cdetails = raw.get("completion_tokens_details")
        reasoning = cdetails.get("reasoning_tokens") if isinstance(cdetails, dict) else None
        return Usage(
            input_tokens=inp,
            output_tokens=out,
            total_tokens=total,
            cached_input_tokens=cached if isinstance(cached, int) else None,
            reasoning_tokens=reasoning if isinstance(reasoning, int) else None,
            source="provider",
            cache_write_tokens=written if isinstance(written, int) and not isinstance(written, bool) else None,
        )
