=== Repeated Evaluation ===

Model: gpt-5.6-luna
Cases: 15
Runs: 3 (Run1, Run2, Run3)

Token numbers are provider-reported usage. Reductions are against the baseline of the SAME run.

| Condition | Mean Reduction | Run1 | Run2 | Run3 | Detection | Evidence Retention | Latency (s) |
|---|---|---|---|---|---|---|---|
| baseline | - | - | - | - | 44/45 | 1.0 | 4.172 |
| combined | 71.62% | 71.62% | 71.62% | 71.62% | 45/45 | 0.4 | 4.395 |
| control_no_related_content | 29.65% | 29.65% | 29.65% | 29.65% | 37/45 | 0.2 | 4.412 |
| dedup | 2.22% | 2.22% | 2.22% | 2.22% | 45/45 | 1.0 | 4.372 |
| no_schema_example | 0.8% | 0.8% | 0.8% | 0.8% | 45/45 | 1.0 | 4.558 |
| pr_body_cap | 0.71% | 0.71% | 0.71% | 0.71% | 45/45 | 1.0 | 4.367 |
| related_window | 10.15% | 10.15% | 10.15% | 10.15% | 44/45 | 0.8 | 4.215 |
| stage_compressed | 69.1% | 69.1% | 69.1% | 69.1% | 45/45 | 0.4 | 3.993 |
| stage_relevant | 17.82% | 17.82% | 17.82% | 17.82% | 45/45 | 0.8 | 4.632 |
| symbol_filter | 9.55% | 9.55% | 9.55% | 9.55% | 45/45 | 0.8 | 4.343 |
| test_output_tail | 44.93% | 44.93% | 44.93% | 44.93% | 45/45 | 0.8 | 4.561 |
| token_budget | 13.74% | 13.74% | 13.74% | 13.74% | 45/45 | 1.0 | 4.206 |
| token_budget_noprio | 13.56% | 13.56% | 13.56% | 13.56% | 45/45 | 0.8 | 5.086 |

## Quality, more than detection

| Condition | Detection | Detection and evidence preserved | Records with evidence removed | Detected although evidence removed | Detection per run | Detection 95% lower bound |
|---|---|---|---|---|---|---|
| baseline | 44/45 | 44/45 | 0 | 0 | 15/15, 14/15, 15/15 | 0.8843 |
| combined | 45/45 | 18/45 | 27 | 27 | 15/15, 15/15, 15/15 | 0.9213 |
| control_no_related_content | 37/45 | 9/45 | 36 | 28 | 12/15, 12/15, 13/15 | 0.6867 |
| dedup | 45/45 | 45/45 | 0 | 0 | 15/15, 15/15, 15/15 | 0.9213 |
| no_schema_example | 45/45 | 45/45 | 0 | 0 | 15/15, 15/15, 15/15 | 0.9213 |
| pr_body_cap | 45/45 | 45/45 | 0 | 0 | 15/15, 15/15, 15/15 | 0.9213 |
| related_window | 44/45 | 35/45 | 9 | 9 | 14/15, 15/15, 15/15 | 0.8843 |
| stage_compressed | 45/45 | 18/45 | 27 | 27 | 15/15, 15/15, 15/15 | 0.9213 |
| stage_relevant | 45/45 | 36/45 | 9 | 9 | 15/15, 15/15, 15/15 | 0.9213 |
| symbol_filter | 45/45 | 36/45 | 9 | 9 | 15/15, 15/15, 15/15 | 0.9213 |
| test_output_tail | 45/45 | 36/45 | 9 | 9 | 15/15, 15/15, 15/15 | 0.9213 |
| token_budget | 45/45 | 45/45 | 0 | 0 | 15/15, 15/15, 15/15 | 0.9213 |
| token_budget_noprio | 45/45 | 36/45 | 9 | 9 | 15/15, 15/15, 15/15 | 0.9213 |

## Key conditions

baseline:
  Mean input tokens: 6029.0   Median: 7239.0
  Mean total tokens (input+output): 6360.2   Mean output tokens: 331.2
  Detection: 44/45 (0.9778)   evidence retention: 1.0
  Detection with evidence preserved: 44/45   detected although evidence removed: 0/0
  Mean latency: 4.172s   median: 3.551s   errors: none

combined:
  Mean input tokens: 1710.9   Median: 1872.0
  Mean total tokens (input+output): 2072.2   Mean output tokens: 361.4
  Mean input reduction: 71.62%   per run: [71.62, 71.62, 71.62]   (min 71.62, max 71.62)
  Mean total-token reduction: 67.42%
  Detection: 45/45 (1.0)   evidence retention: 0.4
  Detection with evidence preserved: 18/45   detected although evidence removed: 27/27
  Mean latency: 4.395s   median: 3.662s   errors: none

stage_compressed:
  Mean input tokens: 1862.9   Median: 1980.0
  Mean total tokens (input+output): 2179.0   Mean output tokens: 316.2
  Mean input reduction: 69.1%   per run: [69.1, 69.1, 69.1]   (min 69.1, max 69.1)
  Mean total-token reduction: 65.74%
  Detection: 45/45 (1.0)   evidence retention: 0.4
  Detection with evidence preserved: 18/45   detected although evidence removed: 27/27
  Mean latency: 3.993s   median: 3.448s   errors: none

token_budget:
  Mean input tokens: 5200.6   Median: 4308.0
  Mean total tokens (input+output): 5534.7   Mean output tokens: 334.1
  Mean input reduction: 13.74%   per run: [13.74, 13.74, 13.74]   (min 13.74, max 13.74)
  Mean total-token reduction: 12.98%
  Detection: 45/45 (1.0)   evidence retention: 1.0
  Detection with evidence preserved: 45/45   detected although evidence removed: 0/0
  Mean latency: 4.206s   median: 3.577s   errors: none

symbol_filter:
  Mean input tokens: 5453.3   Median: 6019.0
  Mean total tokens (input+output): 5816.4   Mean output tokens: 363.0
  Mean input reduction: 9.55%   per run: [9.55, 9.55, 9.55]   (min 9.55, max 9.55)
  Mean total-token reduction: 8.55%
  Detection: 45/45 (1.0)   evidence retention: 0.8
  Detection with evidence preserved: 36/45   detected although evidence removed: 9/9
  Mean latency: 4.343s   median: 3.967s   errors: none

dedup:
  Mean input tokens: 5895.1   Median: 6704.0
  Mean total tokens (input+output): 6258.6   Mean output tokens: 363.5
  Mean input reduction: 2.22%   per run: [2.22, 2.22, 2.22]   (min 2.22, max 2.22)
  Mean total-token reduction: 1.6%
  Detection: 45/45 (1.0)   evidence retention: 1.0
  Detection with evidence preserved: 45/45   detected although evidence removed: 0/0
  Mean latency: 4.372s   median: 3.811s   errors: none

## Against the previous experiment

Reproduced = |new mean - previous| <= 2.0 pp and spread across new runs <= 2.0 pp.

| Condition | Previous | New mean | Difference (pp) | Spread across new runs (pp) | Reproduced |
|---|---|---|---|---|---|
| combined | 71.62% | 71.62% | 0.0 | 0.0 | yes |
| control_no_related_content | 29.65% | 29.65% | -0.0 | 0.0 | yes |
| dedup | 2.22% | 2.22% | 0.0 | 0.0 | yes |
| no_schema_example | 0.8% | 0.8% | 0.0 | 0.0 | yes |
| pr_body_cap | 0.71% | 0.71% | 0.0 | 0.0 | yes |
| related_window | 10.15% | 10.15% | 0.0 | 0.0 | yes |
| stage_compressed | 69.1% | 69.1% | 0.0 | 0.0 | yes |
| stage_relevant | 17.82% | 17.82% | 0.0 | 0.0 | yes |
| symbol_filter | 9.55% | 9.55% | 0.0 | 0.0 | yes |
| test_output_tail | 44.93% | 44.93% | 0.0 | 0.0 | yes |
| token_budget | 13.74% | 13.74% | 0.0 | 0.0 | yes |
| token_budget_noprio | 13.56% | 13.56% | 0.0 | 0.0 | yes |

Previous experiment detection (same conditions): baseline 15/15, combined 15/15, control_no_related_content 11/15, dedup 14/15, no_schema_example 15/15, pr_body_cap 15/15, related_window 15/15, stage_compressed 15/15, stage_relevant 15/15, symbol_filter 14/15, test_output_tail 15/15, token_budget 15/15, token_budget_noprio 15/15

## Detection failures (every arm/case that failed in at least one run)

| Condition | Case | Failed | Located anyway | Evidence preserved | First failure said |
|---|---|---|---|---|---|
| baseline | CC-A2 | 1/3 | 1 | yes | `on_hand` is referenced without being imported or otherwise defined in this module, so every call to `reserve_items` raises `NameError` inst |
| control_no_related_content | CC-A1 | 3/3 | 2 | no | The new call to `unit_price(sku)` is not accompanied by an import or other definition of `unit_price` in this change. Unless it is already i |
| control_no_related_content | CC-A2 | 3/3 | 3 | no | `on_hand` is referenced without being introduced by this change; unless it is already defined or imported elsewhere in `reserve.py`, every r |
| control_no_related_content | CC-A3 | 2/3 | 2 | no | Calls `find_email` without establishing that it is imported or otherwise defined in this module, causing a `NameError` whenever the digest e |
| related_window | CC-A1 | 1/3 | 1 | yes | Calls `unit_price` without adding it to the module's imports, so every checkout invocation raises `NameError` instead of calculating a total |

## Targets (targets, not results)

- Input token reduction >= 70%: combined measured 71.62% mean (runs [71.62, 71.62, 71.62]) under THESE conditions and THESE 15 synthetic cases. Not declared achieved.
- Quality retention >= 99%: combined detection 45/45, 95% lower bound 92.1%; with detection AND evidence preserved 18/45, 95% lower bound 27.0%. With this many samples a 99% claim cannot be supported even at 100% observed.
- LLM cost reduction >= 60%: NOT COMPUTABLE (no prices were supplied). Input tokens fell, but output and reasoning tokens did not; total-token reduction is shown above as the measured proxy.

Previous report: results\runs\20260921T164834Z\report.md
