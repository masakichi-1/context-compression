"""Command line: build the dataset, inspect request sizes offline, run an
experiment, regenerate a report.

  python -m context_compression dataset              # write datasets/cases.json
  python -m context_compression inspect              # estimated request sizes per arm (no model call)
  python -m context_compression run --model M ...    # real run; key from env OPENAI_API_KEY
  python -m context_compression run --scripted ...   # offline dry run (SYNTHETIC, not evidence)
  python -m context_compression report RESULT_DIR    # rebuild report.md from records.jsonl

The API key is read from the environment only and is never written anywhere.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from context_compression.dataset import build_cases, write_snapshot
from context_compression.experiment import ARMS, expand_arms, load_records, prepare, run_experiment
from context_compression.llm import OpenAIChatClient, ScriptedClient
from context_compression.report import render_markdown, summarize

ROOT = Path(__file__).resolve().parents[2]


def _scripted_responder(system: str, user: str) -> str:
    # A deterministic stand-in: "finds" a defect iff the request still contains a returns-None style contract.
    return json.dumps({"findings": []})


def _select_cases(spec: str | None):
    cases = build_cases()
    if not spec:
        return cases
    wanted = {s.strip() for s in spec.split(",") if s.strip()}
    picked = [c for c in cases if c.case_id in wanted or c.family in wanted]
    if not picked:
        raise SystemExit(f"no case matches {spec!r}")
    return picked


def load_key(key_file: str | None) -> str | None:
    """The API key from --key-file (first non-empty line) or, failing that, the OPENAI_API_KEY environment
    variable. A key file keeps the secret out of the command line; it is read here and never printed or stored."""
    if not key_file:
        return os.environ.get("OPENAI_API_KEY") or None
    raw = Path(key_file).expanduser().read_bytes()
    text = raw.decode("utf-16") if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else raw.decode("utf-8-sig", errors="replace")
    for line in text.splitlines():
        if line.strip():
            return line.strip()
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="context_compression")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("dataset")
    p_ins = sub.add_parser("inspect")
    p_ins.add_argument("--cases")
    p_run = sub.add_parser("run")
    p_run.add_argument("--model", default="gpt-5.6-luna")
    p_run.add_argument("--arms", default="standard",
                       help="comma list of arm names or groups: standard (the 13 arms of the first experiments), "
                            "evidence_ladder (A-E), ci_log (baseline, E, E + CI compression, and a no-CI control)")
    p_run.add_argument("--cases")
    p_run.add_argument("--repeats", type=int, default=1)
    p_run.add_argument("--workers", type=int, default=4)
    p_run.add_argument("--max-output-tokens", type=int, default=4096)
    p_run.add_argument("--max-total-tokens", type=int, default=None, help="hard brake on tokens spent")
    p_run.add_argument("--seed", type=int, default=0)
    p_run.add_argument("--scripted", action="store_true", help="offline dry run with a synthetic client")
    p_run.add_argument("--out", default=str(ROOT / "results"))
    p_run.add_argument("--price-input", type=float, help="USD per 1M input tokens")
    p_run.add_argument("--price-cached-input", type=float, help="USD per 1M cached input tokens")
    p_run.add_argument("--price-output", type=float, help="USD per 1M output tokens")
    p_rep = sub.add_parser("report")
    p_rep.add_argument("result_dir")
    p_ev = sub.add_parser("report-evidence", help="evidence-preserving ladder report (no model calls)")
    p_ev.add_argument("result_dirs", nargs="+")
    p_ev.add_argument("--out", default=str(ROOT / "results" / "evidence"))
    p_ci = sub.add_parser("report-ci", help="CI-log experiment report: E versus E + evidence-preserving CI compression (no model calls)")
    p_ci.add_argument("result_dirs", nargs="+", help="one directory per run of `run --arms ci_log`")
    p_ci.add_argument("--ladder", nargs="*", default=[], help="directories of the earlier evidence-ladder runs, for the stage-by-stage table")
    p_ci.add_argument("--out", default=str(ROOT / "results" / "ci_log" / "reports"))
    p_ra = sub.add_parser("real-logs-analyse", help="real-log corpus: compression, provider token counts and evidence per log (counting endpoint, no generation)")
    p_ra.add_argument("real_dir", help="directory with corpus/, hosted_manifest.json and/or local_manifest.json")
    p_ra.add_argument("--model", default="gpt-5.6-luna")
    p_rp = sub.add_parser("real-logs-probe", help="real-log corpus: send each log to the model, E versus E + CI compression")
    p_rp.add_argument("real_dir")
    p_rp.add_argument("--model", default="gpt-5.6-luna")
    p_rp.add_argument("--repeats", type=int, default=1)
    p_rp.add_argument("--workers", type=int, default=4)
    p_rp.add_argument("--seed", type=int, default=0)
    p_rp.add_argument("--max-total-tokens", type=int, default=None, help="hard brake on tokens spent")
    p_rp.add_argument("--max-chars", type=int, default=230_000, help="logs longer than this are measured but not sent to the model")
    p_rp.add_argument("--tokens-per-minute", type=int, default=None, help="pace the sending under the provider's TPM limit (pacing estimate only)")
    p_rp.add_argument("--redo-from", default=None, help="an earlier probe directory: re-send only its failed / skipped tasks")
    p_rp.add_argument("--repeat-start", type=int, default=1, help="number of the first repeat (use 2 for a second pass, so passes do not collide)")
    p_rr2 = sub.add_parser("report-real", help="real-log report from analysis.json and probe records (no model calls)")
    p_rr2.add_argument("real_dir")
    p_rr2.add_argument("--probe", nargs="*", default=[], help="probe run directories (records.jsonl)")
    p_rr2.add_argument("--out", default=None)
    p_ca = sub.add_parser("report-ca1", help="CC-A1 repeated trials: noise or CI-compression effect (no model calls)")
    p_ca.add_argument("result_dirs", nargs="+")
    p_ca.add_argument("--out", required=True)
    p_ab = sub.add_parser("report-ablation", help="Phase A: which of E's mechanisms is associated with CC-A1's detection drop (no model calls)")
    p_ab.add_argument("result_dirs", nargs="+")
    p_ab.add_argument("--out", required=True)
    p_co = sub.add_parser("report-cost", help="cost from recorded provider usage and a price list YOU supply (no model calls)")
    p_co.add_argument("--synthetic", nargs="*", default=[], help="run dirs of the synthetic ci_log experiment")
    p_co.add_argument("--ca1", nargs="*", default=[], help="run dirs of the CC-A1 repeated trials")
    p_co.add_argument("--real-probe", nargs="*", default=[], help="probe run dirs of the real-log test")
    p_co.add_argument("--prices-file", help='JSON {"input":..,"cached_input":..,"output":..,"source":".."} in USD per 1M tokens')
    p_co.add_argument("--price-input", type=float)
    p_co.add_argument("--price-cached-input", type=float)
    p_co.add_argument("--price-cache-write", type=float, help="USD per 1M cache-write tokens (optional; default: priced as plain input)")
    p_co.add_argument("--price-output", type=float)
    p_co.add_argument("--price-source", help="who stated these prices and when (required with the --price-* flags)")
    p_co.add_argument("--out", required=True)
    p_rr = sub.add_parser("report-repeated", help="analyse repeated runs of the same experiment (no model calls)")
    p_rr.add_argument("result_dirs", nargs="+", help="one directory per run (or one holding several repeats)")
    p_rr.add_argument("--previous", nargs="*", default=[], help="directory(ies) of the earlier experiment to compare with")
    p_rr.add_argument("--out", default=str(ROOT / "results" / "repeated"))
    p_diag = sub.add_parser("diagnose", help="check the key shape, model access and one tiny real request")
    p_diag.add_argument("--model", default="gpt-5.6-luna")
    for p in (p_run, p_diag, p_ra, p_rp):
        p.add_argument("--key-file", help="text file whose first line is the API key (default: env OPENAI_API_KEY)")
    args = ap.parse_args(argv)

    if args.cmd in ("real-logs-analyse", "real-logs-probe", "report-real", "report-ca1", "report-ablation", "report-cost"):
        return _phase2(args)

    if args.cmd == "report-evidence":
        from context_compression import evidence_report

        dirs = [Path(d) for d in args.result_dirs]
        analysis = evidence_report.analyse(dirs)
        text = evidence_report.render(analysis)
        out = Path(args.out) / _run_dir_name()
        out.mkdir(parents=True, exist_ok=True)
        (out / "evidence_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "evidence_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = evidence_report.write_case_csv(dirs, out / "per_case_evidence.csv")
        print(text)
        print(f"wrote {out} ({n} per-case rows)")
        return 0

    if args.cmd == "report-ci":
        from context_compression import ci_report

        dirs = [Path(d) for d in args.result_dirs]
        analysis = ci_report.analyse(dirs, [Path(d) for d in args.ladder] or None)
        text = ci_report.render(analysis)
        out = Path(args.out) / _run_dir_name()
        out.mkdir(parents=True, exist_ok=True)
        (out / "ci_log_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "ci_log_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = ci_report.write_case_csv(dirs, out / "per_case_ci_log.csv")
        print(text)
        print(f"wrote {out} ({n} per-case rows)")
        return 0

    if args.cmd == "report-repeated":
        from context_compression import repeated

        dirs = [Path(d) for d in args.result_dirs]
        prev = [Path(d) for d in args.previous]
        analysis = repeated.analyse(dirs, prev or None)
        text = repeated.render(analysis, reference_report=(str(prev[0] / "report.md") if prev else None))
        out = Path(args.out) / _run_dir_name()
        out.mkdir(parents=True, exist_ok=True)
        (out / "repeated_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "repeated_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = repeated.write_records_csv(dirs, out / "per_case_records.csv")
        print(text)
        print(f"wrote {out} ({n} per-case records)")
        return 0

    if args.cmd == "diagnose":
        from context_compression.diagnose import diagnose

        try:
            key = load_key(args.key_file)
        except OSError as exc:
            print(f"cannot read the key file: {exc}", file=sys.stderr)
            return 2
        print("\n".join(diagnose(args.model, key=key or "")))
        return 0

    if args.cmd == "dataset":
        path = ROOT / "datasets" / "cases.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        write_snapshot(path)
        print(f"wrote {path}")
        return 0

    if args.cmd == "inspect":
        cases = _select_cases(args.cases)
        print("ESTIMATED tokens (ceil(chars/4)); these are not provider usage.")
        print(f"{'case':7}" + "".join(f"{a[:14]:>15}" for a in ARMS))
        for c in cases:
            row = []
            for a, cfg in ARMS.items():
                p = prepare(c, a, cfg)
                row.append(f"{p.est_tokens}{'!' if p.evidence_missing else ''}")
            print(f"{c.case_id:7}" + "".join(f"{x:>15}" for x in row))
        print("'!' = a required evidence string is missing from that request.")
        return 0

    if args.cmd == "run":
        cases = _select_cases(args.cases)
        arm_names = expand_arms(args.arms)
        if "baseline" not in arm_names:
            arm_names.insert(0, "baseline")
        if args.scripted:
            client = ScriptedClient(_scripted_responder)
        else:
            try:
                key = load_key(args.key_file)
            except OSError as exc:
                print(f"cannot read the key file: {exc}", file=sys.stderr)
                return 2
            if not key:
                print("no API key: pass --key-file or set OPENAI_API_KEY (or use --scripted for an offline dry run).",
                      file=sys.stderr)
                return 2
            try:
                client = OpenAIChatClient(key)
            except ValueError as exc:
                print(f"{exc}\nRun `python -m context_compression diagnose` for details.", file=sys.stderr)
                return 2
        out_dir = Path(args.out) / ("SYNTHETIC-dryrun" if args.scripted else "runs") / _run_dir_name()
        run_experiment(
            cases=cases, arm_names=arm_names, client=client, model=args.model, repeats=args.repeats,
            out_dir=out_dir, max_output_tokens=args.max_output_tokens, workers=args.workers,
            max_total_tokens=args.max_total_tokens, seed=args.seed, synthetic=args.scripted,
            progress=lambda s: print(s, flush=True),
        )
        _write_report(out_dir, _prices(args))
        print(f"results: {out_dir}")
        return 0

    if args.cmd == "report":
        _write_report(Path(args.result_dir), None)
        return 0
    return 1


def _client_from(key_file: str | None) -> tuple[OpenAIChatClient | None, int]:
    try:
        key = load_key(key_file)
    except OSError as exc:
        print(f"cannot read the key file: {exc}", file=sys.stderr)
        return None, 2
    if not key:
        print("no API key: pass --key-file or set OPENAI_API_KEY.", file=sys.stderr)
        return None, 2
    try:
        return OpenAIChatClient(key), 0
    except ValueError as exc:
        print(f"{exc}\nRun `python -m context_compression diagnose` for details.", file=sys.stderr)
        return None, 2


def _load_prices(args: argparse.Namespace):
    from context_compression.cost import Prices

    if args.prices_file:
        return Prices.from_json(Path(args.prices_file))
    flags = (args.price_input, args.price_cached_input, args.price_output)
    if all(v is not None for v in flags):
        if not args.price_source:
            raise SystemExit("--price-source is required with the --price-* flags (who stated these prices, and when)")
        return Prices(args.price_input, args.price_cached_input, args.price_output, args.price_source, args.price_cache_write)
    if any(v is not None for v in flags):
        raise SystemExit("give all of --price-input, --price-cached-input and --price-output, or none")
    return None


def _phase2(args: argparse.Namespace) -> int:
    """Commands of the real-log / CC-A1 / cost phase."""
    if args.cmd == "real-logs-analyse":
        from context_compression import real_logs

        real_dir = Path(args.real_dir)
        client, rc = _client_from(args.key_file)
        if client is None:
            return rc
        rows = []
        for lg in real_logs.load_corpus(real_dir):
            row = real_logs.analyse_log(lg, lambda t: client.count_input_tokens(t, model=args.model))
            rows.append(row)
            print(f"{row['log_id']} {row['group']:12} {row['lines']:6} lines  tokens {row['tokens_provider']} -> {row['tokens_provider_compressed']} "
                  f"({row['token_reduction_pct']}%)  evidence {'complete' if row['evidence_complete'] else 'LOST'}", flush=True)
        (real_dir / "analysis.json").write_text(json.dumps({"model": args.model, "counted_at": _run_dir_name(), "rows": rows}, indent=1,
                                                           ensure_ascii=False), encoding="utf-8", newline="\n")
        print(f"wrote {real_dir / 'analysis.json'}")
        return 0

    if args.cmd == "real-logs-probe":
        from context_compression import real_logs

        real_dir = Path(args.real_dir)
        client, rc = _client_from(args.key_file)
        if client is None:
            return rc
        out = real_dir / "probe" / _run_dir_name()
        real_logs.run_probe(logs=real_logs.load_corpus(real_dir), client=client, model=args.model, repeats=args.repeats, out_dir=out,
                            workers=args.workers, max_total_tokens=args.max_total_tokens, seed=args.seed, max_chars=args.max_chars,
                            progress=lambda s: print(s, flush=True), tokens_per_minute=args.tokens_per_minute,
                            redo_from=Path(args.redo_from) if args.redo_from else None, repeat_start=args.repeat_start)
        print(f"results: {out}")
        return 0

    if args.cmd == "report-real":
        from context_compression import real_logs, real_report

        real_dir = Path(args.real_dir)
        rows = json.loads((real_dir / "analysis.json").read_text(encoding="utf-8"))["rows"]
        probe_dirs = [Path(d) for d in args.probe]
        records = real_logs.merge_probe_records([real_logs.load_probe_records(d) for d in probe_dirs])
        excluded = json.loads((probe_dirs[0] / "manifest.json").read_text(encoding="utf-8"))["excluded"] if probe_dirs else []
        analysis = real_report.analyse(rows, records or None, excluded)
        text = real_report.render(analysis)
        out = Path(args.out) if args.out else real_dir / "report" / _run_dir_name()
        out.mkdir(parents=True, exist_ok=True)
        (out / "real_ci_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "real_ci_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = real_report.write_csv(analysis["per_log"], out / "per_log_real_ci.csv")
        print(text)
        print(f"wrote {out} ({n} per-log rows)")
        return 0

    if args.cmd == "report-ca1":
        from context_compression import ca1_report

        dirs = [Path(d) for d in args.result_dirs]
        analysis = ca1_report.analyse(dirs, ca1_report.what_changed_for_ca1())
        text = ca1_report.render(analysis)
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "ca1_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "ca1_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = ca1_report.write_trials_csv(ca1_report.trials(dirs), out / "ca1_trials.csv")
        print(text)
        print(f"wrote {out} ({n} trials)")
        return 0

    if args.cmd == "report-ablation":
        from context_compression import e_ablation

        dirs = [Path(d) for d in args.result_dirs]
        analysis = e_ablation.analyse(dirs)
        text = e_ablation.render(analysis)
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "ablation_report.md").write_text(text, encoding="utf-8", newline="\n")
        (out / "ablation_summary.json").write_text(json.dumps(analysis, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
        n = e_ablation.write_trials_csv(e_ablation.trials(dirs), out / "ablation_trials.csv")
        print(text)
        print(f"wrote {out} ({n} trials)")
        return 0

    from context_compression import cost, real_logs
    from context_compression.experiment import CI_CONTROL_ARM, E_ARM, E_CI_ARM

    prices = _load_prices(args)
    labels = {"baseline": "Baseline", E_ARM: "E", E_CI_ARM: "E + CI compression", CI_CONTROL_ARM: "control (E, no CI output)",
              real_logs.ARM_FULL: "E (log unchanged)", real_logs.ARM_CI: "E + CI compression"}
    sections, summary = [], {}

    def recs(dirs: list[str]) -> list[dict]:
        return [r for d in dirs for r in load_records(Path(d))]

    for title, dirs, arms, base in (
        ("Synthetic data set (3 runs x 15 cases)", args.synthetic, ["baseline", E_ARM, E_CI_ARM, CI_CONTROL_ARM], "baseline"),
        ("CC-A1 repeated trials (one case)", args.ca1, ["baseline", E_ARM, E_CI_ARM, CI_CONTROL_ARM], "baseline"),
    ):
        if dirs:
            s = cost.summarise(recs(dirs), arms, prices, baseline=base)
            summary[title] = s
            sections.append(cost.render(title, s, labels))
    if args.real_probe:
        rr = real_logs.merge_probe_records([real_logs.load_probe_records(Path(d)) for d in args.real_probe])
        for group, name in (("hosted_ci", "hosted CI logs"), ("local_runner", "local runner logs")):
            part = [r for r in rr if r.get("group") == group]
            if part:
                title = f"Real logs, model probe, {name} (reduction is against E)"
                s = cost.summarise(part, [real_logs.ARM_FULL, real_logs.ARM_CI], prices, baseline=real_logs.ARM_FULL)
                summary[title] = s
                sections.append(cost.render(title, s, labels))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    text = "# Cost from measured token usage\n\n" + "\n".join(sections)
    (out / "cost_report.md").write_text(text, encoding="utf-8", newline="\n")
    (out / "cost_summary.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    print(text)
    return 0


def _run_dir_name() -> str:
    from datetime import UTC, datetime
    return datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")


def _prices(args: argparse.Namespace) -> dict[str, float] | None:
    if args.price_input is None or args.price_output is None:
        return None
    d = {"input": args.price_input, "output": args.price_output}
    if args.price_cached_input is not None:
        d["cached_input"] = args.price_cached_input
    return d


def _write_report(out_dir: Path, prices: dict[str, float] | None) -> None:
    records = load_records(out_dir)
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    summary = summarize(records, prices=prices)
    for r in records:  # drop the scratch keys summarize() adds
        r.pop("_detected", None)
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8", newline="\n")
    md = render_markdown(summary, manifest)
    (out_dir / "report.md").write_text(md, encoding="utf-8", newline="\n")
    print(md)


if __name__ == "__main__":
    raise SystemExit(main())
