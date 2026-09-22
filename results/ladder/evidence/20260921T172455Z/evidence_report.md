=== Evidence-preserving compression ===

Runs: 1 (Run1). Token numbers are provider-reported usage.

| Condition | Input Reduction | Detection | Evidence Retention (strict) | Evidence Retention (as before) | Both |
|---|---|---|---|---|---|
| A baseline | - | 15/15 | 15/15 | 15/15 | 15/15 |
| B dedup | 2.22% | 15/15 | 15/15 | 15/15 | 15/15 |
| C dedup_budget | 13.58% | 15/15 | 15/15 | 15/15 | 15/15 |
| D dedup_budget_prcap | 14.29% | 15/15 | 15/15 | 15/15 | 15/15 |
| E dedup_budget_prcap_noschema | 15.08% | 15/15 | 15/15 | 15/15 | 15/15 |

Detection = a finding on the defect's file and line whose text names its concept. Evidence (as before) = the case's own required strings; strict adds the PR intent, the CI result line and the full text of every symbol-confirmed related file. Both = strict evidence AND detection.

## Evidence lost

- no condition lost evidence under either definition

## The one number

Largest input-token reduction among conditions that kept ALL strict evidence AND did not detect less than the baseline: 15.08% (dedup_budget_prcap_noschema).
Measured on these 15 synthetic cases, with these runs; not a claim about other inputs and not a 99% quality claim.
