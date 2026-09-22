=== Phase A: which of E's mechanisms is associated with CC-A1's detection drop? ===

3 batch(es); every trial is an independent call of the same request on the ONE case CC-A1. Provider-reported usage. Rule fixed before looking (see the module docstring).

| Condition | Trials (ok) | Detected | Rate | 95% interval | Misses claiming missing import | Strict evidence |
|---|---:|---:|---:|---|---:|---:|
| baseline | 200 (197) | 186 | 0.9442 | [0.9028, 0.9685] | 11/11 | 197/197 |
| + dedup alone | 100 (96) | 81 | 0.8438 | [0.7581, 0.903] | 15/15 | 96/96 |
| + token_budget alone | 100 (95) | 85 | 0.8947 | [0.817, 0.9418] | 10/10 | 95/95 |
| + pr_body_cap alone | 100 (98) | 92 | 0.9388 | [0.8728, 0.9716] | 6/6 | 98/98 |
| + no_schema_example alone | 100 (94) | 92 | 0.9787 | [0.9257, 0.9941] | 2/2 | 94/94 |
| E (all four combined) | 100 (100) | 88 | 0.88 | [0.8019, 0.93] | 12/12 | 100/100 |

## Per-mechanism reading

| Mechanism | Reading | vs baseline (diff, 95% CI, clear?) | vs E (diff, 95% CI, clear?) |
|---|---|---|---|
| + dedup alone | **STRONG** | +0.100 [+0.028,+0.190] YES | -0.036 [-0.135,+0.062] no |
| + token_budget alone | **NOT_SHOWN_ALONE** | +0.049 [-0.013,+0.131] no | +0.015 [-0.078,+0.106] no |
| + pr_body_cap alone | **NOT_SHOWN_ALONE** | +0.005 [-0.047,+0.076] no | +0.059 [-0.024,+0.143] no |
| + no_schema_example alone | **NOT_SHOWN_ALONE** | -0.035 [-0.079,+0.024] no | +0.099 [+0.026,+0.178] YES |

STRONG = clearly lower than baseline alone, AND not clearly different from E (consistent with explaining most of the Baseline->E gap by itself). PARTIAL = clearly lower than baseline alone, but still clearly different from E (drops some, not all). NOT_SHOWN_ALONE = no clear drop from baseline with this mechanism alone. This design applies each mechanism alone, not in combinations of two or three, so it cannot separate an additive effect from an interaction between mechanisms; it also cannot prove causation -- only that a mechanism does or does not show an association in isolation, on this one case.

Mechanisms clearly lower than baseline alone: + dedup alone.
Mechanisms consistent with explaining most of the gap alone (STRONG): + dedup alone.

## What each mechanism changes in CC-A1's request (byte-level facts)

- + dedup alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -2378 chars).
  - dedup hides pricing/catalog.py (confirmed=True) and keeps legacy/catalog.py instead (both import `unit_price`, byte-identical content; the kept one is chosen by alphabetical path order, not relevance).
- + token_budget alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -4023 chars).
- + pr_body_cap alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -575 chars).
- + no_schema_example alone: system prompt identical to baseline: False (delta -186 chars); user message identical: True (delta +0 chars).

This does not by itself explain a rate difference; it only shows what changed. For `dedup`, a specific verified mechanism is known (see e_ablation.py's `_mechanism_deltas` docstring): CC-A1's diff imports `unit_price` from two modules with byte-identical bodies (one a decoy, aliased); both are marked 'confirmed' because the confidence check matches on the imported NAME, not on which import statement is used; dedup keeps whichever sorts first alphabetically and hides the other's content (shown only as 'duplicate content of ...'). On CC-A1 that keeps the decoy (legacy/catalog.py) and hides the one the diff's `unit_price` call actually resolves to (pricing/catalog.py); the hidden text is byte-identical so strict evidence still counts it as retained, but it is shown under the decoy's path. This tie-break is arbitrary alphabetical order, not a decoy preference: on CC-A2 it keeps the non-decoy instead.
