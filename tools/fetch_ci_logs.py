"""Fetch real CI logs from a public Azure Pipelines project (conda-forge feedstock builds) for the
real-log generalisation test. Read-only, no credentials.

The selection is fixed BEFORE anything is compressed, so it cannot favour logs that compress well:

  1. list the most recent completed builds;
  2. sample SAMPLE_PER_RESULT succeeded and SAMPLE_PER_RESULT failed builds at random (seed SEED);
  3. for each, take the timeline record the log belongs to: for a failed build the failed step with the
     longest log, for a succeeded build the step with the longest log;
  4. stratify those logs by result x length (lines) and draw PER_STRATUM at random from each stratum.

Each saved log has a manifest entry with its source URL, the CI system's OWN verdict for that step
(the timeline record's `result`) and the CI system's own error annotations (`issues`), which the
evaluation uses as ground truth that does not depend on any rule of ours.

  python tools/fetch_ci_logs.py OUT_DIR
"""

from __future__ import annotations

import hashlib
import json
import random
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

ORG, PROJECT = "conda-forge", "feedstock-builds"
BASE = f"https://dev.azure.com/{ORG}/{PROJECT}/_apis/build/builds"
SEED = 20260922
LIST_TOP = 250
SAMPLE_PER_RESULT = 40
PER_STRATUM = 4
MAX_LOG_BYTES = 6_000_000
STRATA_LINES = (("short", 0, 400), ("medium", 400, 3000), ("long", 3000, 10**9))
UA = {"User-Agent": "ci-log-corpus/1.0 (research; read-only)"}


def get(url: str, timeout: int = 60) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def get_json(url: str) -> dict:
    return json.loads(get(url))


def pick_record(build_result: str, timeline: dict, log_lines: dict[int, int]) -> dict | None:
    recs = [r for r in timeline.get("records", []) if r.get("log") and log_lines.get(r["log"]["id"], 0) >= 20]
    if build_result == "failed":
        failed = [r for r in recs if r.get("result") == "failed"]
        recs = failed or []
    else:
        recs = [r for r in recs if r.get("result") in ("succeeded", "succeededWithIssues")]
    return max(recs, key=lambda r: log_lines[r["log"]["id"]], default=None)


def main(out_dir: Path) -> None:
    rng = random.Random(SEED)
    builds = get_json(f"{BASE}?$top={LIST_TOP}&statusFilter=completed&api-version=6.0")["value"]
    by_result = {"succeeded": [b for b in builds if b["result"] == "succeeded"], "failed": [b for b in builds if b["result"] == "failed"]}
    sampled = []
    for result, items in by_result.items():
        rng.shuffle(items)
        sampled += items[:SAMPLE_PER_RESULT]
    candidates = []
    for b in sampled:
        try:
            timeline = get_json(f"{BASE}/{b['id']}/timeline?api-version=6.0")
            logs = get_json(f"{BASE}/{b['id']}/logs?api-version=6.0")["value"]
        except (urllib.error.URLError, ValueError):
            continue
        rec = pick_record(b["result"], timeline, {l["id"]: l["lineCount"] for l in logs})
        if rec is None:
            continue
        n = next(l["lineCount"] for l in logs if l["id"] == rec["log"]["id"])
        candidates.append({"build": b, "record": rec, "lines": n})
    chosen = []
    for result in ("succeeded", "failed"):
        for name, lo, hi in STRATA_LINES:
            pool = [c for c in candidates if c["build"]["result"] == result and lo <= c["lines"] < hi]
            rng.shuffle(pool)
            chosen += [{**c, "stratum": f"{result}/{name}"} for c in pool[:PER_STRATUM]]
    corpus = out_dir / "corpus"
    corpus.mkdir(parents=True, exist_ok=True)
    entries = []
    for i, c in enumerate(chosen, start=1):
        b, rec = c["build"], c["record"]
        url = f"{BASE}/{b['id']}/logs/{rec['log']['id']}?api-version=6.0"
        try:
            raw = get(url, timeout=120)
        except (urllib.error.URLError, ValueError):
            continue
        if len(raw) > MAX_LOG_BYTES:
            continue
        text = raw.decode("utf-8", errors="replace").replace("\r\n", "\n")
        log_id = f"H{i:02d}"
        (corpus / f"{log_id}.log").write_text(text, encoding="utf-8", newline="\n")
        entries.append({
            "log_id": log_id, "group": "hosted_ci", "source": "Azure Pipelines conda-forge/feedstock-builds",
            "url": url, "build_id": b["id"], "feedstock": b["definition"]["name"], "branch": b["sourceBranch"],
            "finish_time": b.get("finishTime"), "step": rec.get("name"), "stratum": c["stratum"],
            "ci_build_result": b["result"], "ci_step_result": rec.get("result"),
            "ci_issues": [{"type": x.get("type"), "message": x.get("message")} for x in (rec.get("issues") or [])],
            "lines": text.count("\n") + 1, "chars": len(text), "sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
            "fetched_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        })
    (out_dir / "hosted_manifest.json").write_text(json.dumps(
        {"selection": {"seed": SEED, "list_top": LIST_TOP, "sample_per_result": SAMPLE_PER_RESULT, "per_stratum": PER_STRATUM,
                       "strata_lines": STRATA_LINES, "candidates": len(candidates)}, "logs": entries}, indent=1, ensure_ascii=False),
        encoding="utf-8", newline="\n")
    print(f"candidates {len(candidates)}, saved {len(entries)} logs to {corpus}")
    for e in entries:
        print(f"  {e['log_id']} {e['stratum']:18} {e['lines']:6} lines {e['chars']:9} chars  step={e['step']!r}  {e['feedstock']}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
