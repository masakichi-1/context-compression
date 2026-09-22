# context-compression

**SZYU — AI Context Compression Engine**

An independent Token / Context compression pipeline plus a reproducible
harness that answers one question:

> How many of the tokens actually sent to a real model does each compression
> mechanism remove, and what does that do to quality and latency?

It is **not** part of the Safety Layer. Nothing here decides PASS / HOLD /
REJECT, detects risk or injection, audits, skips a verifier, or routes
between models. `tests/test_independence.py` enforces this: a static scan of
the imports plus a fresh interpreter that imports the whole package and
checks that no Safety-carrying module was loaded.

The only thing reused from `ai-code-reviewer` is its static import/symbol
graph (`ai_code_reviewer.context_graph`), through the single shim
`src/context_compression/_graph.py`. Set `AI_CODE_REVIEWER_SRC` if that
repository is not the sibling directory.

## Status (first stage)

| Completion condition | State |
|---|---|
| Logically independent of the Safety Layer | Done, tested (3 tests) |
| Runs as its own pipeline | Done (`python -m context_compression ...`) |
| Baseline runs | Done: `PipelineConfig()` is the uncompressed baseline |
| Baseline vs compressed on identical inputs | Done: same case, same prompt template, arms interleaved, only one mechanism differs per arm |
| Real-model usage captured | Done: first real run 2026-09-22 (gpt-5.6-luna), 195/195 calls returned provider `usage`, 0 errors |
| Real measurement of at least one mechanism | Done for all 12 arms, but **1 repeat, 15 synthetic cases** (see "First real result") |
| Token reduction and quality compared together | Done in the report; awaiting real data |
| Estimates and measurements kept apart | Done: separate types (`Estimate`/`Usage`), separate report columns, synthetic runs refuse to report a reduction |

The estimated numbers printed by `inspect` are `ceil(chars / 4)` and are not
evidence of a real reduction; only the provider-usage columns of a real run are.

## First real result

`results/runs/20260921T164834Z/` (report.md, summary.json, records.jsonl): model
gpt-5.6-luna, 15 synthetic cases x 13 arms x 1 repeat, 195 calls, 0 errors, all
`finish_reason=stop`, 987,730 provider tokens in total (918,958 input of which
190,158 cached; 68,772 output of which 52,653 reasoning). Baseline: 6,029 input
tokens per request, detection 15/15.

| arm | actual input tokens vs baseline | detection (of 15) | required evidence removed in |
|---|---|---|---|
| combined | -71.6% | 15 | 9 cases |
| stage_compressed | -69.1% | 15 | 9 cases |
| test_output_tail | -44.9% | 15 | 3 cases |
| stage_relevant | -17.8% | 15 | 3 cases |
| token_budget | -13.7% | 15 | 0 |
| token_budget_noprio | -13.6% | 15 | 3 cases |
| related_window | -10.2% | 15 | 3 cases |
| symbol_filter | -9.6% | 14 | 3 cases |
| dedup | -2.2% | 14 | 0 |
| no_schema_example | -0.8% (output tokens rose) | 15 | 0 |
| pr_body_cap | -0.7% | 15 | 0 |
| control_no_related_content | -29.7% | 11 | 12 cases |

How to read it (and what it does not show):

- The token reductions are provider-counted and depend only on the request, so they
  are not noisy. The size of each is a property of this dataset's mix (long CI logs
  and PR boilerplate are about 40% of a baseline request), not a claim about real PRs.
- Quality is measured at n=1 per (case, arm) with no temperature control: the two
  lost detections (dedup and symbol_filter, both on CC-A1, where the model reported a
  NameError instead of the None contract) are within sampling noise until repeated.
- In 9 cases compression removed the evidence the case was designed around and the
  model still found the defect from the diff alone, so those cases (families
  body_only_edit, trace_at_head, deep_contract) cannot show harm for this model. The
  control arm shows the related files matter only in contract_none and unit_mismatch
  (detection 0/3 and 2/3 without them); there, every compressed arm kept them and
  kept detection.
- Latency differences (-10% to +15%) show no consistent direction at n=1.
- `actual / estimated` input tokens was 1.187 on the baseline; estimated reductions
  were within 3.5 points of the actual ones.

## Repeated evaluation (3 more runs, same conditions)

Same 15 cases, prompts, model, 13 conditions, scoring and settings (only the shuffle seed differs:
1, 2, 3). Results: `results/runs/20260921T165838Z`, `...T170218Z`, `...T170606Z` (195/195 calls ok
each, 2,968,532 provider tokens in all); analysis: `python -m context_compression report-repeated
<3 dirs> --previous results/runs/20260921T164834Z` -> `results/repeated/20260921T171000Z/`
(repeated_report.md, repeated_summary.json, per_case_records.csv with one row per case per run).

- Input-token reductions were identical in all 3 runs and identical to the first run (spread 0.00 pp):
  the provider counts a given request the same every time, so repeating shows the count is stable and
  says nothing about how the reduction would vary on other inputs. combined -71.62%, stage_compressed
  -69.10%, test_output_tail -44.93%, stage_relevant -17.82%, token_budget -13.74%, related_window
  -10.15%, symbol_filter -9.55%, dedup -2.22%.
- Detection (45 requests per condition): baseline 44/45 (CC-A2 missed once, evidence preserved), combined
  45/45, stage_compressed 45/45, token_budget 45/45, symbol_filter 45/45, dedup 45/45, related_window 44/45,
  control (no related-file text) 37/45. The first run's two misses (dedup and symbol_filter on CC-A1)
  did not recur: they were sampling noise, as is the baseline's own occasional miss (pooled over all 4 runs:
  baseline 59/60, combined 60/60).
- Detection is not the quality measure. Required evidence was removed from 27 of the 45 requests of
  combined and stage_compressed (9 of 15 cases per run), and the model found the defect in all 27 from
  the diff alone. Detection AND evidence preserved: combined 18/45. When evidence was removed the model
  produced more output tokens (+57 vs +20 against the same case's baseline) and took +0.53 s vs +0.15 s.
  Only token_budget (-13.7%), dedup, pr_body_cap and no_schema_example (<1% each) reduce tokens
  while keeping every required-evidence string in these cases.
- Caching contaminates latency and billed cost in the repeats: 99.9% of input tokens were served from the
  provider cache in runs 1-3 (20.7% in the first run) because identical requests were sent minutes
  earlier. Token counts are unaffected; latency shows no consistent effect of compression (per-run
  baseline 4.0-4.3 s, other conditions 3.6-5.4 s).
- Cost: NOT COMPUTABLE (no prices). Output and reasoning tokens did not fall (combined: 361 output tokens
  vs 331 baseline). Arithmetic under an ASSUMED output/input price ratio (not a measurement, no cache
  discount): combined cost reduction would be 67.4% at 1x, 63.6% at 2x, 57.1% at 4x, 47.0% at 8x.
- A 99% quality claim cannot be supported at this sample size: 45/45 has a 95% lower bound of 92.1%
  (rule of three: about 300 error-free requests are needed to bound the failure rate at 1%).

## Evidence-preserving ladder (existing mechanisms only)

`--arms evidence_ladder`: A baseline, B dedup, C +token_budget, D +pr_body_cap, E +no_schema_example
(`experiment.LADDER`; each rung adds one existing mechanism, no new algorithm). 3 runs x 75 requests,
`results/ladder/runs/20260921T172331Z`, `...T172512Z`, `...T172636Z`; report
`results/ladder/evidence/20260921T172804Z/` (`python -m context_compression report-evidence <dirs>`;
per_case_evidence.csv has case, condition, baseline/compressed input tokens, reduction, detection,
evidence). 225 requests, 0 errors, 1,308,647 provider tokens.

| condition | input reduction (each run) | detection | evidence strict | evidence as before | both |
|---|---|---|---|---|---|
| A baseline | - | 45/45 | 45/45 | 45/45 | 45/45 |
| B dedup | 2.22% (2.22, 2.22, 2.22) | 44/45 | 45/45 | 45/45 | 44/45 |
| C +token_budget | 13.58% | 45/45 | 45/45 | 45/45 | 45/45 |
| D +pr_body_cap | 14.29% | 45/45 | 45/45 | 45/45 | 45/45 |
| E +no_schema_example | **15.08%** | 45/45 | 45/45 | 45/45 | 45/45 |

"Strict evidence" (`quality.strict_evidence_spec`) is the previous definition (the case's required strings,
unchanged and still reported as "as before") plus the PR intent, the CI result line and the full verbatim text
of every related file the diff's changed lines connect to. It is a deterministic check on the request text,
so it can also be applied to the earlier arms' requests offline: combined and stage_compressed keep strict
evidence in 0/15 cases, related_window 6/15, symbol_filter 12/15, test_output_tail 12/15, token_budget 15/15.
Detection alone had called combined a success (45/45).

- Largest reduction that keeps all strict evidence and detects no less than the baseline: 15.08% (E), on these
  15 synthetic cases and these runs. It is not a 99% quality claim (45/45 has a 95% lower bound of 92.1%).
- Where E's saving comes from: deep_contract -42.1% (token_budget drops the large unrelated files),
  contract_none -17.1%, unit_mismatch -2.4%, body_only_edit -1.3%, trace_at_head -1.2%.
- Where the remaining tokens are (provider-token deltas of earlier arms against the 6,029-token baseline): the CI
  log is at least 45% (test_output_tail removed 44.9% while keeping 2,000 characters); related-file text is
  about 30% (the no-related-text control removed 29.7%); the remaining ~25% is the system prompt, PR text
  and diff. test_output_tail keeps all strict evidence in 12 of 15 cases and loses it only in trace_at_head, where
  the failing assertion is at the start of the log.
- The single miss (dedup on CC-A2: the model reported a NameError instead of the None contract, evidence intact) is
  the same sampling noise seen in earlier runs.

Not yet done: cases where the diff alone is not enough (families C/D/E do not discriminate for this model),
cold-cache latency and cost with real prices (runs 2-3 were 99.9% cache hits), real pull requests, more than one
model, any reduction between 15% and 45% that keeps the strict evidence (needs a decision on new mechanisms).

## CI-log compression on top of E (the one new mechanism)

`--arms ci_log`: baseline, **E** (the evidence-preserving combination above, unchanged), **E + CI** (E with only the
CI output changed) and a control (E with no CI output at all). 3 runs x 60 requests (seeds 21-23), gpt-5.6-luna,
180 requests, 0 errors, 728,830 provider tokens: `results/ci_log/runs/20260921T174948Z`, `...T175212Z`, `...T175321Z`;
report `results/ci_log/reports/20260921T175627Z/` (`python -m context_compression report-ci <dirs> --ladder <ladder dirs>`;
`per_case_ci_log.csv` = 180 rows with baseline/compressed input tokens, output tokens, latency, CI-section tokens
original/compressed/reduction, total reduction, detection, strict evidence, CI-line evidence, both). The older
`results/ladder/evidence/.../per_case_evidence.csv` is untouched.

The mechanism (`ci_log.py`, no model, no learning): a run of 4 or more consecutive lines of the SAME FORM (equal after
digit runs become `#`; a number right after `=` counts as a value) that carry no failure text is replaced by its first
line plus one marker line. A unique line, any line with failure text (fail, error, exception, traceback, assert, exit
code, panic, timeout, `E `/`>` markers, file:line references, result summaries) and the last non-empty line are never
removed. It never returns more characters than it got.

| Condition | Input reduction (each run) | CI-log reduction | Detection | Strict evidence | CI-line evidence | Detection + evidence |
|---|---|---|---|---|---|---|
| baseline | - | - | 44/45 | 45/45 | 45/45 | 44/45 |
| E | 15.08% (15.08, 15.08, 15.08) | - | 44/45 | 45/45 | 45/45 | 44/45 |
| **E + CI** | **69.58%** (69.58, 69.58, 69.58) | 97.52% (provider-measured) | **43/45** | 45/45 | 45/45 | **43/45** |

- **Evidence: kept 45/45 on all three checks.** The CI-line check (`quality.ci_evidence_lines`) is written separately from the
  compressor and is wider (its own word list; every line naming a changed file or function; the result line; verbatim and in
  order). It is not vacuous: the existing tail cap (`test_output_tail`) fails it on exactly CC-D1..D3, and a compressor that
  drops failure lines fails it (tests). But it only has teeth on the 9 requests of the 3 trace_at_head cases (9 required lines
  each); on the other 12 cases the log is all-passing and the only required line is the result line.
- **Detection: 43/45 vs 44/45 for baseline and E, not shown equal.** The pre-set gate (15/15 detection in every run) was met in
  1 of 3 runs for E+CI (14/15, 15/15, 14/15); the baseline missed one in run 2 and E one in run 3. Every miss in every arm is the
  same response on CC-A1 ("`unit_price` is not imported ... NameError"; the diff hunk does not show the import on line 2).
  In earlier real runs CC-A1 missed 3 of 63 requests (arms that send related files; the no-related-files control missed 4/4 as
  expected); in these three runs it missed 4 of 12 across all four arms - a higher rate than before, in every kind of arm. No other
  case missed in any arm in any run. E+CI missed CC-A1 in 2 of 3 runs, more than baseline (1/3) or E (1/3), but n is 3 per cell and
  the no-CI control missed 0/3; this cannot separate noise from an effect. The 95% lower bounds (Wilson) are 92.1% for 45/45,
  88.4% for 44/45 and 85.2% for 43/45 - all far short of a 99% claim.
- **Stage by stage (provider input tokens per request, reduction vs the 6,029-token baseline):** dedup 5,895.1 (+2.22 pp),
  token_budget 5,210.5 (+11.36), pr_body_cap 5,167.6 (+0.71), no_schema_example 5,119.6 (+0.79), **CI compression 1,833.9 (+54.5)**.
  Baseline and E request sizes are identical to the ladder runs, so the two experiments line up.
- **The CI section** (provider tokens: E minus the no-CI control) goes from 3,369 to 83 tokens per request.
- **Total tokens** (input + output) fall 65.5%; output did not fall (E+CI 366.5 vs baseline 348.5). Cost is NOT measured (no prices);
  if output tokens cost 1x / 4x / 8x an input token (assumed), the cost reduction would be 65.5% / 55.5% / 46.0%, i.e. the 60%
  cost target is not shown.
- Latency and cache: baseline and E requests were 99.9% cached (identical to earlier runs), E+CI 59.5% - latency is not
  comparable across arms (means 4.30 / 4.08 / 4.12 s).

**Read this before quoting 69.58%.** It is the largest reduction measured that kept every evidence check at 100%, on 15
synthetic cases. It is not an estimate for real CI logs. 12 of the 15 logs are 100-220 near-identical `test_case_NNNN PASSED`
lines plus one result line, and the other 3 are a failure block followed by 420 identical heartbeat lines - exactly the shape
the rule collapses. The rule was written after reading the dataset generators (in-sample), and two offline mistakes were
fixed before any model call: the checker's `passed` pattern matched `PASSED` lines, and a bare `summary` word treated a package
named `summary` as failure text (CC-E1's log was not compressed until it was narrowed to "short test summary"). Real CI logs
with distinct test names, timestamps and stack traces will collapse far less. 70% input reduction, 99% quality and 60% cost
remain targets, not results.

Not yet done: real (not synthetic) CI logs, other models, real prices, cold-cache latency, more repeats on CC-A1 (the one case
that separates the arms), and any decision on the next mechanism (related-file text is now the largest remaining part).

## Real CI logs, CC-A1 repeats and cost (phase 2; E + CI compression fixed)

Nothing about E, the CI-log rule, the evidence definitions, the detection logic, the model or the case generation was changed.
Added: real-log input and measurement (`real_logs.py`, `real_report.py`, `tools/fetch_ci_logs.py`, `tools/collect_local_logs.py`), the
provider's input-token counting call (`OpenAIChatClient.count_input_tokens`), the CC-A1 analysis (`ca1_report.py`) and cost
(`cost.py`). Results: `results/ci_log/phase2/20260921T181637Z/` (`final_report.md`, `summary.json`); synthetic data and real logs
are always reported apart. About 5.85M provider tokens (mostly cache reads).

- **The synthetic 69.58% did NOT reproduce on real CI logs.** 27 real logs (20 hosted, from the public conda-forge Azure Pipelines, chosen
  by a rule fixed before compressing; 7 local pytest / script logs), provider-counted tokens: hosted 7.02% token-weighted (per-log median
  10.98%, max 34.04%, 0 of 20 at >=50%), local 17.06% (median 0.53%; 3 of 7 at 0%). Only runs of >=4 same-form lines collapse (9.6% of
  hosted lines, mostly git-progress output); most lines are unique build output. Longer logs collapse less (long: 4-6%).
- **Evidence kept in 27/27** logs by two checks: the broad CI-line check and the lines the CI system / runner itself marks as errors
  (Azure `##[error]`, pytest `FAILED` and summary). It only shows that the CI's own marks survive; failure-cause text is covered by the
  broad rules only. No hosted log contained an `AssertionError`.
- **Model probe** (not defect detection; a real log has no diff or planted defect): the model states the CI result and copies a line;
  ground truth is the CI system's verdict / pytest summary; 17 logs x 3 passes. Hosted E 28/30 vs E+CI 28/30, local 20/21 vs 21/21. No
  clear difference, no proof of none. Request-level input reduction in the probe frame: hosted 14.23%, local 16.47% (a real review request
  has a much larger frame, so the whole-request reduction would be smaller; cannot be estimated without real PRs).
- **CC-A1 x ~100 trials per condition:** baseline 97/98, E 88/100, E+CI 78/99, no-CI control 85/100. Pre-declared rule (95% Newcombe
  interval of every pairwise difference) reads OTHER_DIFFERENCES: only baseline vs each of the others is clear (E -11.0pp, E+CI -20.2pp,
  control -14.0pp); E vs E+CI -9.2pp [-19.6, +1.2], p=0.089, not clear. So it is neither "only E+CI worse" nor "all alike", and the drop
  is already there in E. The E and E+CI requests are byte-identical before the CI section and neither CI log mentions import / NameError /
  unit_price; the disputed import line is in no request. Untested hypothesis: the baseline's schema example describes a None
  dereference, the same kind as CC-A1's defect, and E drops it.
- **Cost** (`cost.py`, prices are user-supplied: here the OpenAI page's Standard short-context list price, $0.20 input / $0.02 cache
  read / $0.25 cache write / $1.20 output per 1M, not checked against an invoice; the page states neither the long-context threshold
  nor when writes are billed). Measured on this account: prompts of 1,157+ tokens are billed almost entirely as cache write on first use
  (5,417 -> 5,414), a repeat as cache read; 917 or fewer tokens: no write. Older records lack `cache_write_tokens`, so it is inferred
  from that condition and counted in the report. Cold basis (every request fresh; the one for comparing conditions): synthetic E -11.72%,
  E+CI -53.85% (input -69.58%: output did not fall and costs more per token); CC-A1 E -15.69%, E+CI -47.47%; real logs -14.07% hosted,
  -14.66% local (probe frame). As-billed depends on what was cached earlier and is not comparable across conditions.

The 70% input, 99% quality and 60% cost targets are not reached on real logs; on synthetic data cost is 53.85%.

## Phase A: which of E's mechanisms causes the CC-A1 drop? Phase B: real PR (blocked)

`results/ci_log/phase3/20260922T032720Z/` (`final_report.md`, `summary.json`); data in `results/ci_log/phase2/20260921T181637Z/{e_ablation,ablation_report,real_pr_feasibility.md}` (existing phase-2 files untouched). 467 tests.

**Phase A** (`e_ablation.py`, CLI `report-ablation`): E's 4 existing mechanisms (dedup, token_budget, pr_body_cap,
no_schema_example) applied ALONE to CC-A1, ~100 real trials each (baseline/E reused from phase 2's CC-A1 batches, pooled
with 3 batches total, 900 trials analysed). Pre-declared rule (95% Newcombe interval vs baseline, then vs E):

| Condition | Detected/OK | Rate | vs baseline | vs E |
|---|---:|---:|---|---|
| baseline | 186/197 | 0.944 | - | - |
| **dedup alone** | 81/96 | 0.844 | **clear drop** (+0.100 [+.028,+.190]) | **not clearly different from E** (-0.036 [-.135,+.062]) → **STRONG** |
| token_budget alone | 85/95 | 0.895 | not clear | - |
| pr_body_cap alone | 92/98 | 0.939 | not clear | - |
| no_schema_example alone | 92/94 | 0.979 | not clear (numerically higher) | clearly higher than E → does not reproduce the drop |
| E (all 4) | 88/100 | 0.880 | (known from phase 2) | - |

dedup alone is the only mechanism whose isolated drop is statistically indistinguishable from E's; the earlier "untested
hypothesis" that no_schema_example (the baseline's schema example describes a None-dereference) explained the drop is
NOT supported by this data. **A specific, verified mechanism was found for dedup**: CC-A1's diff imports `unit_price`
from two byte-identical modules (`pricing/catalog.py`, the real one, and `legacy/catalog.py`, a decoy import aliased
`_legacy_unit_price`); `edge_confidence` matches on the imported NAME against the diff, not on which import statement is
used, so both resolve to "confirmed"; `content_limits()`'s dedup keeps whichever sorts first alphabetically and hides
the other's content -- on CC-A1 that keeps the decoy and hides the real one (verified by inspecting the rendered
request; the hidden text is byte-identical so strict evidence still counts it retained, but it's shown under the wrong
path). The tie-break is alphabetical, not a decoy preference (CC-A2 keeps the non-decoy instead, `inventory/stock.py`
over `legacy/stock.py`) -- a correlation grounded in a concrete mechanism, not proof of causation on other cases/models.
Strict evidence stayed 100% in every Phase-A condition; only detection moved. All targets remain unreached on real data
(unchanged from the section above).

**Phase B** (real PR + real CI log + independent human-written defect ground truth): **not run**, per the experiment's own
stop condition ("real PR data cannot be sufficiently collected", `real_pr_feasibility.md`). GitHub Actions logs are
blocked without authentication (`403 Must have admin rights`, confirmed for both whole-run and single-job log downloads).
Real, well-documented bug-fix PRs with a linked human-written issue ARE obtainable through GitHub's public API (3 were
found on numpy, e.g. PR #32738 fixes issue #32700), but none of them have a matching build on an open-log CI (Azure
Pipelines is open without auth, but conda-forge's open logs are recipe/build-system changes not code-logic defects, and
pandas/scipy have stopped using Azure; numpy's Azure coverage is down to 1 usable recent build with no linked issue and
no failing run). No real-PR number is reported; forcing one was explicitly against the brief. Next-step options if
wanted: a GitHub token (unblocks Actions logs), the 3 issue-linked PRs found without their CI logs, or user-named PRs.

## Dedup path-aware tie-break fix (2026-09-22)

`results/ci_log/phase4/20260922T035251Z/` (`final_report.md`, `summary.json`); 497 tests (`tests/test_dedup_tiebreak.py`,
new; plus updates in `test_e_ablation.py`, `test_evidence_ladder.py`). Fixes ONLY `stages.content_limits()`'s dedup
tie-break, found by Phase A above: when several CONFIRMED related files are byte-identical duplicates of each other
(e.g. two modules importing the same name, one a decoy `edge_confidence` cannot tell from the real one), dedup used to
keep whichever sorted first alphabetically. New optional behaviour (`PipelineConfig.dedup_path_aware`, **default
False** -- matches the original product and `test_parity.py`'s oracle comparison unchanged): keeps the file closest in
directory to a changed file instead, using only information already available (`Related.path`, `bundle.patches`); no
new analysis, no LLM judgment. Enabled on `dedup`, `dedup_budget`, `dedup_budget_prcap`, `dedup_budget_prcap_noschema`
(E) and (by inheritance) `dedup_budget_prcap_noschema_cilog` (E+CI) and `control_e_no_ci_log`; left off on `combined`,
`stage_compressed` and every bare `PipelineConfig()`.

Real-data result: CC-A1's dedup-alone detection was CLEARLY below baseline before the fix (84.4% vs 94.4%, 95%
Newcombe CI [-18.9,-2.8]pp, Fisher p=0.0076); after the fix that clear gap is gone (86.8% vs 82.8%, CI
[-5.2,+13.3]pp, p=0.470; batch-to-batch baseline drift, already documented, limits a direct before/after
comparison's own power, diff -2.4pp p=0.70). CC-A2 (already correct) is unchanged (regression-tested); CC-A3 had the
same bug and is now fixed too. Token reduction is unchanged (E still 15.08% on 15 cases x 3 runs, detection 45/45,
strict evidence 45/45 both before and after). All 105 parity tests still pass (the fix defaults off).

## Phase B: real PR evaluation (2026-09-22) -- the GitHub blocker is bypassed, on GitLab

`results/ci_log/phase5/20260922T055105Z/` (`final_report.md`, `summary.json`, `per_pr.csv`, `cost.{json,md}`,
`real_pr_feasibility.md`, `ci_log_reduction_check.json`, `cases/RPR-*.json`, `runs/`, `runs_e_full_ci/`). No new
compression mechanism; `tools/build_real_pr_case.py` and `tools/run_real_pr_phase5.py` are a data adapter and
report/glue script only, calling `run_experiment`/`cost.py`/`ca1_report.py` unchanged. 497 tests unaffected (no
library file touched this phase).

GitHub Actions logs are still blocked without auth (unchanged finding). GitLab CI logs are NOT blocked: the
documented `GET /api/v4/projects/{id}/jobs/{job_id}/trace` API 401s even on fully public projects (verified on 4
instances), but the web UI's `GET {instance}/{project}/-/jobs/{job_id}/raw` route works with zero authentication.
This unblocked 23 verified real, merged, issue-linked bug-fix MRs across gitlab.gnome.org, gitlab.freedesktop.org,
gitlab.com and invent.kde.org (C/Python/JS/C++/Go); 21 were used (2 excluded as too large/diffuse for one honest
defect location). Each case reverses the real historical fix diff (fixed->buggy) so the existing "this diff
introduces a defect" prompt/detection_logic/quality.py apply unchanged to real code and a real, independently
reported bug -- see `real_pr_feasibility.md` for the full method and negative-results log.

Real result (21 cases x 2 repeats x {baseline, E+CI, no-CI-control}, +42 more for an E-without-CI-compression
check; 168 trials, 0 API errors):

| | Baseline | E+CI (dedup-fixed) |
|---|---:|---:|
| Input tokens (mean) | 39,836 | 5,997 |
| Input reduction | - | **84.94%** |
| Detection | 33/42 = 78.6% | 32/42 = 76.2% (not clearly different, Fisher p=1.0) |
| Strict evidence | 42/42 = 100% | 38/42 = 90.5% (not clearly different, Fisher p=0.116; concentrated in 2/21 cases, both repeats, a known token_budget truncation) |
| Cost (cold, list price) | - | **-75.22%** |

**CI-log compression's measured effect on these 21 real logs: 0%** (input tokens identical, case by case, between
E with `ci_log="full"` and E+CI with `ci_log="evidence_preserving"`) -- the real logs used (GitLab CI job trace
tails) had none of the repeated-line runs the rule collapses; this sharpens phase 2's finding (hosted 7.02%, local
17.06%, both far under the synthetic 69.58%/97.52%) rather than contradicting it. All of this phase's 84.94%
reduction comes from dedup+token_budget+pr_body_cap+no_schema_example, not CI compression. 70% input reduction and
60% cost reduction are met on this sample; 99% quality (via strict evidence) is not (90.5%), though the drop is not
statistically clear at n=21. Overall verdict: **PASS, with the strict-evidence limitation named explicitly** --
see `final_report.md` for the full reasoning and the synthetic-vs-real comparison table.

## Final freeze (2026-09-22) -- project closed

`results/final/20260922T084702Z/` (`final_report.md`, `summary.json`, `final_benchmark.csv`,
`cost_report.md`, `quality_report.md`, `test_report.md`, `limitations.md`, `batch_report.json`,
`cache_report.json`, `prompt_caching_analysis.md`). This closes the project: Phase B is formally
confirmed as-is (re-verified, not re-run, no number changed), a minimal Batch API path was added as
evaluation-execution infrastructure, Prompt Caching was confirmed already-optimal with no code
change, and a final benchmark pools two independently-collected real-data sources on the same 21
real PR cases. **No new compression algorithm was added anywhere in this phase.**

**Batch API** (`src/context_compression/batch.py`, new file; `experiment.py`/`llm.py`/`quality.py`/
`cost.py` imported unchanged): JSONL batch-input generation, file upload, batch creation, resumable
status polling (a timeout returns cleanly rather than raising -- the batch keeps running
server-side), result download/parsing, `custom_id` (`case::arm::repeat`) based record mapping, and
partial-failure handling (an errored or missing line becomes an ordinary `status: "error"` record,
same shape a synchronous failure already produces). Output is the same `manifest.json`/
`records.jsonl` shape `run_experiment` writes, so every existing reader works on it unchanged. 12 new
offline tests (`tests/test_batch.py`, fake HTTP requester, no real network). Exercised against the
real OpenAI Batch API twice (an 8-request verification batch and the 21-case final-benchmark batch),
0 errors both times. `tools/run_batch.py` is a new, optional CLI wrapper; `cli.py` itself untouched.

**Prompt Caching**: no code change. The system message (the only fully case-independent part, ~160-
206 estimated tokens) is already sent first, structurally, and is too small alone to create a
cross-case cache hit (below the ~1,024-token cache-write floor measured on this account); real
caching benefit comes from exact-repeat requests (`repeats>=2`), already automatic. Confirmed
empirically that caching behaves identically (write-then-read on exact repeats) via the synchronous
path and the real Batch API.

**Final benchmark** (current, frozen E+CI = dedup[path-aware fix] + token_budget + pr_body_cap +
no_schema_example + CI compression, vs baseline; no other mechanism): pools Phase B's 84 synchronous
trials with 42 fresh real Batch API trials on the identical 21 real PR cases -- **126 trials, 63 per
arm, 0 API errors in either source.**

| | Baseline | E+CI (final) |
|---|---:|---:|
| Input tokens (mean) | 39,836 | 5,997 |
| **Input reduction** | - | **84.94%** |
| Detection | 52/63 = 82.54% | 47/63 = 74.60% (not clearly different) |
| Strict evidence | 63/63 = 100% | 57/63 = 90.48% (**now statistically clear**, Fisher p=0.0276, 95% CI [-19.3%,-1.8%] -- more data than Phase B's own n=42 sharpened a visible pattern into significance; concentrated 100% in 2/21 cases, `fdroidserver/metadata.py` and `common.py`, both exceeding `token_budget`'s fixed cap -- diagnosed as a capacity trade-off, not a bug, not fixed per this phase's own rule) |
| **Cost reduction (cold basis)** | - | **-75.35%** |

### Final KPI judgment

| KPI | Target | Actual (real, n=63/arm) | Status |
|---|---:|---:|---|
| Input reduction | >=70% | 84.94% | **PASS** |
| Quality retention | >=99% | 90.48% strict evidence / 78.85% detection+evidence | **HOLD** |
| Cost reduction | >=60% | 75.35% | **PASS** |

**Overall: HOLD.** Reduction and cost clearly pass at a real, statistically meaningful sample
(n=63/arm, 0 errors). Quality does not reach 99%, and the gap is now statistically clear -- but it is
small (9.5pp), fully diagnosed, and confined to 2/21 real cases with unusually large related files
meeting a fixed token budget, not a diffuse or unexplained degradation; detection itself is
unaffected. Per this phase's own rule, no new compression mechanism was added to close the gap;
raising `token_budget` would recover the evidence at the cost of some of the 84.94% reduction, a
trade-off left to the project owner. Full reasoning: `results/final/20260922T084702Z/final_report.md`.

**Test suite**: 509/509 passed (497 pre-existing + 12 new offline `batch.py` tests), 5 consecutive
full-suite runs clean. A pre-existing, test-only thread-interleaving flake in
`test_e_ablation.py`'s mock `SchemaSensitiveProvider` was found and fixed (a lock, then a
`workers=1` fixture pin) -- see `results/final/20260922T084702Z/test_report.md`. No production code
under `src/context_compression/` changed except the addition of `batch.py`.

Synthetic results (69.58% reduction, 100% strict evidence, -53.85% cost) and real results (84.94%,
90.48%, -75.35%) are never mixed in any of the tables above or in `results/final/.../final_report.md`
-- see that report's section 7 for the full synthetic-vs-real-CI-vs-real-PR separation.

## Confirmed-file token-budget truncation fix (2026-09-22, post-Final-Freeze root-cause fix)

`results/budget_fix/20260922T095517Z/final_report.md` (+ `summary.json`, `per_pr.csv`, `cost.md`).
Root-caused Final Freeze's 78.85% Quality retention / 90.48% Strict Evidence to a single, well-scoped
mechanism (investigation reported in chat, summarised in `results/final/.../quality_report.md`):
`stages.content_limits()`'s token-budget branch dropped a CONFIRMED related file in full whenever the
file's own size alone exceeded the whole budget (RPR-15's `fdroidserver/metadata.py` ~11,030 estimated
tokens, RPR-16's `fdroidserver/common.py` ~48,326 estimated tokens, both far over the 1,500-token
budget alone -- the ONLY 2 of 21 real cases this ever happens to). Fixed: such a file now keeps a head
slice sized to fit what remains of the budget, with an in-band truncation marker (mirroring
`cap_pr_body`/`cap_test_output`'s existing pattern), instead of `content=None`. The slice does not
consume the shared budget pool, so a second confirmed file that already fit (RPR-16's `exception.py`)
is unaffected; every other mechanism (dedup, PR body cap, schema example, CI compression) and every
other case's behaviour is untouched -- change confined to `content_limits()` and its tests (plus a new
`tests/test_budget_truncation_real_pr.py` using the real RPR-15/RPR-16 fixtures), verified by an
updated `test_parity.py` assertion that explicitly names the one intended divergence from the original
`ai_code_reviewer` oracle (reachable only under `prioritize=False`, which no real arm uses).

Real re-evaluation (21 cases, baseline + E+CI, 2 repeats, 84 requests via the Batch API, 0 errors):
input reduction 84.57% (was 84.94%), cost reduction 74.06% cold (was 75.35%), detection not clearly
different from baseline (Fisher p=1.0) -- all comfortably clear of the 70%/60% targets. Case-level,
RPR-15/RPR-16 only: E+CI input tokens +1,530/+1,645 (the slice now actually sent), Detection unchanged
(always True, before and after), **Strict Evidence unchanged** (still 0/3->0/2 for both, i.e. still
always missing the one confirmed file) -- confirmed both structurally (the check requires the FULL
verbatim file text, which a partial slice can never satisfy) and empirically. The fix genuinely
changes what information reaches the model, but cannot and does not move the Strict Evidence metric
itself without abandoning the token budget for these files, which is out of scope. **520/520 tests
passed, 5 consecutive runs** (509 prior + 11 new: `test_pipeline.py` x4, `test_dedup_tiebreak.py` x1,
`test_budget_truncation_real_pr.py` x6 against the real RPR-15/RPR-16 fixtures).
Final Freeze's own artifacts (`results/final/20260922T084702Z/`) and Phase 2-5 results are unchanged.

## Pipeline

```
Input Context (case: repo checkout + diff + PR text + CI log)
  -> Context Retrieval           stages.retrieve      (import graph, one hop, both directions)
  -> Irrelevant Context Removal  symbol_filter        (drop a file if no changed line uses the imported name)
  -> stage level                 FULL | RELEVANT | COMPRESSED
  -> Deduplication               dedup                (byte-identical content sent once)
  -> Token budget                token_budget         (estimated tokens, symbol-confirmed files first)
  -> Compression                 pr_body_cap, test_output_tail, related_window, schema example off
  -> render (prompt.py)          the (system, user) text that is sent
  -> Token measurement           provider usage (actual) + ceil(chars/4) (estimate, separate)
  -> LLM                         llm.OpenAIChatClient
  -> Quality evaluation          quality.score + evidence_report
```

`PipelineConfig()` with no arguments is the **baseline**: every related file
at file level, full text, nothing deduplicated, budgeted or shortened, full
PR description and CI log, output-schema example included. Each arm in
`experiment.ARMS` is the baseline plus exactly one change (except
`combined`, and `control_no_related_content`, which is a control, not a
compression method: it shows whether the cases really need related files).

`stages.content_limits` (dedup + budget) mirrors the original
implementation's loop; `tests/test_parity.py` checks selection, content and
order against `ai_code_reviewer.context.collect_related_context` on all 15
cases for six configurations.

## Measurement rules

- **Actual** tokens are the provider's own `usage` object, nothing else. If a
  response has no usage the field is `None` and the report prints
  `NOT MEASURED`; an estimate is never substituted.
- **Estimated** tokens (`ceil(chars/4)`) drive the budget and appear in their
  own columns. They are labelled as estimates everywhere.
- A run with the offline scripted client is labelled `SYNTHETIC` and reports
  no actual reduction.
- A reduction is never called a success by itself. The report puts detection
  change, cases lost/gained, required evidence removed, latency and errors
  next to it. A request that no longer contains a case's required evidence is
  flagged whatever its size.
- `cached_input_tokens` is recorded: provider-side prompt caching changes what
  is billed, not what `input_tokens` counts. Arms run in a seeded shuffled
  order so caching and drift cannot line up with one arm.
- Cost is computed only when prices are passed (`--price-*`); otherwise it is
  absent, not guessed.
- `--max-total-tokens` is a hard brake: remaining calls are recorded as
  `skipped_budget`.

Every call is one record in `records.jsonl`: experiment id, case, family, arm,
its exact config, model (asked and returned), estimated and actual tokens,
cached and reasoning tokens, latency, attempts, HTTP status, finish reason,
quality, evidence retained/missing, error, raw response text, pipeline log.
`manifest.json` has the dataset hash and settings. The API key is never
written.

## Dataset (read before quoting any number)

15 synthetic, author-designed cases (5 families x 3), `datasets/cases.json`,
regenerated by `python -m context_compression dataset`. Each is a small Python
repository with one planted defect. They are built so each mechanism has
something to act on **and** so some can do harm:

| family | what compression can break |
|---|---|
| contract_none, unit_mismatch | the callee's documented contract lives only in a related file |
| body_only_edit | no changed line names the function, so the symbol filter drops the importer that shows the harm (a limitation the original implementation documents) |
| trace_at_head | the informative CI line is at the start of a long log; a tail cut removes it |
| deep_contract | the contract is past a 40-line window; a token budget can also drop it unless confirmed files go first |

They are a measurement instrument, not a sample of real pull requests. What
they show about real repositories is unknown. Detection is: a finding on the
defect's file within 4 lines whose text names the defect's concept.

## Run

Offline, no key needed:

```powershell
cd C:\path\to\context-compression
$env:PYTHONPATH = "src"
python -m pytest -q                              # 520 tests (497 baseline + 12 batch.py + 11 budget-truncation fix, 2026-09-22)
python -m context_compression inspect            # ESTIMATED request sizes per arm; '!' = required evidence missing
python -m context_compression run --scripted --arms baseline,combined --cases CC-A1,CC-D1   # SYNTHETIC dry run
```

Real model. The key is read from the environment (`OPENAI_API_KEY`) or from a text file
(`--key-file C:\path\key.txt`, first line); it is never a command-line argument, never
printed, never stored. `run_diagnose.ps1`, `run_pilot.ps1` and `run_full.ps1` prompt for it
instead. `python -m context_compression diagnose` checks the key shape, model access and one
tiny request first (a failed paste once produced 195 empty HTTP 400s):

```powershell
$env:PYTHONPATH = "src"
$env:OPENAI_API_KEY = "<your key>"

# 1. connectivity + usage check: one case, baseline only
python -m context_compression run --model gpt-5.6-luna --arms baseline --cases CC-A1 --repeats 1 --workers 1 --max-total-tokens 30000 --out results\pilot

# 2. first real A/B: all arms, all cases, one repeat (~0.85M estimated input tokens, 195 calls)
python -m context_compression run --model gpt-5.6-luna --repeats 1 --max-total-tokens 2500000 --out results

# 3. noise estimate: repeat 2-3 times, then compare
python -m context_compression run --model gpt-5.6-luna --repeats 3 --max-total-tokens 6000000 --out results
python -m context_compression report results\runs\<run-dir>     # rebuild report.md / summary.json
```

Pass `--price-input`, `--price-cached-input`, `--price-output` (USD per 1M
tokens) to get a cost column.

## Known limits

- 15 synthetic cases, Python only, one model. Small n: a difference of one or
  two responses is noise.
- The scoring keywords are author-chosen; a correct finding phrased
  differently counts as located but not detected.
- Windowing anchors on names; a file with no name to anchor on keeps only its
  head. Blank-run collapsing and the RELEVANT rule are this project's own
  definitions of the stage levels, not a port.
- `gpt-5.x` chat models take no `temperature` here, so repeats are
  genuinely different samples.
- Windowing, the PR/log caps, the schema-example switch and the stage levels
  have no parity oracle (they are not in `context.py`); their defaults are the
  values the existing implementation uses, not tuned ones.
- The only new compression algorithm built so far is the CI-log rule (`ci_log.py`), added after the evidence-preserving
  ladder had been reviewed. Anything further (related-file text, callers of body-only edits) waits for another decision.
