# Token / Context compression: baseline vs arms

- experiment: EXP-20260922T030152Z-fe136f
- model: gpt-5.6-luna
- cases: 1, repeats: 100, dataset hash: fe136f3ce7bcd120

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.142.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 6253.0 | 7139.0 | - | - | 0.899 | - | 0/0 | 10.811 | - | - | reference |
| dedup | compressed | 5658.0 | 6469.0 | 9.39% | 9.52% | 0.8438 | -5.52 | 1/0 | 10.548 | -2.44% | - | actual input tokens -9.39%; detection -5.5pp (within noise for this n) |
| no_schema_example | compressed | 6207.0 | 7091.0 | 0.67% | 0.74% | 0.9787 | 7.97 | 0/1 | 11.072 | 2.41% | - | no material actual-token reduction; detection +8.0pp (within noise for this n) |
| pr_body_cap | compressed | 6109.0 | 7014.0 | 1.75% | 2.3% | 0.9388 | 3.98 | 0/1 | 8.234 | -23.84% | - | actual input tokens -1.75%; detection +4.0pp (within noise for this n) |
| token_budget | compressed | 5247.0 | 6013.0 | 15.77% | 16.09% | 0.8947 | -0.43 | 1/0 | 9.94 | -8.06% | - | actual input tokens -15.77%; detection -0.4pp (within noise for this n) |

## Detection rate by family

| family | baseline | dedup | no_schema_example | pr_body_cap | token_budget |
|---|---|---|---|---|---|
| contract_none | 0.899 | 0.8438 | 0.9787 | 0.9388 | 0.8947 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
