# Token / Context compression: baseline vs arms

- experiment: EXP-20260922T040323Z-fe136f
- model: gpt-5.6-luna
- cases: 1, repeats: 40, dataset hash: fe136f3ce7bcd120

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.142.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 6253.0 | 7139.0 | - | - | 0.775 | - | 0/0 | 8.12 | - | - | reference |
| dedup | compressed | 5658.0 | 6469.0 | 9.39% | 9.52% | 0.8 | 2.5 | 0/1 | 7.566 | -6.83% | - | actual input tokens -9.39%; detection +2.5pp (within noise for this n) |
| dedup_budget_prcap_noschema | compressed | 5107.0 | 5892.0 | 17.47% | 18.33% | 0.8 | 2.5 | 0/1 | 7.883 | -2.92% | - | actual input tokens -17.47%; detection +2.5pp (within noise for this n) |

## Detection rate by family

| family | baseline | dedup | dedup_budget_prcap_noschema |
|---|---|---|---|
| contract_none | 0.775 | 0.8 | 0.8 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
