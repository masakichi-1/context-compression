# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T181637Z-fe136f
- model: gpt-5.6-luna
- cases: 1, repeats: 50, dataset hash: fe136f3ce7bcd120

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.142.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 6253.0 | 7139.0 | - | - | 1.0 | - | 0/0 | 7.762 | - | - | reference |
| control_e_no_ci_log | control | 2148.0 | 2350.0 | 67.08% | 65.65% | 0.86 | -14.0 | 1/0 | 6.606 | -14.89% | - | actual input tokens -67.08%; detection -14.0pp (quality loss) |
| dedup_budget_prcap_noschema | compressed | 5106.0 | 5892.0 | 17.47% | 18.34% | 0.9 | -10.0 | 1/0 | 7.028 | -9.46% | - | actual input tokens -17.47%; detection -10.0pp (quality loss) |
| dedup_budget_prcap_noschema_cilog | compressed | 2204.0 | 2413.0 | 66.2% | 64.75% | 0.8571 | -14.29 | 1/0 | 7.25 | -6.6% | - | actual input tokens -66.2%; detection -14.3pp (quality loss) |

## Detection rate by family

| family | baseline | control_e_no_ci_log | dedup_budget_prcap_noschema | dedup_budget_prcap_noschema_cilog |
|---|---|---|---|---|
| contract_none | 1.0 | 0.86 | 0.9 | 0.8571 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
