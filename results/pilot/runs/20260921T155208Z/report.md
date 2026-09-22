# Token / Context compression: baseline vs arms

- experiment: EXP-20260921T155208Z-fe136f
- model: gpt-5.6-luna
- cases: 1, repeats: 1, dataset hash: fe136f3ce7bcd120

**Actual token numbers are provider-reported usage; estimated numbers are ceil(chars/4).**

| arm | kind | est. in tok | ACTUAL in tok | actual reduction | est. reduction | detection | delta pp | lost/gained cases | latency s | latency delta | evidence lost | reading |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| baseline | baseline | - | NOT MEASURED | - | - | - | - | 0/0 | - | - | - | reference |

## Detection rate by family

| family | baseline |
|---|---|

Detection = a finding on the planted defect's file and line (+/-4) whose text names the defect's concept.
Small n: differences of one or two responses are within noise. Cases are synthetic (see dataset.py).
