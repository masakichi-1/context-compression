=== Phase A: which of E's mechanisms is associated with CC-A1's detection drop? ===

2 batch(es); every trial is an independent call of the same request on the ONE case CC-A1. Provider-reported usage. Rule fixed before looking (see the module docstring).

| Condition | Trials (ok) | Detected | Rate | 95% interval | Misses claiming missing import | Strict evidence |
|---|---:|---:|---:|---|---:|---:|
| baseline | 140 (116) | 96 | 0.8276 | [0.7486, 0.8855] | 20/20 | 116/116 |
| + dedup alone | 140 (121) | 105 | 0.8678 | [0.796, 0.9169] | 16/16 | 121/121 |
| + token_budget alone | 0 (0) | 0 | None | None | 0/0 | 0/0 |
| + pr_body_cap alone | 0 (0) | 0 | None | None | 0/0 | 0/0 |
| + no_schema_example alone | 0 (0) | 0 | None | None | 0/0 | 0/0 |
| E (all four combined) | 140 (120) | 101 | 0.8417 | [0.7659, 0.8962] | 19/19 | 120/120 |

## Per-mechanism reading

| Mechanism | Reading | vs baseline (diff, 95% CI, clear?) | vs E (diff, 95% CI, clear?) |
|---|---|---|---|
| + dedup alone | **NOT_SHOWN_ALONE** | -0.040 [-0.133,+0.052] no | +0.026 [-0.064,+0.116] no |
| + token_budget alone | NO_DATA | - | - |
| + pr_body_cap alone | NO_DATA | - | - |
| + no_schema_example alone | NO_DATA | - | - |

STRONG = clearly lower than baseline alone, AND not clearly different from E (consistent with explaining most of the Baseline->E gap by itself). PARTIAL = clearly lower than baseline alone, but still clearly different from E (drops some, not all). NOT_SHOWN_ALONE = no clear drop from baseline with this mechanism alone. This design applies each mechanism alone, not in combinations of two or three, so it cannot separate an additive effect from an interaction between mechanisms; it also cannot prove causation -- only that a mechanism does or does not show an association in isolation, on this one case.

Mechanisms clearly lower than baseline alone: none.
Mechanisms consistent with explaining most of the gap alone (STRONG): none.

## What each mechanism changes in CC-A1's request (byte-level facts)

- + dedup alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -2377 chars).
  - dedup hides legacy/catalog.py (confirmed=True) and keeps pricing/catalog.py instead (both import `unit_price`, byte-identical content; the kept one is chosen for being closest in directory to the changed file (the 2026-09-22 fix)).
- + token_budget alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -4023 chars).
- + pr_body_cap alone: system prompt identical to baseline: True (delta +0 chars); user message identical: False (delta -575 chars).
- + no_schema_example alone: system prompt identical to baseline: False (delta -186 chars); user message identical: True (delta +0 chars).

This does not by itself explain a rate difference; it only shows what changed. `dedup` here uses the 2026-09-22 path-aware fix (see stages.content_limits): among byte-identical confirmed duplicates, it keeps the file closest in directory to a changed file instead of whichever sorts first alphabetically. On CC-A1 this now keeps `pricing/catalog.py` (what the diff's `unit_price` call resolves to) and hides the decoy `legacy/catalog.py`; before the fix it was the other way round.
