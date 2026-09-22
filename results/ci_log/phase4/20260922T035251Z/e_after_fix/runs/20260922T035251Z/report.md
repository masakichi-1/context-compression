# Token / Context compression: baseline vs arms

- experiment: EXP-20260922T035251Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 3, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.187.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 5080.9 | 6029.0 | - | - | 0.9778 | - | 0/0 | 3.882 | - | - | reference |
| dedup_budget_prcap_noschema | compressed | 4246.1 | 5119.6 | 15.08% | 16.43% | 1.0 | 2.22 | 0/1 | 4.859 | 25.17% | - | actual input tokens -15.08%; detection +2.2pp (within noise for this n) |

## Detection rate by family

| family | baseline | dedup_budget_prcap_noschema |
|---|---|---|
| body_only_edit | 1.0 | 1.0 |
| contract_none | 0.8889 | 1.0 |
| deep_contract | 1.0 | 1.0 |
| trace_at_head | 1.0 | 1.0 |
| unit_mismatch | 1.0 | 1.0 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
