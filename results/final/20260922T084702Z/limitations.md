# Limitations (final, consolidated)

This file collects every material caveat from across the project's phases. It does not replace the
per-phase caveats already recorded in `results/ci_log/phase2`, `phase3`, `phase4`, `phase5` -- those
stay as written; this is the final, single place to read them together.

## Sample size

- Synthetic dataset: 15 hand-authored cases (5 families x 3 variants), Python only, one model.
- Real CI-log corpus (phase 2): 27 logs (20 hosted, 7 local).
- Real-PR corpus (phase 5 / this final benchmark): 21 real, verified cases across 6 real
  repositories (C, Python, JavaScript, C++). Not Java, C#, or TypeScript (none found within the
  search budget -- see `phase5/.../real_pr_feasibility.md`).
- None of these are large-n samples. A 95% Wilson interval on a 21-42-trial proportion is wide
  (see `quality_report.md`); "99% quality" is never claimed as proven, only reported as a point
  estimate with its interval and n.

## What "real" means here, precisely

- **Real CI logs** (phase 2): genuine Azure Pipelines / local pytest output, unmodified except a
  size-stratified sampling rule fixed before any log was read.
- **Real PRs** (phase 5 / final benchmark): genuine merged bug-fix merge requests, genuine
  pre-fix/post-fix file content, genuine CI job traces, genuine independently-written issue text for
  the defect's keywords. The one deliberate construction: each case's diff is the REAL fix, REVERSED
  (fixed->buggy), so it reads as "this change introduces a defect" to match the existing, unchanged
  detection framework (`prompt.py`'s system instructions, `quality.score()`). This is disclosed, not
  hidden, in `phase5/.../real_pr_feasibility.md`. It does not change any code or fact -- only which
  historical direction is shown as "the change under review."
- **Synthetic** cases remain a measurement instrument, not a sample of real repositories (unchanged
  finding from the very first phase). Its high compression numbers (E+CI 69.58%, CI-log -97.52%) do
  NOT reproduce on real data and must never be quoted as real performance.

## Model and determinism

- `gpt-5.x` chat models take no `temperature` here, so `repeats` are genuinely different samples,
  not deterministic re-runs -- except for token counts, which ARE deterministic per exact request
  (confirmed repeatedly across phases: identical input token counts across repeats/runs of the same
  request).
- Detection scoring keywords are author- or evaluator-chosen (synthetic: dataset author;
  real-PR: this evaluator, from the real issue's own words, before any model call). A correct
  finding phrased with different words than the chosen keywords counts as located but not detected
  -- a real source of undercounting, not overcounting.

## Compression mechanisms with no parity oracle

Windowing, the PR/log caps, the schema-example switch and the stage levels have no parity oracle
(they are not in the original `ai_code_reviewer.context.py`); their defaults are the values the
existing implementation uses, not tuned ones. Only retrieval/dedup/token-budget are checked against
the real oracle (`tests/test_parity.py`, 105 tests, unaffected by every change made in this project
-- `dedup_path_aware` defaults off specifically to keep that guarantee).

## CI-log compression is real-log-shape-dependent

`ci_log.py`'s rule (collapse runs of >=4 same-form routine lines) was written to fit the synthetic
dataset's own generator and reproduces its 97.52% CI-log reduction only there. On real logs it
measured 7.02% (hosted Azure), 17.06% (local pytest) in phase 2, and **exactly 0%** on the 21 real
GitLab CI job-trace tails used in phase 5 / this final benchmark (input tokens were byte-identical
with the rule on vs off, verified per case, not estimated). This is the single largest gap between
synthetic and real results in the whole project and is never averaged away or hidden in a combined
number.

## Real-PR case construction is a bounded slice, not a full checkout

`build_repo_slice()` (in `tools/build_real_pr_case.py`) fetches a bounded, real (not synthetic) set
of files near each change (breadth-first by directory proximity, capped at 150-300 files / 1.5-3MB)
rather than the entire real repository. For most of the real bug fixes used, this was sufficient to
let the existing import-graph retrieval find the real related files (verified per case in
`case_build_manifest.json`'s `repo_slice_files`/`repo_slice_bytes`), but it is a practicality limit,
disclosed, not a claim of full-repository analysis.

## 2 of 23 verified real-PR candidates were excluded by judgment, not by data failure

`pipewire!2935` (a ~337-line rewrite across ~10 hunks) and `libinput!1414` (a struct rename spanning
5 files, 287 lines) were excluded from case-building because a single, honest defect location could
not be assigned to a change that large/diffuse -- not because their data could not be fetched (both
had working diffs, issues and CI logs, preserved in the research scratch directory referenced from
`phase5/.../real_pr_feasibility.md`).

## Cost numbers use unconfirmed list prices

Every cost figure in this project (`cost.py`'s `Prices`, reused unchanged here) comes from the
OpenAI pricing page read on 2026-09-22, NOT from this account's invoice. The cache-write threshold
and behaviour ARE measured directly on this account (not from the page, which does not state it).
Batch API pricing (if a distinct rate applies) has not been checked against an invoice either --
`cost_report.md` says explicitly which numbers are measured (tokens) versus assumed (list price).

## Batch API: new infrastructure, limited real-world exercise

`batch.py` is fully covered by offline tests (a fake HTTP requester -- no real network in any test),
and was exercised against the REAL OpenAI Batch API for this final phase (see
`batch_report.json`/`cache_report.json`). It has not been exercised at very large scale (hundreds+
of requests), under real partial-failure conditions (a genuinely malformed request causing a
provider-side error line), or across a full 24-hour completion window -- only within this session's
bounded polling window. The partial-failure and missing-custom_id code paths ARE tested offline
(`tests/test_batch.py`) but were not observed to trigger for real in this phase's real submissions
(both real batches completed cleanly).

## Prompt caching structure

Documented in `prompt_caching_analysis.md`: no code change was made because none was needed or
possible beyond what already exists (system message already first; user content is inherently
case-specific and too case-varied to share a cache-eligible prefix across different cases at its
current size). Cache benefit in this project comes from exact-repeat reuse, already exploited by
`repeats>=2`, not from cross-case prefix sharing.

## What was deliberately NOT done

Per this task's own rules: no new compression algorithm, no change to the dedup tie-break fix, no
change to detection_logic/evidence_definition, no overwrite of Phase 2/3/4/5 results, no change to
existing evaluation criteria. Batch API and the prompt-caching check are evaluation-COST
infrastructure only, explicitly scoped that way from the start.
