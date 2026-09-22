"""The compression project must not depend on the Safety Layer.

Three checks: (1) a static scan of every source file's imports, (2) only the
graph shim may touch ai_code_reviewer at all, (3) a fresh interpreter that
imports the whole package and inspects sys.modules.
"""

from __future__ import annotations

import ast
import json
import os
import subprocess
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parents[1] / "src" / "context_compression"

# Substrings of module names that would mean a Safety Layer (or Safety-carrying) module got loaded.
BLOCKED = ("safety_verification", "verification_pipeline", "risk", "adaptive", "memory", "verdict", "orchestrator",
           "prompt", "ai_providers", "action_verification", "specification_verification", "dependency_verification")
# Exact ai_code_reviewer modules that carry the Safety Layer's settings transitively.
BLOCKED_EXACT = ("ai_code_reviewer.config", "ai_code_reviewer.context", "ai_code_reviewer.cli")


def _imported_modules(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    mods: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            mods += [a.name for a in node.names]
        elif isinstance(node, ast.ImportFrom) and node.module:
            mods.append(node.module)
    return mods


def test_the_only_ai_code_reviewer_import_is_the_context_graph_package() -> None:
    offenders = []
    for path in sorted(SRC.glob("*.py")):
        for mod in _imported_modules(path):
            if mod.startswith("ai_code_reviewer") and not (
                mod == "ai_code_reviewer.context_graph" or mod.startswith("ai_code_reviewer.context_graph.")
            ):
                offenders.append(f"{path.name}: {mod}")
    assert not offenders, offenders


def test_only_the_graph_shim_reaches_into_ai_code_reviewer() -> None:
    users = sorted(p.name for p in SRC.glob("*.py") if any(m.startswith("ai_code_reviewer") for m in _imported_modules(p)))
    assert users == ["_graph.py"]


def test_importing_the_whole_package_never_loads_a_safety_carrying_module() -> None:
    code = (
        "import sys, json, importlib, pkgutil, context_compression\n"
        "for m in pkgutil.iter_modules(context_compression.__path__):\n"
        "    if m.name != '__main__':\n"
        "        importlib.import_module('context_compression.' + m.name)\n"
        f"blocked = {list(BLOCKED)!r}\n"
        f"exact = {list(BLOCKED_EXACT)!r}\n"
        "bad = sorted(k for k in sys.modules if k.startswith('ai_code_reviewer') and "
        "(k in exact or any(b in k for b in blocked)))\n"
        "graph = any(k.startswith('ai_code_reviewer.context_graph') for k in sys.modules)\n"
        "print(json.dumps([bad, graph]))\n"
    )
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONPATH=str(SRC.parent))
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=120)
    assert out.returncode == 0, out.stderr
    bad, graph = json.loads(out.stdout.strip().splitlines()[-1])
    assert bad == [], bad
    assert graph is True  # the graph really is what got loaded, so the check is not vacuous
