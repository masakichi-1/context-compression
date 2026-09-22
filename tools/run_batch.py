"""CLI wrapper around `context_compression.batch.run_experiment_batch` -- a new file, so `cli.py`
itself is untouched. Submits + polls (bounded by --timeout-s) + writes manifest.json/records.jsonl
in the same shape `experiment.run_experiment` writes, readable by every existing report/analysis
tool unchanged.

  python tools/run_batch.py --cases-dir DIR --key-file FILE --arms baseline,dedup_budget_prcap_noschema_cilog \
      --repeats 2 --out OUT_DIR [--model gpt-5.6-luna] [--timeout-s 3600] [--resume]

`--resume` skips submission and only polls/collects an already-submitted OUT_DIR (use after a first
call timed out -- the batch keeps running server-side regardless of whether anyone is waiting on it).
"""

from __future__ import annotations

import argparse
import glob
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from context_compression.batch import collect_batch_with_cases, run_experiment_batch  # noqa: E402
from context_compression.cli import load_key  # noqa: E402
from context_compression.dataset import build_cases  # noqa: E402
from context_compression.model import Case  # noqa: E402


def load_cases(spec: str) -> list[Case]:
    """A directory of Case JSON files (real-PR style), or 'synthetic' / 'synthetic:CC-A1,CC-A2' for
    the built-in dataset."""
    if spec == "synthetic" or spec.startswith("synthetic:"):
        cases = build_cases()
        if ":" in spec:
            wanted = {s.strip() for s in spec.split(":", 1)[1].split(",") if s.strip()}
            cases = [c for c in cases if c.case_id in wanted]
        return cases
    out = []
    for p in sorted(glob.glob(str(Path(spec) / "*.json"))):
        out.append(Case.from_dict(json.loads(Path(p).read_text(encoding="utf-8"))))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases-dir", required=True, help="directory of Case JSON files, or 'synthetic[:ID,ID,...]'")
    ap.add_argument("--key-file")
    ap.add_argument("--model", default="gpt-5.6-luna")
    ap.add_argument("--arms", required=True, help="comma-separated arm names")
    ap.add_argument("--repeats", type=int, default=1)
    ap.add_argument("--out", required=True)
    ap.add_argument("--max-output-tokens", type=int, default=4096)
    ap.add_argument("--completion-window", default="24h")
    ap.add_argument("--interval-s", type=float, default=20.0)
    ap.add_argument("--timeout-s", type=float, default=3600.0)
    ap.add_argument("--resume", action="store_true", help="skip submission; poll/collect an existing --out")
    args = ap.parse_args()

    cases = load_cases(args.cases_dir)
    if not cases:
        print("no cases found", file=sys.stderr)
        return 2
    key = load_key(args.key_file)
    if not key:
        print("no API key: pass --key-file or set OPENAI_API_KEY.", file=sys.stderr)
        return 2
    out_dir = Path(args.out)

    def progress(msg: str) -> None:
        print(msg, file=sys.stderr)

    if args.resume:
        result = collect_batch_with_cases(out_dir, cases=cases, api_key=key, interval_s=args.interval_s,
                                           timeout_s=args.timeout_s, progress=progress)
    else:
        result = run_experiment_batch(
            cases=cases, arm_names=args.arms.split(","), repeats=args.repeats, api_key=key, model=args.model,
            out_dir=out_dir, max_output_tokens=args.max_output_tokens, completion_window=args.completion_window,
            interval_s=args.interval_s, timeout_s=args.timeout_s, progress=progress,
        )
    manifest = json.loads((result / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("timed_out_waiting"):
        print(f"still running (status={manifest.get('batch_status')}); re-run with --resume later", file=sys.stderr)
        return 3
    print(f"done: {result} (status={manifest.get('batch_status')}, "
          f"missing_or_errored={manifest.get('records_missing_or_errored')})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
