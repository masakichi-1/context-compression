# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T170218Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 1, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

Baseline provider input tokens / estimated (chars/4) = 1.187.

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | 5080.9 | 6029.0 | - | - | 0.9333 | - | 0/0 | 4.246 | - | - | reference |
| combined | compressed | 1520.7 | 1710.9 | 71.62% | 70.07% | 1.0 | 6.67 | 0/1 | 4.699 | 10.66% | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual input tokens -71.62%; detection +6.7pp (within noise for this n); required evidence removed in 9 case(s) |
| control_no_related_content | control | 3477.0 | 4241.7 | 29.65% | 31.57% | 0.8 | -13.33 | 2/0 | 4.096 | -3.54% | CC-A1, CC-A2, CC-A3, CC-B1, CC-B2, CC-B3, CC-C1, CC-C2, CC-C3, CC-E1, CC-E2, CC-E3 | actual input tokens -29.65%; detection -13.3pp (quality loss); required evidence removed in 12 case(s) |
| dedup | compressed | 4961.5 | 5895.1 | 2.22% | 2.35% | 1.0 | 6.67 | 0/1 | 4.175 | -1.67% | - | actual input tokens -2.22%; detection +6.7pp (within noise for this n) |
| no_schema_example | compressed | 5034.9 | 5981.0 | 0.8% | 0.91% | 1.0 | 6.67 | 0/1 | 4.594 | 8.2% | - | no material actual-token reduction; detection +6.7pp (within noise for this n) |
| pr_body_cap | compressed | 5029.2 | 5986.1 | 0.71% | 1.02% | 1.0 | 6.67 | 0/1 | 4.3 | 1.26% | - | no material actual-token reduction; detection +6.7pp (within noise for this n) |
| related_window | compressed | 4534.1 | 5417.0 | 10.15% | 10.76% | 1.0 | 6.67 | 0/1 | 4.207 | -0.93% | CC-E1, CC-E2, CC-E3 | actual input tokens -10.15%; detection +6.7pp (within noise for this n); required evidence removed in 3 case(s) |
| stage_compressed | compressed | 1652.7 | 1862.9 | 69.1% | 67.47% | 1.0 | 6.67 | 0/1 | 4.401 | 3.64% | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual input tokens -69.1%; detection +6.7pp (within noise for this n); required evidence removed in 9 case(s) |
| stage_relevant | compressed | 4110.0 | 4954.3 | 17.82% | 19.11% | 1.0 | 6.67 | 0/1 | 4.329 | 1.94% | CC-C1, CC-C2, CC-C3 | actual input tokens -17.82%; detection +6.7pp (within noise for this n); required evidence removed in 3 case(s) |
| symbol_filter | compressed | 4567.5 | 5453.3 | 9.55% | 10.1% | 1.0 | 6.67 | 0/1 | 4.508 | 6.17% | CC-C1, CC-C2, CC-C3 | actual input tokens -9.55%; detection +6.7pp (within noise for this n); required evidence removed in 3 case(s) |
| test_output_tail | compressed | 2977.5 | 3320.5 | 44.93% | 41.4% | 1.0 | 6.67 | 0/1 | 5.058 | 19.13% | CC-D1, CC-D2, CC-D3 | actual input tokens -44.93%; detection +6.7pp (within noise for this n); required evidence removed in 3 case(s) |
| token_budget | compressed | 4334.5 | 5200.6 | 13.74% | 14.69% | 1.0 | 6.67 | 0/1 | 4.223 | -0.54% | - | actual input tokens -13.74%; detection +6.7pp (within noise for this n) |
| token_budget_noprio | compressed | 4348.7 | 5211.5 | 13.56% | 14.41% | 1.0 | 6.67 | 0/1 | 5.356 | 26.15% | CC-E1, CC-E2, CC-E3 | actual input tokens -13.56%; detection +6.7pp (within noise for this n); required evidence removed in 3 case(s) |

## Detection rate by family

| family | baseline | combined | control_no_related_content | dedup | no_schema_example | pr_body_cap | related_window | stage_compressed | stage_relevant | symbol_filter | test_output_tail | token_budget | token_budget_noprio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| body_only_edit | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| contract_none | 0.6667 | 1.0 | 0.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| deep_contract | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| trace_at_head | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| unit_mismatch | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
