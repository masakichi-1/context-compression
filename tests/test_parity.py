"""The retrieval / dedup / token-budget selection must match the original
implementation in ai-code-reviewer (context.collect_related_context) on the
same repositories and diffs.

This test imports the original, which pulls the Safety Layer's settings in
through its config module. That is fine here: it is a test-time oracle, and
the independence of the package itself is checked in a separate interpreter
(test_independence.py).
"""

from __future__ import annotations

import pytest

from context_compression import _graph  # noqa: F401  (puts ai_code_reviewer on sys.path)
from context_compression.dataset import build_cases
from context_compression.pipeline import PipelineConfig, build_bundle

legacy_config = pytest.importorskip("ai_code_reviewer.config")
legacy_context = pytest.importorskip("ai_code_reviewer.context")
legacy_models = pytest.importorskip("ai_code_reviewer.models")

CASES = build_cases()
BIG = 10**9


def _legacy(case, tmp_path, **graph):
    from context_compression.stages import materialize

    materialize(case, tmp_path)
    cfg = legacy_config.parse_config({
        "context_graph": {"enabled": True, "max_related_files": 100, "max_related_context_bytes": BIG, **graph}
    })
    files = tuple(
        legacy_models.FileChange(filename=f, status="modified", additions=1, deletions=1, patch=p)
        for f, p in case.changed
    )
    diff = legacy_models.DiffBundle(files=files, included_files=files, excluded_files=(), truncated=False, total_bytes=0)
    got = legacy_context.collect_related_context(diff, cfg, repo_checkout_dir=str(tmp_path))
    return {r.path: r.content for r in got}, [r.path for r in got]


def _mine(case, config):
    bundle = build_bundle(case, config)
    return {r.path: r.content for r in bundle.related}, [r.path for r in bundle.related]


VARIANTS = {
    "file_level": (
        dict(symbol_level_filtering=False, dedupe_identical_content=False, prioritize_symbol_confirmed=False),
        PipelineConfig(symbol_filter=False, dedup=False, prioritize=False),
    ),
    "symbol_filter": (
        dict(symbol_level_filtering=True, dedupe_identical_content=False, prioritize_symbol_confirmed=False),
        PipelineConfig(symbol_filter=True, prioritize=False),
    ),
    "dedup": (
        dict(symbol_level_filtering=False, dedupe_identical_content=True, prioritize_symbol_confirmed=True),
        PipelineConfig(dedup=True, prioritize=True),
    ),
    "budget_prioritized": (
        dict(symbol_level_filtering=False, dedupe_identical_content=False, prioritize_symbol_confirmed=True,
             max_related_context_tokens=1500),
        PipelineConfig(token_budget=1500, prioritize=True),
    ),
    "budget_alphabetical": (
        dict(symbol_level_filtering=False, dedupe_identical_content=False, prioritize_symbol_confirmed=False,
             max_related_context_tokens=1500),
        PipelineConfig(token_budget=1500, prioritize=False),
    ),
    "everything": (
        dict(symbol_level_filtering=True, dedupe_identical_content=True, prioritize_symbol_confirmed=True,
             max_related_context_tokens=1500),
        PipelineConfig(symbol_filter=True, dedup=True, token_budget=1500, prioritize=True),
    ),
}


@pytest.mark.parametrize("case", CASES, ids=[c.case_id for c in CASES])
def test_the_file_level_fixture_is_not_vacuous(case, tmp_path):
    """Every case has related files at file level, so parity there means something. (Under the
    symbol filter an empty result is legitimate: that is the known body-only-edit gap.)"""
    expected, _ = _legacy(case, tmp_path, symbol_level_filtering=False, dedupe_identical_content=False,
                          prioritize_symbol_confirmed=False)
    assert expected


@pytest.mark.parametrize("variant", sorted(VARIANTS))
@pytest.mark.parametrize("case", CASES, ids=[c.case_id for c in CASES])
def test_selection_and_content_match_the_original(case, variant, tmp_path):
    legacy_graph, mine_config = VARIANTS[variant]
    expected, expected_order = _legacy(case, tmp_path, **legacy_graph)
    actual, actual_order = _mine(case, mine_config)
    assert actual == expected
    assert actual_order == expected_order  # same processing order too
