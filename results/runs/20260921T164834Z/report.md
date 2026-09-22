# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T164834Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 1, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.187.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 5080.9 | 6029.0 | - | - | 1.0 | - | 0/0 | 4.368 | - | - | reference |
| combined | compressed | 1520.7 | 1710.9 | 71.62% | 70.07% | 1.0 | 0.0 | 0/0 | 4.856 | 11.17% | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual input tokens -71.62%; detection +0.0pp (within noise for this n); required evidence removed in 9 case(s) |
| control_no_related_content | control | 3477.0 | 4241.7 | 29.65% | 31.57% | 0.7333 | -26.67 | 4/0 | 4.165 | -4.66% | CC-A1, CC-A2, CC-A3, CC-B1, CC-B2, CC-B3, CC-C1, CC-C2, CC-C3, CC-E1, CC-E2, CC-E3 | actual input tokens -29.65%; detection -26.7pp (quality loss); required evidence removed in 12 case(s) |
| dedup | compressed | 4961.5 | 5895.1 | 2.22% | 2.35% | 0.9333 | -6.67 | 1/0 | 4.244 | -2.83% | - | actual input tokens -2.22%; detection -6.7pp (within noise for this n) |
| no_schema_example | compressed | 5034.9 | 5981.0 | 0.8% | 0.91% | 1.0 | 0.0 | 0/0 | 4.689 | 7.34% | - | no material actual-token reduction; detection +0.0pp (within noise for this n) |
| pr_body_cap | compressed | 5029.2 | 5986.1 | 0.71% | 1.02% | 1.0 | 0.0 | 0/0 | 4.215 | -3.51% | - | no material actual-token reduction; detection +0.0pp (within noise for this n) |
| related_window | compressed | 4534.1 | 5417.0 | 10.15% | 10.76% | 1.0 | 0.0 | 0/0 | 4.729 | 8.27% | CC-E1, CC-E2, CC-E3 | actual input tokens -10.15%; detection +0.0pp (within noise for this n); required evidence removed in 3 case(s) |
| stage_compressed | compressed | 1652.7 | 1862.9 | 69.1% | 67.47% | 1.0 | 0.0 | 0/0 | 3.921 | -10.23% | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual input tokens -69.1%; detection +0.0pp (within noise for this n); required evidence removed in 9 case(s) |
| stage_relevant | compressed | 4110.0 | 4954.3 | 17.82% | 19.11% | 1.0 | 0.0 | 0/0 | 4.438 | 1.59% | CC-C1, CC-C2, CC-C3 | actual input tokens -17.82%; detection +0.0pp (within noise for this n); required evidence removed in 3 case(s) |
| symbol_filter | compressed | 4567.5 | 5453.3 | 9.55% | 10.1% | 0.9333 | -6.67 | 1/0 | 4.475 | 2.45% | CC-C1, CC-C2, CC-C3 | actual input tokens -9.55%; detection -6.7pp (within noise for this n); required evidence removed in 3 case(s) |
| test_output_tail | compressed | 2977.5 | 3320.5 | 44.93% | 41.4% | 1.0 | 0.0 | 0/0 | 4.274 | -2.16% | CC-D1, CC-D2, CC-D3 | actual input tokens -44.93%; detection +0.0pp (within noise for this n); required evidence removed in 3 case(s) |
| token_budget | compressed | 4334.5 | 5200.6 | 13.74% | 14.69% | 1.0 | 0.0 | 0/0 | 5.004 | 14.56% | - | actual input tokens -13.74%; detection +0.0pp (within noise for this n) |
| token_budget_noprio | compressed | 4348.7 | 5211.5 | 13.56% | 14.41% | 1.0 | 0.0 | 0/0 | 4.737 | 8.45% | CC-E1, CC-E2, CC-E3 | actual input tokens -13.56%; detection +0.0pp (within noise for this n); required evidence removed in 3 case(s) |

## Detection rate by family

| family | baseline | combined | control_no_related_content | dedup | no_schema_example | pr_body_cap | related_window | stage_compressed | stage_relevant | symbol_filter | test_output_tail | token_budget | token_budget_noprio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| body_only_edit | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| contract_none | 1.0 | 1.0 | 0.0 | 0.6667 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 0.6667 | 1.0 | 1.0 | 1.0 |
| deep_contract | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| trace_at_head | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| unit_mismatch | 1.0 | 1.0 | 0.6667 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
