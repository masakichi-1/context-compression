"""Cost from provider usage and a user-supplied price list."""

from __future__ import annotations

import pytest

from context_compression import cost
from context_compression.cost import Prices
from context_compression.tokens import Usage


def rec(arm, inp, cached, out, *, write=None, status="ok", source="provider"):
    r = {"arm": arm, "status": status, "usage_source": source, "input_tokens_actual": inp, "cached_input_tokens": cached,
         "output_tokens_actual": out}
    if write is not None:
        r["cache_write_tokens"] = write
    return r


PRICES = Prices(input=1.0, cached_input=0.1, output=4.0, source="test list, stated in the test", cache_write=1.25)


def test_a_price_list_needs_a_source_and_non_negative_numbers():
    with pytest.raises(ValueError):
        Prices(1.0, 0.1, 4.0, "  ")
    with pytest.raises(ValueError):
        Prices(-1.0, 0.1, 4.0, "x")
    with pytest.raises(ValueError):
        Prices(1.0, 0.1, 4.0, "x", cache_write=-2)


def test_prices_can_be_read_from_a_json_file_with_or_without_a_cache_write_price(tmp_path):
    p = tmp_path / "p.json"
    p.write_text('{"input": 2, "cached_input": 0.5, "output": 8, "cache_write": 2.5, "source": "owner, 2026-09-22"}', encoding="utf-8")
    assert Prices.from_json(p) == Prices(2.0, 0.5, 8.0, "owner, 2026-09-22", 2.5)
    p.write_text('{"input": 2, "cached_input": 0.5, "output": 8, "source": "s"}', encoding="utf-8")
    assert Prices.from_json(p).cache_write is None and Prices.from_json(p).write_price == 2.0


def test_usage_parses_the_providers_cache_write_field():
    raw = {"prompt_tokens": 5417, "completion_tokens": 4, "total_tokens": 5421,
           "prompt_tokens_details": {"cached_tokens": 0, "cache_write_tokens": 5414}}
    u = Usage.from_openai(raw)
    assert u.cache_write_tokens == 5414 and u.cached_input_tokens == 0 and u.to_dict()["cache_write_tokens"] == 5414
    assert Usage.from_openai({"prompt_tokens": 1, "completion_tokens": 1}).cache_write_tokens is None


def test_tokens_are_kept_in_separate_categories_and_unusable_records_are_ignored():
    rs = [rec("a", 2000, 1400, 100, write=0), rec("a", 3000, 0, 50, write=2996), rec("a", 999, 0, 9, status="error"), rec("a", 999, 0, 9, source="synthetic")]
    t = cost.token_breakdown(rs)
    assert (t["n"], t["input_tokens"], t["cached_input_tokens"], t["cache_write_tokens"], t["plain_input_tokens"], t["output_tokens"]) == (2, 5000, 1400, 2996, 604, 150)
    assert t["n_write_inferred"] == 0 and t["cold_cache_write_tokens"] == 5000 and t["cold_plain_input_tokens"] == 0


def test_cache_write_is_inferred_only_for_long_prompts_and_only_when_it_was_not_recorded():
    t = cost.token_breakdown([rec("a", 5417, 0, 4), rec("a", 5417, 5414, 4), rec("a", 900, 0, 4)])
    assert t["n_write_inferred"] == 3
    assert t["cache_write_tokens"] == 5417 + 3 + 0 and t["cached_input_tokens"] == 5414  # fresh: written; repeat: 3 left over; short: none
    assert t["cold_cache_write_tokens"] == 5417 * 2 and t["cold_plain_input_tokens"] == 900


def test_cached_tokens_never_exceed_the_input():
    assert cost.token_breakdown([rec("a", 100, 900, 1)])["cached_input_tokens"] == 100


def test_as_billed_and_cold_costs_are_computed_separately():
    t = cost.token_breakdown([rec("a", 1_000_000, 400_000, 100_000, write=600_000)])
    billed, cold = cost.cost_of(t, PRICES, cold=False), cost.cost_of(t, PRICES, cold=True)
    assert billed["cached_input_cost"] == pytest.approx(0.04) and billed["cache_write_cost"] == pytest.approx(0.75)
    assert billed["input_cost"] == 0 and billed["output_cost"] == pytest.approx(0.4) and billed["total_cost"] == pytest.approx(1.19)
    assert cold["cached_input_cost"] == 0 and cold["cache_write_cost"] == pytest.approx(1.25) and cold["total_cost"] == pytest.approx(1.65)


def test_without_a_cache_write_price_writes_are_priced_as_plain_input_and_the_report_says_so():
    p = Prices(1.0, 0.1, 4.0, "s")
    t = cost.token_breakdown([rec("a", 1_000_000, 0, 0, write=1_000_000)])
    assert cost.cost_of(t, p, cold=True)["total_cost"] == pytest.approx(1.0)
    s = cost.summarise([rec("baseline", 2000, 0, 10)], ["baseline"], p)
    assert "priced as plain input" in cost.render("t", s)


def test_summary_gives_cost_per_request_and_the_reduction_against_the_baseline():
    rs = [rec("baseline", 1_000_000, 0, 100_000)] * 2 + [rec("c", 250_000, 0, 100_000)] * 2
    s = cost.summarise(rs, ["baseline", "c"], PRICES)
    assert s["arms"]["baseline"]["cold"]["total_cost"] == pytest.approx(1.25 + 0.4)
    assert s["arms"]["c"]["cold"]["total_cost"] == pytest.approx(0.3125 + 0.4)
    assert s["arms"]["c"]["cold"]["reduction_pct"] == pytest.approx(56.82, abs=0.01) and "reduction_pct" in s["arms"]["baseline"]["cold"]


def test_cache_hits_change_as_billed_cost_but_not_the_cold_cost():
    warm = [rec("baseline", 1_000_000, 1_000_000, 0)]
    fresh = [rec("baseline", 1_000_000, 0, 0)]
    a, b = cost.summarise(warm, ["baseline"], PRICES), cost.summarise(fresh, ["baseline"], PRICES)
    assert a["arms"]["baseline"]["cold"]["total_cost"] == b["arms"]["baseline"]["cold"]["total_cost"]
    assert a["arms"]["baseline"]["as_billed"]["total_cost"] == pytest.approx(0.1)  # all 1M tokens read from the cache
    assert b["arms"]["baseline"]["as_billed"]["total_cost"] == pytest.approx(1.25)  # all 1M tokens written to it


def test_without_prices_no_cost_is_computed_or_invented():
    s = cost.summarise([rec("baseline", 100, 0, 10)], ["baseline"], None)
    assert s["prices"] is None and "cold" not in s["arms"]["baseline"] and "as_billed" not in s["arms"]["baseline"]
    text = cost.render("t", s)
    assert "NOT computed" in text and "no price list was supplied" in text and "$" not in text


def test_render_lists_both_bases_the_categories_and_the_price_source():
    s = cost.summarise([rec("baseline", 2000, 200, 10), rec("c", 500, 0, 10)], ["baseline", "c"], PRICES)
    text = cost.render("title", s, {"c": "Compressed"})
    assert "COLD basis" in text and "AS-BILLED basis" in text and "test list, stated in the test" in text and "Compressed" in text
    assert "Cache read" in text and "Cache write" in text and "cache write 1.25" in text
