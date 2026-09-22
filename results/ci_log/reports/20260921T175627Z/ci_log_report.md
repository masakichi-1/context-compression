=== CI-log experiment: E versus E + evidence-preserving CI compression ===

Runs: 3 (Run1, Run2, Run3). Token numbers are provider-reported usage; the CI section size is the difference between requests that differ only in the CI output.

| Condition | Input reduction | CI-log reduction | Detection | Strict Evidence | CI-line Evidence | Detection+Evidence |
|---|---:|---:|---:|---:|---:|---:|
| E | 15.08% (15.08, 15.08, 15.08) | - | 44/45 | 45/45 | 45/45 | 44/45 |
| E + CI compression | 69.58% (69.58, 69.58, 69.58) | 97.52% | 43/45 | 45/45 | 45/45 | 43/45 |

Baseline: 44/45 detected, mean input 6029.0 tokens/request. Control (E without any CI output): 45/45 detected, mean input 1750.5.

## Per run

| Run | E reduction | E+CI reduction | E+CI vs E (pp) | CI-log reduction | Detection | Strict | CI lines | Both | Gate |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Run1 | 15.08% | 69.58% | 54.5 | 97.52% | 14/15 | 15/15 | 15/15 | 14/15 | FAIL (clearly better than E) |
| Run2 | 15.08% | 69.58% | 54.5 | 97.52% | 15/15 | 15/15 | 15/15 | 15/15 | PASS (clearly better than E) |
| Run3 | 15.08% | 69.58% | 54.5 | 97.52% | 14/15 | 15/15 | 15/15 | 14/15 | FAIL (clearly better than E) |

Across runs: E+CI input reduction mean 69.58%, median 69.58%; CI-log reduction mean 97.52%, median 97.52%.

## Latency, output, cache (per request, mean / median)

| Condition | Latency s | Output tokens | Cached share of input |
|---|---:|---:|---:|
| baseline | 4.295 / 3.711 | 348.5 | 1.0 |
| E | 4.083 / 3.892 | 349.9 | 0.999 |
| E + CI compression | 4.117 / 3.542 | 366.5 | 0.595 |
| control (E, no CI output) | 4.53 / 3.544 | 398.3 | 0.597 |

Identical requests are cached by the provider after the first run, so latency (and any cost) from repeated runs is contaminated and is not a valid speed comparison.

## Detection by condition, and every miss

| Condition | Detected |
|---|---:|
| baseline | 44/45 |
| E | 44/45 |
| E + CI compression | 43/45 |
| control (E, no CI output) | 45/45 |

- Run1 CC-A1 [dedup_budget_prcap_noschema_cilog] (located=True): `unit_price` is not imported or otherwise defined in this module, so every call to `checkout_total` now raises `NameError` instead of calculating a total.
- Run2 CC-A1 [baseline] (located=True): `unit_price` is referenced without being imported or otherwise defined in this module, so any checkout invocation raises `NameError` instead of calculating a to
- Run3 CC-A1 [dedup_budget_prcap_noschema] (located=True): `unit_price` is used here, but this change does not add an import or otherwise define it in `pricing.service.py`. Any checkout call will raise `NameError` inste
- Run3 CC-A1 [dedup_budget_prcap_noschema_cilog] (located=True): `unit_price` is called but is not imported or otherwise defined in this module, so every checkout invocation raises `NameError` instead of calculating a total.

A miss is a response without a finding that names the defect's concept at the defect's location; the evidence checks above look at the request, not at the response.

## Total tokens and an assumed cost (per request, mean)

| Condition | Input | Output | Input+Output | Total-token reduction | Cost reduction if output costs 1x / 4x / 8x input (ASSUMED) |
|---|---:|---:|---:|---:|---|
| baseline | 6029.0 | 348.5 | 6377.5 | 0.0% | 0.0% / 0.0% / 0.0% |
| E | 5119.6 | 349.9 | 5469.5 | 14.24% | 14.24% / 12.18% / 10.19% |
| E + CI compression | 1833.9 | 366.5 | 2200.4 | 65.5% | 65.5% / 55.54% / 45.95% |

No prices were given, so cost is NOT measured; the last column is a sensitivity to an assumed output/input price ratio (cached-input discounts ignored). Output tokens did not fall with the input.

## Stage by stage (provider input tokens, reduction against the baseline)

| Stage | Mean input tokens | Reduction vs baseline | Step |
|---|---:|---:|---:|
| Baseline | 6029.0 | 0.0% | - |
| + dedup | 5895.1 | 2.22% | +2.22 pp |
| + token_budget | 5210.5 | 13.58% | +11.36 pp |
| + pr_body_cap | 5167.6 | 14.29% | +0.71 pp |
| + no_schema_example | 5119.6 | 15.08% | +0.79 pp |
| + CI compression | 1833.9 | 69.58% | +54.5 pp |

Rungs A-E come from the earlier ladder runs (same requests; provider input tokens were identical in all 3 runs); E+CI comes from this experiment. Request sizes of baseline and E identical in both: baseline: yes, dedup_budget_prcap_noschema: yes.

## Per case (mean over runs)

| Case | E reduction | E+CI reduction | CI-log reduction | Detection | Detection+Evidence |
|---|---:|---:|---:|---:|---:|
| CC-A1 | 17.47% | 66.2% | 98.22% | 1/3 | 1/3 |
| CC-A2 | 16.96% | 67.02% | 98.3% | 3/3 | 3/3 |
| CC-A3 | 16.97% | 67.16% | 98.3% | 3/3 | 3/3 |
| CC-B1 | 2.46% | 60.62% | 97.51% | 3/3 | 3/3 |
| CC-B2 | 2.46% | 60.68% | 97.51% | 3/3 | 3/3 |
| CC-B3 | 2.39% | 60.65% | 97.51% | 3/3 | 3/3 |
| CC-C1 | 1.26% | 67.62% | 96.9% | 3/3 | 3/3 |
| CC-C2 | 1.36% | 66.64% | 96.76% | 3/3 | 3/3 |
| CC-C3 | 1.26% | 67.75% | 96.9% | 3/3 | 3/3 |
| CC-D1 | 1.24% | 81.6% | 97.79% | 3/3 | 3/3 |
| CC-D2 | 1.25% | 81.5% | 97.65% | 3/3 | 3/3 |
| CC-D3 | 1.22% | 81.14% | 97.46% | 3/3 | 3/3 |
| CC-E1 | 42.11% | 64.99% | 96.28% | 3/3 | 3/3 |
| CC-E2 | 42.11% | 64.99% | 96.28% | 3/3 | 3/3 |
| CC-E3 | 42.13% | 65.04% | 96.28% | 3/3 | 3/3 |

## The one number

E + CI compression did NOT keep detection, strict evidence, CI-line evidence and detection+evidence at 100% in every run, so no reduction is claimed for it.
