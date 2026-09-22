"""Cost from provider-reported token usage and a price list that the USER supplies.

No price is built in and none is guessed: `Prices` is created only from numbers passed in (command-line
flags or a JSON file) together with a `source` note saying where they come from. Without prices this module
reports token counts by category and says that cost was not computed.

Input tokens fall into three billing categories that are never merged:

  plain input   billed at the input price
  cache read    `cached_input_tokens` (recorded), billed at the cached-input price
  cache write   billed at the cache-write price. gpt-5.6-luna writes a prompt of about 1,024+ tokens to its cache the
                first time it sees it, so a fresh request of that size is billed almost entirely as cache write
                (measured on this account: 5,417 prompt tokens -> 5,414 cache_write; the identical request again ->
                5,414 cached, 0 write; prompts of 377, 677 and 917 tokens -> no cache write, 1,157 -> 1,154).
                `cache_write_tokens` is recorded from the provider when present; for older records it is INFERRED as
                the non-cached input of a request of at least CACHE_MIN_TOKENS, and the report says how many records
                were inferred.
and output tokens (reasoning tokens included), billed at the output price.

Two bases are computed for every condition:

  cold       every request as a FRESH one: no cache read, the prompt written to the cache if it is long enough.
             It depends only on the request, so it is the basis for comparing conditions.
  as billed  the recorded usage: cache reads at the cached-input price. Repeated identical requests hit the cache, so this
             depends on what was sent earlier and is NOT a clean comparison between conditions.

If no cache-write price is supplied, cache-write tokens are priced as plain input and the report says so.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

M = 1_000_000
CACHE_MIN_TOKENS = 1024  # observed between 917 (no write) and 1157 (write) on this account; 1024 is the assumed boundary


@dataclass(frozen=True)
class Prices:
    input: float  # USD per 1M plain input tokens
    cached_input: float  # USD per 1M cache-read tokens
    output: float  # USD per 1M output tokens
    source: str  # where these numbers come from; required, so a price is never anonymous
    cache_write: float | None = None  # USD per 1M cache-write tokens; None = not supplied (priced as plain input)

    def __post_init__(self) -> None:
        for name in ("input", "cached_input", "output"):
            v = getattr(self, name)
            if not isinstance(v, (int, float)) or v < 0:
                raise ValueError(f"price {name} must be a non-negative number, got {v!r}")
        if self.cache_write is not None and (not isinstance(self.cache_write, (int, float)) or self.cache_write < 0):
            raise ValueError(f"price cache_write must be a non-negative number, got {self.cache_write!r}")
        if not self.source.strip():
            raise ValueError("a price list needs a source note (who stated it, and when)")

    @property
    def write_price(self) -> float:
        return self.input if self.cache_write is None else self.cache_write

    @staticmethod
    def from_json(path: Path) -> Prices:
        d = json.loads(path.read_text(encoding="utf-8-sig"))
        cw = d.get("cache_write")
        return Prices(float(d["input"]), float(d["cached_input"]), float(d["output"]), str(d.get("source", "")),
                      None if cw is None else float(cw))


def _usable(r: dict[str, Any]) -> bool:
    return (r.get("status") == "ok" and r.get("usage_source") == "provider" and r.get("input_tokens_actual") is not None
            and r.get("output_tokens_actual") is not None)


def token_breakdown(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Token totals by category for the usable provider records, for the as-billed and the cold basis."""
    t = {"n": 0, "n_write_inferred": 0, "input_tokens": 0, "cached_input_tokens": 0, "cache_write_tokens": 0, "plain_input_tokens": 0,
         "cold_cache_write_tokens": 0, "cold_plain_input_tokens": 0, "output_tokens": 0}
    for r in records:
        if not _usable(r):
            continue
        inp = r["input_tokens_actual"]
        read = min(r.get("cached_input_tokens") or 0, inp)
        recorded = r.get("cache_write_tokens")
        if recorded is None:
            write, inferred = ((inp - read) if inp >= CACHE_MIN_TOKENS else 0), True
        else:
            write, inferred = min(recorded, inp - read), False
        cold_write = inp if inp >= CACHE_MIN_TOKENS else 0
        t["n"] += 1
        t["n_write_inferred"] += inferred
        t["input_tokens"] += inp
        t["cached_input_tokens"] += read
        t["cache_write_tokens"] += write
        t["plain_input_tokens"] += inp - read - write
        t["cold_cache_write_tokens"] += cold_write
        t["cold_plain_input_tokens"] += inp - cold_write
        t["output_tokens"] += r["output_tokens_actual"]
    t["cached_share"] = round(t["cached_input_tokens"] / t["input_tokens"], 4) if t["input_tokens"] else None
    return t


def cost_of(tokens: dict[str, Any], prices: Prices, *, cold: bool) -> dict[str, float]:
    """Cost of a token breakdown on the cold or the as-billed basis."""
    plain = tokens["cold_plain_input_tokens"] if cold else tokens["plain_input_tokens"]
    read = 0 if cold else tokens["cached_input_tokens"]
    write = tokens["cold_cache_write_tokens"] if cold else tokens["cache_write_tokens"]
    parts = {"input_cost": plain * prices.input / M, "cached_input_cost": read * prices.cached_input / M,
             "cache_write_cost": write * prices.write_price / M, "output_cost": tokens["output_tokens"] * prices.output / M}
    parts["total_cost"] = sum(parts.values())
    return parts


def render(title: str, summary: dict[str, Any], labels: dict[str, str] | None = None) -> str:
    """Markdown for one data set: token categories per condition and, if prices were supplied, the cost on both bases."""
    labels = labels or {}
    out = [f"### {title}", ""]
    out += ["| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |", "|---|---:|---:|---:|---:|---:|---:|"]
    for arm, e in summary["arms"].items():
        t = e["tokens"]
        out.append(f"| {labels.get(arm, arm)} | {t['n']} | {t['plain_input_tokens']} | {t['cached_input_tokens']} | {t['cache_write_tokens']} | "
                   f"{t['output_tokens']} | {t['n_write_inferred']} requests |")
    p = summary["prices"]
    if p is None:
        return "\n".join(out + ["", "Cost was NOT computed: no price list was supplied, and none is assumed.", ""])
    cw = ("not supplied: cache-write tokens priced as plain input" if p["cache_write"] is None else str(p["cache_write"]))
    out += ["", f"Prices (USD per 1M tokens): input {p['input']}, cache read {p['cached_input']}, cache write {cw}, output {p['output']}. "
                f"Source: {p['source']}", ""]
    for basis, name in (("cold", "COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)"),
                        ("as_billed", "AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)")):
        out += [f"**{name}**, per request:", "",
                "| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |", "|---|---:|---:|---:|---:|---:|---:|"]
        for arm, e in summary["arms"].items():
            c = e.get(basis)
            if not c:
                continue
            red = c.get("reduction_pct")
            out.append(f"| {labels.get(arm, arm)} | ${c['input_cost']:.6f} | ${c['cached_input_cost']:.6f} | ${c['cache_write_cost']:.6f} | "
                       f"${c['output_cost']:.6f} | ${c['total_cost']:.6f} | {'-' if red is None else str(red) + '%'} |")
        out.append("")
    return "\n".join(out)


def summarise(records: list[dict[str, Any]], arms: list[str], prices: Prices | None, *, baseline: str = "baseline") -> dict[str, Any]:
    """Per arm: token breakdown and, when prices are given, cost per request on both bases and the reduction against the baseline."""
    out: dict[str, Any] = {"prices": None if prices is None else {"input": prices.input, "cached_input": prices.cached_input,
                                                                    "cache_write": prices.cache_write, "output": prices.output,
                                                                    "source": prices.source},
                           "arms": {}}
    for arm in arms:
        t = token_breakdown([r for r in records if r["arm"] == arm])
        entry: dict[str, Any] = {"tokens": t}
        if prices is not None and t["n"]:
            for basis, cold in (("as_billed", False), ("cold", True)):
                c = cost_of(t, prices, cold=cold)
                entry[basis] = {**{k: v / t["n"] for k, v in c.items()}, "n": t["n"]}
        out["arms"][arm] = entry
    if prices is not None and baseline in out["arms"]:
        for arm, entry in out["arms"].items():
            for basis in ("as_billed", "cold"):
                b = out["arms"][baseline].get(basis)
                if b and basis in entry and b["total_cost"] > 0:
                    entry[basis]["reduction_pct"] = round(100.0 * (1 - entry[basis]["total_cost"] / b["total_cost"]), 2)
    return out
