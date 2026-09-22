# Confirmed-file token-budget truncation fix (2026-09-22)

Post-Final-Freeze root-cause fix for the 78.85% Quality retention / 90.48% Strict Evidence finding
(`results/final/20260922T084702Z/`). Scope: `stages.content_limits()`'s token-budget branch only, plus
the minimum tests needed. No other compression mechanism touched. Final Freeze's own artifacts
(`results/final/20260922T084702Z/`) and Phase 2-5 results are unchanged.

## What changed

Before: a CONFIRMED related file whose own estimated size exceeded what remained of the token budget
was dropped in full (`content=None`), even though `prioritize` had already put it first. RPR-15
(`fdroidserver/metadata.py`, ~11,030 estimated tokens) and RPR-16 (`fdroidserver/common.py`, ~48,326
estimated tokens) both exceed the 1,500-token budget alone, so both were sent with zero content.

After: such a file keeps a head slice sized to fit exactly what remains, with an in-band truncation
marker appended to the kept text (mirroring `cap_pr_body`/`cap_test_output`'s existing pattern, since
`Related.note` is never rendered when `content` is not None). The slice does not consume the shared
budget pool, so a second confirmed file that already fit (e.g. RPR-16's `exception.py`) is unaffected.
Non-confirmed files, dedup, PR body cap, schema-example handling, and CI compression are all untouched.

## Files changed

| File | Change |
|---|---|
| `src/context_compression/stages.py` | `content_limits()`'s over-budget branch; new `_truncate_confirmed` helper and `_TRUNCATION_MARKER_RESERVE_CHARS` constant; docstring extended. ~55 lines added/changed. |
| `tests/test_pipeline.py` | 2 existing tests updated (their fixtures directly exercised the old all-or-nothing behaviour being replaced); 4 new tests added (within-budget unaffected, over-budget truncated not dropped, multi-file priority/order preserved, changed diff never touched). ~80 lines added/changed. |
| `tests/test_dedup_tiebreak.py` | 1 new interaction test (path-aware tie-break survives truncation of the kept file) + 1 import line. ~18 lines added. |
| `tests/test_parity.py` | Oracle-comparison assertion narrowed to precisely allow only this one documented divergence from the original `ai_code_reviewer` (reachable only under `prioritize=False`, which no real arm ever uses). ~15 lines changed. |
| `tests/test_budget_truncation_real_pr.py` | New file: 6 tests against the actual saved RPR-15/RPR-16 fixtures (not fully lost, budget respected, genuine partial slice, changed diff untouched, second confirmed file not starved). 106 lines. |
| `tools/analyse_budget_fix_run.py` | New file: reuses `run_real_pr_phase5.analyse`/`per_pr_csv_rows`/`cost.py` unchanged to report on this re-run. ~55 lines. |

No file under `src/context_compression/` other than `stages.py` was touched. No `results/final/` or
`results/ci_log/` file was modified.

## Test results

- `tests/test_pipeline.py` + `tests/test_dedup_tiebreak.py`: 49/49 passed.
- `tests/test_parity.py`: 105/105 passed (the one intended divergence is asserted explicitly, not
  silently permitted -- see the test's own comment).
- `tests/test_budget_truncation_real_pr.py` (RPR-15/RPR-16, real saved fixtures): 6/6 passed.
- Full suite: **520/520 passed**, 5 consecutive runs (509 prior + 11 new: 4 in `test_pipeline.py`, 1 in
  `test_dedup_tiebreak.py`, 6 in the new `test_budget_truncation_real_pr.py`).

## Real-data re-evaluation (post-fix)

21 real PR cases (`results/ci_log/phase5/20260922T055105Z/cases/`), baseline + E+CI
(`dedup_budget_prcap_noschema_cilog`), 2 repeats each = 84 requests via the real OpenAI Batch API
(`batch_6ab250af50808190b78ccdcf0708d041`), 0 errors, 0 missing. This is a FRESH, independent run (not
a re-analysis of old records) so it also carries its own baseline sampling noise -- see the case-level
comparison below for the reading that isolates the fix's actual effect from that noise.

### Aggregate (n=42/arm, this run only)

| | Baseline | E+CI |
|---|---:|---:|
| Input tokens (mean) | 39,836 | 6,148.5 |
| Input reduction | - | 84.57% |
| Detection | 32/42 = 76.19% | 33/42 = 78.57% (not clearly different, Fisher p=1.0) |
| Strict Evidence | 42/42 = 100% | 38/42 = 90.48% |
| Cost reduction (cold) | - | 74.06% |

### Case-level, RPR-15/RPR-16 only (the two cases this fix actually touches; the other 19 are provably
unaffected -- `content_limits` never engages its truncation branch for them, confirmed by exhaustive
scan in the investigation this fix is based on)

| Case | Metric | Pre-fix (Final Freeze) | Post-fix (this run) | Change |
|---|---|---:|---:|---|
| RPR-15 | E+CI input tokens (mean) | 7,646 | 9,176 | +1,530 (the confirmed-file slice now sent) |
| RPR-15 | local input reduction | 94.04% | 92.85% | -1.19pp |
| RPR-15 | E+CI Strict Evidence | 0/3 | 0/2 | **unchanged** (still always missing `metadata.py`) |
| RPR-15 | E+CI Detection | 3/3 | 2/2 | unchanged (always True, before and after) |
| RPR-16 | E+CI input tokens (mean) | 8,348 | 9,993 | +1,645 |
| RPR-16 | local input reduction | 94.03% | 92.86% | -1.17pp |
| RPR-16 | E+CI Strict Evidence | 0/3 | 0/2 | **unchanged** (still always missing `common.py`) |
| RPR-16 | E+CI Detection | 3/3 | 2/2 | unchanged (always True, before and after) |

Directly confirmed in the real request logs (`pipeline_log`) for both cases: `"1 confirmed file(s)
partially kept"` -- the fix genuinely engaged on real data, not just in unit tests.

## Reading these numbers (why Strict Evidence did not move, and why the "quality retention" ratio did)

**Strict Evidence is unchanged by design, not by an implementation gap.** `quality.strict_evidence_report`
requires the CONFIRMED file's FULL text to appear verbatim in the request (`text not in blob`, no partial
credit). A truncated head slice -- by definition, not the full file -- can never satisfy this check unless
the whole file fits the budget, which this fix deliberately does not attempt (it would mean abandoning the
token budget for these files, explicitly out of scope). This was predicted structurally before this
re-run and confirmed exactly by it: 0/3 -> 0/2 for both cases, i.e. still 100% missing every time, exactly
as before the fix. The fix changes WHAT information reaches the model (something real instead of nothing),
not whether the strict, all-or-nothing evidence check can pass.

**The naive aggregate "Detection AND Strict Evidence" ratio moved (65.08%/78.85% pre-fix pooled vs
69.05%/90.625% this run) mostly for a reason UNRELATED to this fix**: baseline itself (which
`content_limits`'s budget branch never touches, since baseline has no `token_budget`) scored lower in
this run's own baseline arm (76.19% vs the pre-fix pooled 82.54%) -- ordinary batch-to-batch detection
sampling noise, the same phenomenon this project has documented before (Phase A's CC-A1 baseline
drift). RPR-16's baseline specifically scored 0/2 detected in this run (vs a mix of True/False across
earlier runs), while RPR-16's E+CI scored 2/2 -- a result that looks like an improvement but is fully
explained by baseline variance, not by anything this fix changed in the E+CI request. The case-level
table above is the reading that isolates the fix's real, causal effect: unchanged Detection, unchanged
Strict Evidence, a small and expected input-token increase, confined to exactly the 2 cases the fix
targets.

## Targets

| KPI | Target | This run | Status |
|---|---:|---:|---|
| Detection not worse | no clear degradation | 78.57% vs 76.19% baseline, not clearly different (Fisher p=1.0) | met |
| Input reduction | >=70% | 84.57% | met |
| Cost reduction | >=60% | 74.06% cold | met |
| Strict Evidence | improve if possible | 90.48%, unchanged from pre-fix | **not moved** (structural reason above, not a bug) |
| Quality retention | improve if possible | 69.05% raw this run (not directly comparable to pre-fix pooled 78.85% -- see baseline-noise caveat) | inconclusive at this n; the deterministic Strict Evidence reading is the reliable one |

## What this fix did and did not do

- Did: stop silently sending zero content for a real, oversized, confirmed related file; keep the token
  budget itself fully in force (nothing sent without a bound); leave every other mechanism, every other
  case's behaviour, and the changed diff untouched; add regression coverage including the real RPR-15/16
  fixtures.
- Did not: move the Strict Evidence metric (cannot, by that metric's own full-verbatim definition,
  without abandoning the budget for these files -- not attempted, per this task's own scope); add a new
  compression mechanism, a second sub-budget, or any reordering logic; change any other arm's
  configuration; touch Final Freeze's or any prior phase's saved results.
