"""The independent compression pipeline.

    Input Context -> Context Retrieval -> Irrelevant Context Removal
      -> Deduplication -> Compression -> (render) -> Token Measurement -> LLM
      -> Quality Evaluation

`PipelineConfig()` with no arguments is the BASELINE: file-level related
context, nothing removed, deduplicated, budgeted or shortened, and the full
output-schema example in the prompt. Every option turns exactly one
mechanism on, so an A/B arm is "baseline plus one change".
"""

from __future__ import annotations

import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from context_compression import stages
from context_compression.model import Bundle, Case

# Default limits, taken from the values the existing implementation uses
# (verification_pipeline TokenSettings / Phase 4 config). They are starting
# points to be measured, not tuned results.
DEFAULT_PR_BODY_CAP = 1200
DEFAULT_TEST_OUTPUT_TAIL = 2000
DEFAULT_RELATED_WINDOW = 40

STAGES = ("FULL", "RELEVANT", "COMPRESSED")
CI_LOG_MODES = ("full", "evidence_preserving", "omit")


@dataclass(frozen=True)
class PipelineConfig:
    symbol_filter: bool = False
    dedup: bool = False
    # False (default) = dedup keeps whichever byte-identical confirmed file sorts first alphabetically, matching
    # the original ai_code_reviewer implementation (tests/test_parity.py compares against it with this at its
    # default). True = prefer the file closest in directory to a changed file over a same-content decoy; see
    # stages.content_limits. Meaningless unless `dedup` is also True.
    dedup_path_aware: bool = False
    token_budget: int | None = None  # ESTIMATED tokens (ceil(chars/4)) for related-file content
    prioritize: bool = True  # only meaningful with token_budget
    pr_body_cap: int | None = None
    test_output_tail: int | None = None
    related_window: int | None = None
    schema_example: bool = True
    stage: str = "FULL"
    # CI output: "full" = as given; "evidence_preserving" = repeated routine lines collapsed (ci_log.py);
    # "omit" = not sent at all (a measuring control, not a compression method)
    ci_log: str = "full"

    def __post_init__(self) -> None:
        if self.stage not in STAGES:
            raise ValueError(f"stage must be one of {STAGES}, got {self.stage!r}")
        if self.ci_log not in CI_LOG_MODES:
            raise ValueError(f"ci_log must be one of {CI_LOG_MODES}, got {self.ci_log!r}")

    def describe(self) -> dict[str, Any]:
        return asdict(self)

    def effective(self) -> PipelineConfig:
        """Resolve the stage level into concrete settings. COMPRESSED turns
        on dedup, all three prompt caps/windows (at their defaults, unless the
        config already sets them) and the RELEVANT rule."""
        if self.stage != "COMPRESSED":
            return self
        return PipelineConfig(
            symbol_filter=self.symbol_filter,
            dedup=True,
            dedup_path_aware=self.dedup_path_aware,
            token_budget=self.token_budget,
            prioritize=self.prioritize,
            pr_body_cap=self.pr_body_cap or DEFAULT_PR_BODY_CAP,
            test_output_tail=self.test_output_tail or DEFAULT_TEST_OUTPUT_TAIL,
            related_window=self.related_window or DEFAULT_RELATED_WINDOW,
            schema_example=self.schema_example,
            stage=self.stage,
            ci_log=self.ci_log,
        )


def build_bundle(case: Case, config: PipelineConfig, *, workdir: Path | None = None) -> Bundle:
    """Run every enabled stage over `case` and return the Bundle to render."""
    cfg = config.effective()

    def run(repo_dir: Path) -> Bundle:
        stages.materialize(case, repo_dir)
        bundle = stages.retrieve(case, repo_dir, symbol_filter=cfg.symbol_filter)
        if cfg.stage in ("RELEVANT", "COMPRESSED"):
            bundle = stages.relevant_only(bundle)
        if cfg.dedup or cfg.token_budget is not None:
            bundle = stages.content_limits(
                bundle, dedup=cfg.dedup, max_tokens=cfg.token_budget, prioritize=cfg.prioritize,
                dedup_path_aware=cfg.dedup_path_aware,
            )
        if cfg.related_window is not None:
            bundle = stages.window_related(
                bundle, cfg.related_window, changed_names=stages.changed_identifiers(bundle)
            )
        if cfg.stage == "COMPRESSED":
            bundle = stages.collapse_blank_runs(bundle)
        if cfg.pr_body_cap is not None:
            bundle = stages.cap_pr_body(bundle, cfg.pr_body_cap)
        if cfg.ci_log == "evidence_preserving":
            bundle = stages.compress_ci_log(bundle)
        elif cfg.ci_log == "omit":
            bundle = stages.omit_ci_log(bundle)
        if cfg.test_output_tail is not None:
            bundle = stages.cap_test_output(bundle, cfg.test_output_tail)
        return Bundle(
            pr_title=bundle.pr_title,
            pr_body=bundle.pr_body,
            patches=bundle.patches,
            related=bundle.related,
            test_output=bundle.test_output,
            include_schema_example=cfg.schema_example,
            log=bundle.log,
        )

    if workdir is not None:
        return run(workdir)
    with tempfile.TemporaryDirectory(prefix="cc_repo_") as tmp:
        return run(Path(tmp))
