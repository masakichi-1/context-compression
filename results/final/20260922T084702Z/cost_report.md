# Final Cost Report

Pooled real-PR data: `results/ci_log/phase5/20260922T055105Z/runs` (synchronous API, 84 trials across
baseline+E+CI) + `results/final/benchmark_batch` (Batch API, 42 trials, this phase) = **126 trials,
63 per arm, 21 real cases, 0 API errors in either source.** `cost.py` reused unchanged.

### Final benchmark cost (pooled: phase5 sync 84 trials + this phase batch 42 trials, 21 real PR cases)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | 63 | 189 | 836493 | 1672986 | 65252 | 0 requests |
| E+CI (final pipeline) | 63 | 189 | 125881 | 251762 | 66234 | 0 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI
API pricing page, Standard tier, gpt-5.6-luna SHORT-context row, read 2026-09-22 (JST). **List
prices, NOT checked against this account's invoice** -- same price file reused from phase 2,
unchanged, per the "don't treat unconfirmed prices as fixed truth" rule.

**COLD basis (every request as a fresh one -- the basis for comparing baseline vs E+CI):**

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000000 | $0.000000 | $0.009959 | $0.001243 | $0.011202 | 0.0% |
| **E+CI (final pipeline)** | $0.000000 | $0.000000 | $0.001499 | $0.001262 | $0.002761 | **75.35%** |

**AS-BILLED basis (recorded cache reads; depends on what was sent earlier -- NOT for cross-condition comparison):**

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000001 | $0.000266 | $0.006639 | $0.001243 | $0.008148 | 0.0% |
| E+CI (final pipeline) | $0.000001 | $0.000040 | $0.000999 | $0.001262 | $0.002301 | 71.76% |

**Cost reduction: -75.35% (cold basis).** Consistent with Phase B's own standalone figure (-75.22%,
n=42/arm) -- the extra 21 real batch trials per arm did not move this number materially, as expected
since token counts are deterministic per request.

## Batch API pricing (list price; separate from the token-cost numbers above)

Confirmed on the OpenAI pricing page (2026-09-22): gpt-5.6-luna Batch input **$0.10**/output **$0.60**
per 1M tokens -- exactly 50% of the standard $0.20/$1.20. This is a REQUEST-EXECUTION discount, on
top of (not instead of) the compression-driven token reduction above: the same E+CI request that
already costs 75% less than baseline in tokens would cost roughly half again as much less if run via
Batch instead of the synchronous API, for workloads that can tolerate batch's asynchronous
completion window. Cached-input/cache-write batch rates are NOT stated on the pricing page and are
NOT assumed as confirmed here -- see `prices_gpt-5.6-luna_batch.json`'s source note (cache figures
there are marked explicitly as an unconfirmed analogy, not a verified rate) and `cache_report.json`.

## Synthetic cost (kept separate, unchanged from earlier phases)

| | Cold reduction vs baseline |
|---|---:|
| Synthetic E (no CI) | -11.72% |
| Synthetic E+CI | -53.85% |

Real data's -75.35% EXCEEDS both synthetic figures -- driven by real baselines being much larger
than the synthetic dataset's (see `final_report.md` / `results/ci_log/phase5/.../final_report.md`
for the full explanation), not by anything specific to cost measurement.

## Cost reduction vs the KPI cost targets

| Checkpoint | Cost target | Real result | Status |
|---|---:|---:|---|
| Phase 2 | >=30% | -75.35% | PASS |
| Phase 3 | >=50% | -75.35% | PASS |
| **Final** | **>=60%** | **-75.35%** | **PASS** |
