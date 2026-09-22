"""Collect real test-runner logs that already exist on this PC, plus one fresh real run.

These are NOT logs from a hosted CI service (this PC has no CI remote): they are the recorded output of real
pytest runs and one crashed script run, made while developing another project (HumanoidAI). One more log is
made now by running this project's own test suite with `pytest -v` (a passing run with one distinct
PASSED line per test, the shape a hosted CI log usually has).

Ground truth (`truth`) comes from the log itself: the last pytest summary line ("N failed, M passed ...").
The one non-pytest log is labelled by its own last lines (an unhandled Traceback: the script did not finish);
that is a reading of the log and is recorded as such.

  python tools/collect_local_logs.py OUT_DIR [HUMANOIDAI_OUT_DIR]
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

EXISTING = (
    ("closed_loop_pytest.log", "pytest -q (HumanoidAI closed-loop tests)"),
    ("full_suite_navigate_fix.log", "pytest -q full suite (HumanoidAI)"),
    ("lexicon_dict_synonym_full_pytest.log", "pytest -q full suite (HumanoidAI)"),
    ("phase8_full_regression.log", "pytest -q full regression (HumanoidAI)"),
    ("rlm_v2_action_boost_full_pytest.log", "pytest -q full suite (HumanoidAI)"),
    ("manipulation_e2e_run.log", "python script run, crashed with a Traceback (HumanoidAI)"),
)
_SUMMARY = re.compile(r"^=*\s*(?P<body>(?:\d+ (?:failed|passed|skipped|xfailed|xpassed|warnings?|errors?|deselected)(?:, )?)+)[^=\n]* in [\d.]+s")


def pytest_truth(text: str) -> str | None:
    """'failed' / 'passed' from the last pytest summary line, else None."""
    last = None
    for line in text.splitlines():
        m = _SUMMARY.match(line.strip())
        if m:
            last = m.group("body")
    if last is None:
        return None
    return "failed" if re.search(r"\d+ (?:failed|errors?)", last) else "passed"


def main(out_dir: Path, humanoid_out: Path) -> None:
    corpus = out_dir / "corpus"
    corpus.mkdir(parents=True, exist_ok=True)
    entries = []

    def add(log_id: str, text: str, source: str, produced_by: str, truth: str | None, truth_source: str, extra: dict) -> None:
        text = text.replace("\r\n", "\n")
        (corpus / f"{log_id}.log").write_text(text, encoding="utf-8", newline="\n")
        entries.append({"log_id": log_id, "group": "local_runner", "source": source, "produced_by": produced_by, "truth": truth,
                        "truth_source": truth_source, "lines": text.count("\n") + 1, "chars": len(text),
                        "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), **extra})

    for i, (name, produced_by) in enumerate(EXISTING, start=1):
        p = humanoid_out / name
        text = p.read_text(encoding="utf-8", errors="replace")
        truth = pytest_truth(text)
        if truth is not None:
            truth_source = "last pytest summary line of the log"
        else:
            truth, truth_source = "failed", "reading of the log: it ends in an unhandled Traceback, so the run did not finish"
        add(f"L{i:02d}", text, str(p), produced_by, truth, truth_source,
            {"file_modified": datetime.fromtimestamp(p.stat().st_mtime, UTC).strftime("%Y-%m-%dT%H:%M:%SZ")})

    root = Path(__file__).resolve().parents[1]
    proc = subprocess.run([sys.executable, "-m", "pytest", "-v", "-p", "no:cacheprovider", "--color=no", "--no-header"],
                          cwd=root, capture_output=True, text=True, encoding="utf-8", errors="replace",
                          env={**os.environ, "PYTHONPATH": str(root / "src")})
    fresh = proc.stdout
    truth = pytest_truth(fresh)
    add(f"L{len(EXISTING) + 1:02d}", fresh, f"{root} (pytest -v, run now)", "pytest -v of this project's own suite, run for this experiment",
        truth, f"last pytest summary line of the log (process exit code {proc.returncode})",
        {"file_modified": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"), "exit_code": proc.returncode})

    (out_dir / "local_manifest.json").write_text(json.dumps({"logs": entries}, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    print(f"saved {len(entries)} local logs to {corpus}")
    for e in entries:
        print(f"  {e['log_id']} {e['lines']:6} lines {e['chars']:8} chars truth={e['truth']}  {e['produced_by']}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2] if len(sys.argv) > 2 else r"C:\Users\dev\Desktop\HumanoidAI\out"))
