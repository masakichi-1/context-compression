"""Post-processing for the 2026-09-22 confirmed-file budget-truncation fix's real-PR re-evaluation.

Reuses `run_real_pr_phase5.analyse` / `per_pr_csv_rows` / `write_csv` UNCHANGED (the same functions
Phase B and Final Freeze's benchmark used) on the NEW records this fix's re-run produced, plus
`cost.py` unchanged. Does not touch Final Freeze's own artifacts.

  python tools/analyse_budget_fix_run.py --records-dir OUT_DIR --cases-dir CASES_DIR --out OUT_DIR
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "src"))
sys.path.insert(0, str(ROOT))

from context_compression import cost  # noqa: E402
from context_compression.experiment import load_records  # noqa: E402
from context_compression.model import Case  # noqa: E402
from run_real_pr_phase5 import analyse, per_pr_csv_rows, write_csv  # noqa: E402

ARMS_USED = ["baseline", "dedup_budget_prcap_noschema_cilog"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--records-dir", required=True)
    ap.add_argument("--cases-dir", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--prices-file")
    args = ap.parse_args()

    cases = [Case.from_dict(json.loads(p.read_text(encoding="utf-8"))) for p in sorted(Path(args.cases_dir).glob("*.json"))]
    records = load_records(Path(args.records_dir))

    result = analyse(records, cases)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.json").write_text(json.dumps(result, indent=2, default=str), encoding="utf-8")

    rows = per_pr_csv_rows(records, cases)
    write_csv(rows, out / "per_pr.csv")

    if args.prices_file:
        prices = cost.Prices.from_json(Path(args.prices_file))
        cost_summary = cost.summarise(records, ARMS_USED, prices, baseline="baseline")
        (out / "cost.md").write_text(cost.render("Real PR cost (budget-truncation fix re-run)", cost_summary), encoding="utf-8")
        (out / "cost.json").write_text(json.dumps(cost_summary, indent=2, default=str), encoding="utf-8")

    print(json.dumps(result, indent=2, default=str))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
