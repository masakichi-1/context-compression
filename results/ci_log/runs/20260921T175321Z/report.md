# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T175321Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 1, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.187.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 5080.9 | 6029.0 | - | - | 1.0 | - | 0/0 | 4.119 | - | - | reference |
| control_e_no_ci_log | control | 1620.5 | 1750.5 | 70.97% | 68.11% | 1.0 | 0.0 | 0/0 | 4.322 | 4.94% | CC-D1, CC-D2, CC-D3 | actual input tokens -70.97%; detection +0.0pp (within noise for this n); required evidence removed in 3 case(s) |
| dedup_budget_prcap_noschema | compressed | 4246.0 | 5119.6 | 15.08% | 16.43% | 0.9333 | -6.67 | 1/0 | 4.132 | 0.32% | - | actual input tokens -15.08%; detection -6.7pp (within noise for this n) |
| dedup_budget_prcap_noschema_cilog | compressed | 1706.2 | 1833.9 | 69.58% | 66.42% | 0.9333 | -6.67 | 1/0 | 4.385 | 6.48% | - | actual input tokens -69.58%; detection -6.7pp (within noise for this n) |

## Detection rate by family

| family | baseline | control_e_no_ci_log | dedup_budget_prcap_noschema | dedup_budget_prcap_noschema_cilog |
|---|---|---|---|---|
| body_only_edit | 1.0 | 1.0 | 1.0 | 1.0 |
| contract_none | 1.0 | 1.0 | 0.6667 | 0.6667 |
| deep_contract | 1.0 | 1.0 | 1.0 | 1.0 |
| trace_at_head | 1.0 | 1.0 | 1.0 | 1.0 |
| unit_mismatch | 1.0 | 1.0 | 1.0 | 1.0 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
