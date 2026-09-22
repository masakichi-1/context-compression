"""The one place this project reaches into ai-code-reviewer.

Only the static import/symbol graph is reused (`ai_code_reviewer.context_graph`)
-- it is retrieval infrastructure, not Safety Layer code. Everything else
(selection rules, dedup, budget, compression, prompt, measurement) is
implemented in this package. Importing `ai_code_reviewer.config`,
`ai_code_reviewer.context`, `ai_code_reviewer.prompt` or anything under
`safety_verification` / `verification_pipeline` is deliberately avoided: the
first three pull the Safety Layer in transitively. tests/test_independence.py
enforces that.

Location of the graph package: env var AI_CODE_REVIEWER_SRC, else the sibling
directory ../ai-code-reviewer/src.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path


def _locate() -> Path:
    env = os.environ.get("AI_CODE_REVIEWER_SRC")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[3] / "ai-code-reviewer" / "src"


_SRC = _locate()
if str(_SRC) not in sys.path and (_SRC / "ai_code_reviewer").is_dir():
    sys.path.insert(0, str(_SRC))

from ai_code_reviewer.context_graph import GraphStore, build_graph  # noqa: E402

__all__ = ["GraphStore", "build_graph"]
