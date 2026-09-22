# Final Quality Report

Pooled real-PR data (same source as `cost_report.md`): 126 trials, 63 per arm (baseline / E+CI),
21 real cases, 0 API errors. Statistics: `ca1_report.py`'s Wilson/Newcombe/Fisher helpers, reused
unchanged, same pre-registered "95% CI excludes 0 = clear difference" rule used throughout this
project.

## Detection (task correctness)

| Condition | Detection | Wilson 95% CI |
|---|---:|---|
| Baseline | 52/63 = 82.54% | [71.4%, 90.0%] |
| **E+CI (final)** | **47/63 = 74.60%** | [62.7%, 83.7%] |

Difference (E+CI - baseline): -7.94pp, 95% CI [-22.0%, +6.5%], Fisher p=0.385 -- **NOT a clear
difference.** E does not statistically degrade detection on real data, at this sample size.

## Strict Evidence (PR intent + CI result line + full verbatim confirmed related-file text)

| Condition | Strict Evidence | Wilson 95% CI |
|---|---:|---|
| Baseline | 63/63 = 100.00% | [94.3%, 100%] |
| **E+CI (final)** | **57/63 = 90.48%** | [80.7%, 95.6%] |

Difference (E+CI - baseline): -9.52pp, 95% CI **[-19.3%, -1.8%]**, Fisher p=**0.0276** -- **this IS a
clear difference by the pre-registered rule**, unlike Phase B's own standalone n=42 result
(p=0.116, CI touching 0). The extra 21 real trials from the Batch API run sharpened an
already-visible pattern into statistical significance; this is what more data is supposed to do,
not a new finding invalidating the earlier one.

### Root cause (diagnosed, not a bug -- see "why no fix was made" below)

100% concentrated in exactly 2 of 21 cases, deterministically (every trial, all data sources):

| Case | Missing item | Trials affected |
|---|---|---:|
| RPR-15 (fdroidserver, fastlane_subdir) | `related_file:fdroidserver/metadata.py` | 3/3 |
| RPR-16 (fdroidserver, sign_jar_errors) | `related_file:fdroidserver/common.py` | 3/3 |

Both `metadata.py` and `common.py` are large, central modules in fdroidserver. `token_budget`
(1,500 ESTIMATED tokens) cannot fit their full text alongside the rest of the request even with
`prioritize=True` (already on in E+CI, already keeping confirmed files first) -- this is the
designed behaviour of a fixed-size budget cap encountering unusually large real related content,
not a logic defect. Per this task's own rule (section 9: fix ONLY if the cause is a bug in an
existing mechanism; do not add a new compression mechanism to "solve" it), **no fix was made.**
Raising the budget would recover this evidence but reduce the measured input-reduction percentage;
that trade-off is reported here, not resolved unilaterally.

## Detection AND Strict Evidence (both correct)

| Condition | Rate |
|---|---:|
| Baseline | 52/63 = 82.54% |
| **E+CI (final)** | **41/63 = 65.08%** |

## Previous (broad) Evidence, `case.required_evidence`

Not computed for the real-PR cases: `required_evidence` was left intentionally empty for all 21
cases (see `results/ci_log/phase5/20260922T055105Z/final_report.md` section 7) -- embedding a
literal phrase from each case's real issue text would leak the answer into the prompt the model is
scored against, artificially inflating detection. This is a disclosed methodological choice, not a
missing measurement. It is unaffected by this phase.

## Quality retention (this project's summary metric, Detection AND Strict Evidence as % of baseline)

Quality retention = (E+CI's Detection+StrictEvidence rate) / (Baseline's Detection+StrictEvidence
rate) = 41/52 = **78.85%** -- well short of the 99% target, and the gap is dominated by the now
statistically-clear strict-evidence loss above (detection alone is not clearly different). Sample
size (n=63/arm) is enough to call the strict-evidence gap real, but not enough to bound a 99% claim
either way with tight precision -- reported as the point estimate + 95% CI + n above, not asserted
as proof of a specific number either direction.

## Synthetic quality (kept separate, unchanged)

| | Detection | Strict Evidence |
|---|---:|---:|
| Synthetic E+CI (15 cases x 3 runs) | 43/45 = 95.6% | 45/45 = 100% |

Synthetic showed no strict-evidence loss at all (0/15 cases lost any strict-evidence item under
E+CI) -- the real-data loss (2/21 cases, concentrated on unusually large real files) is a genuinely
real-data-only finding; the synthetic dataset's related files were never large enough to hit this
budget ceiling. This is exactly the kind of gap between synthetic and real behaviour this project's
methodology exists to surface.
