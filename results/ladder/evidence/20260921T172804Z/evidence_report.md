=== Evidence-preserving compression ===

Runs: 3 (Run1, Run2, Run3). Token numbers are provider-reported usage.

| Condition | Input Reduction | Detection | Evidence Retention (strict) | Evidence Retention (as before) | Both |
|---|---|---|---|---|---|
| A baseline | - | 45/45 | 45/45 | 45/45 | 45/45 |
| B dedup | 2.22% (2.22, 2.22, 2.22) | 44/45 | 45/45 | 45/45 | 44/45 |
| C dedup_budget | 13.58% (13.58, 13.58, 13.58) | 45/45 | 45/45 | 45/45 | 45/45 |
| D dedup_budget_prcap | 14.29% (14.29, 14.29, 14.29) | 45/45 | 45/45 | 45/45 | 45/45 |
| E dedup_budget_prcap_noschema | 15.08% (15.08, 15.08, 15.08) | 45/45 | 45/45 | 45/45 | 45/45 |

Detection = a finding on the defect's file and line whose text names its concept. Evidence (as before) = the case's own required strings; strict adds the PR intent, the CI result line and the full text of every symbol-confirmed related file. Both = strict evidence AND detection.

## Evidence lost

- no condition lost evidence under either definition

## The one number

Largest input-token reduction among conditions that kept ALL strict evidence AND did not detect less than the baseline: 15.08% (dedup_budget_prcap_noschema).
Measured on these 15 synthetic cases, with these runs; not a claim about other inputs and not a 99% quality claim.
