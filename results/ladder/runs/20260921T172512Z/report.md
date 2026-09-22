# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T172512Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 1, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.187.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 5080.9 | 6029.0 | - | - | 1.0 | - | 0/0 | 4.201 | - | - | reference |
| dedup | compressed | 4961.5 | 5895.1 | 2.22% | 2.35% | 0.9333 | -6.67 | 1/0 | 3.936 | -6.3% | - | actual input tokens -2.22%; detection -6.7pp (within noise for this n) |
| dedup_budget | compressed | 4343.6 | 5210.5 | 13.58% | 14.51% | 1.0 | 0.0 | 0/0 | 4.559 | 8.52% | - | actual input tokens -13.58%; detection +0.0pp (within noise for this n) |
| dedup_budget_prcap | compressed | 4292.0 | 5167.6 | 14.29% | 15.53% | 1.0 | 0.0 | 0/0 | 3.604 | -14.2% | - | actual input tokens -14.29%; detection +0.0pp (within noise for this n) |
| dedup_budget_prcap_noschema | compressed | 4246.0 | 5119.6 | 15.08% | 16.43% | 1.0 | 0.0 | 0/0 | 3.817 | -9.15% | - | actual input tokens -15.08%; detection +0.0pp (within noise for this n) |

## Detection rate by family

| family | baseline | dedup | dedup_budget | dedup_budget_prcap | dedup_budget_prcap_noschema |
|---|---|---|---|---|---|
| body_only_edit | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| contract_none | 1.0 | 0.6667 | 1.0 | 1.0 | 1.0 |
| deep_contract | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| trace_at_head | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| unit_mismatch | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
