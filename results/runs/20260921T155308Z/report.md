# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T155308Z-218186
- model: gpt-5.6-luna
- cases: 15, repeats: 1, dataset hash: 2181863df6e06971

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | reference |
| combined | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual tokens NOT MEASURED |
| control_no_related_content | control | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-A1, CC-A2, CC-A3, CC-B1, CC-B2, CC-B3, CC-C1, CC-C2, CC-C3, CC-E1, CC-E2, CC-E3 | actual tokens NOT MEASURED |
| dedup | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | actual tokens NOT MEASURED |
| no_schema_example | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | actual tokens NOT MEASURED |
| pr_body_cap | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | actual tokens NOT MEASURED |
| related_window | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-E1, CC-E2, CC-E3 | actual tokens NOT MEASURED |
| stage_compressed | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-C1, CC-C2, CC-C3, CC-D1, CC-D2, CC-D3, CC-E1, CC-E2, CC-E3 | actual tokens NOT MEASURED |
| stage_relevant | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-C1, CC-C2, CC-C3 | actual tokens NOT MEASURED |
| symbol_filter | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-C1, CC-C2, CC-C3 | actual tokens NOT MEASURED |
| test_output_tail | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-D1, CC-D2, CC-D3 | actual tokens NOT MEASURED |
| token_budget | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | actual tokens NOT MEASURED |
| token_budget_noprio | compressed | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | CC-E1, CC-E2, CC-E3 | actual tokens NOT MEASURED |

## Detection rate by family

| family | baseline | combined | control_no_related_content | dedup | no_schema_example | pr_body_cap | related_window | stage_compressed | stage_relevant | symbol_filter | test_output_tail | token_budget | token_budget_noprio |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
