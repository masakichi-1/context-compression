=== CC-A1 repeated trials: sampling noise or CI-compression effect? ===

2 batch(es); every trial is an independent call of the same request. Provider-reported usage.

| Condition | Trials (ok) | Detected | Detection rate | 95% interval | Misses that claim a missing import | Strict evidence | CI-line evidence |
|---|---:|---:|---:|---|---:|---:|---:|
| baseline | 100 (98) | 97 | 0.9898 | [0.9444, 0.9982] | 1/1 | 98/98 | 98/98 |
| E | 100 (100) | 88 | 0.88 | [0.8019, 0.93] | 12/12 | 100/100 | 100/100 |
| E + CI compression | 100 (99) | 78 | 0.7879 | [0.6974, 0.8569] | 21/21 | 99/99 | 99/99 |
| control (E, no CI output) | 100 (100) | 85 | 0.85 | [0.7672, 0.9069] | 15/15 | 0/100 | 0/100 |

Trials that did not complete (an API error, or skipped by the token brake; excluded from the rates): baseline 2, E 0, E + CI compression 1, control (E, no CI output) 0.

## Pairwise differences in detection rate (first minus second), 95% Newcombe interval, Fisher exact p

| Pair | Difference | 95% interval | Fisher p | Clearly different |
|---|---:|---|---:|---|
| baseline vs E | +0.110 | [+0.042, +0.188] | 0.0025 | YES |
| baseline vs E + CI compression | +0.202 | [+0.119, +0.293] | 0.0 | YES |
| baseline vs control (E, no CI output) | +0.140 | [+0.067, +0.223] | 0.0003 | YES |
| E vs E + CI compression | +0.092 | [-0.012, +0.196] | 0.0892 | no |
| E vs control (E, no CI output) | +0.030 | [-0.067, +0.127] | 0.6796 | no |
| E + CI compression vs control (E, no CI output) | -0.062 | [-0.169, +0.046] | 0.2745 | no |

## Reading (rule fixed before looking): OTHER_DIFFERENCES

Some pair differs clearly, but not only pairs that contain E + CI: baseline vs E; baseline vs E + CI compression; baseline vs control (E, no CI output). A difference that also separates conditions without the CI compression cannot be attributed to it.

This describes these trials on this one case. It is not a causal claim and not an estimate for other cases.

## Latency and tokens (per trial, mean / median)

| Condition | Input tokens (distinct values) | Output tokens | Latency s | Cached share |
|---|---|---:|---:|---:|
| baseline | 7139.0 (7139) | 782.7 | 7.768 / 6.317 | 1.0 |
| E | 5892.0 (5892) | 686.3 | 6.889 / 6.085 | 0.999 |
| E + CI compression | 2413.0 (2413) | 689.6 | 6.848 / 6.005 | 0.999 |
| control (E, no CI output) | 2350.0 (2350) | 664.8 | 6.757 / 6.266 | 0.999 |

Input tokens are identical in every trial of a condition (the request is identical); the cached share is high because the same request was repeated, so latency and as-billed cost from these trials are not comparable across conditions.

## What the CI compression changes in CC-A1's request

- Everything before the '## CI test output' section is byte-identical in the E and E + CI requests: True.
- Occurrences in the whole request, E vs E + CI: 'import' 8 vs 8, 'NameError' 0 vs 0, 'unit_price' 4 vs 4, 'catalog' 6 vs 6, 'None' 2 vs 2.
- Occurrences inside the CI section only, E vs E + CI: 'import' 0 vs 0, 'NameError' 0 vs 0, 'unit_price' 0 vs 0, 'None' 0 vs 0, 'Error' 0 vs 0, 'error' 0 vs 0.
- CI section: 224 lines vs 6 lines. The line `from pricing.catalog import unit_price` (line 2 of pricing/service.py) is visible in the request: False; pricing/service.py is shown as a related file: False. The CI log mentions no import, NameError or unit_price in either version: True.
