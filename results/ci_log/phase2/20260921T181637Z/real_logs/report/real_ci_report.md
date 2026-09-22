=== Real CI logs: does the CI compression generalise? (REAL DATA ONLY; no synthetic case is mixed in) ===

Tokens are the provider's own count of the log text (input-token counting endpoint), original vs compressed with the unchanged rule. Evidence = every required CI line still present, verbatim and in order (broad rule set + the lines the CI system / test runner itself marks as errors).

| Group | Logs | Token reduction (token-weighted) | Per log: mean / median / min / max | Logs with 0% | >=10% | >=30% | >=50% | Evidence complete (all / broad / native) |
|---|---:|---:|---|---:|---:|---:|---:|---|
| hosted CI (Azure Pipelines, conda-forge) | 20 | 7.02% | 11.32 / 10.98 / 0.0 / 34.04 % | 2 | 11 | 2 | 0 | 20/20 / 20/20 / 20/20 |
| local runner (pytest / script on this PC) | 7 | 17.06% | 5.5 / 0.53 / 0.0 / 34.35 % | 3 | 1 | 1 | 0 | 7/7 / 7/7 / 7/7 |

Hosted CI by stratum (result / length, chosen before anything was compressed):

| Stratum | Logs | Token reduction (weighted) | Median per log | Evidence complete |
|---|---:|---:|---:|---:|
| failed/long | 4 | 5.85% | 8.07% | 4/4 |
| failed/medium | 4 | 13.72% | 13.77% | 4/4 |
| failed/short | 2 | 0.0% | 0.0% | 2/2 |
| succeeded/long | 4 | 4.26% | 4.76% | 4/4 |
| succeeded/medium | 4 | 13.45% | 13.25% | 4/4 |
| succeeded/short | 2 | 34.0% | 34.0% | 2/2 |

## Model probe (E vs E + CI compression on the same real log)

The probe asks the model for the CI result and one line copied from the log. Ground truth is the CI system's own verdict (or the pytest summary). It is NOT defect detection: a real log has no diff and no planted defect. Correct = right result AND a cited line that really is in the log that was sent AND (for a failure) a failure-bearing line.

Constant frame without a log: 125.0 provider input tokens.

| Group | Condition | Requests (ok) | Probe correct | Result correct | Cited line in sent log | Evidence complete | Probe correct AND evidence complete |
|---|---|---:|---:|---:|---:|---:|---:|
| hosted CI | E (log unchanged) | 30 (30) | 28/30 | 30/30 | 28/30 | 30/30 | 28/30 |
| hosted CI | E + CI compression | 30 (30) | 28/30 | 30/30 | 29/30 | 30/30 | 28/30 |
| local runner | E (log unchanged) | 21 (21) | 20/21 | 21/21 | 20/21 | 21/21 | 20/21 |
| local runner | E + CI compression | 21 (21) | 21/21 | 21/21 | 21/21 | 21/21 | 21/21 |

| Group | Request input tokens E | E + CI | Request reduction | Output tokens (mean) E / E+CI | Latency s (mean) E / E+CI |
|---|---:|---:|---:|---|---|
| hosted CI | 1971060 | 1690512 | 14.23% | 96.4 / 105.7 | 1.933 / 1.995 |
| local runner | 72840 | 60840 | 16.47% | 72.9 / 76.9 | 1.406 / 1.523 |

The request here is the probe frame plus the log, so its reduction is close to the log's; in a real review request the frame (PR text, diff, related files) is much larger and the reduction of the whole request is correspondingly smaller. Repeated requests are cached by the provider, so latency is not a clean comparison.

Not sent to the model:

- H07: log has 970895 characters (> 230000); measured, not sent to the model
- H08: log has 312960 characters (> 230000); measured, not sent to the model
- H09: log has 1202624 characters (> 230000); measured, not sent to the model
- H10: log has 563555 characters (> 230000); measured, not sent to the model
- H11: the step failed but its log shows no error marker, so the failure is not visible in the text
- H12: the step failed but its log shows no error marker, so the failure is not visible in the text
- H17: log has 1011127 characters (> 230000); measured, not sent to the model
- H18: log has 313678 characters (> 230000); measured, not sent to the model
- H19: log has 1604693 characters (> 230000); measured, not sent to the model
- H20: log has 373358 characters (> 230000); measured, not sent to the model

## Per log

| Log | Group | Truth | Lines | Chars | Tokens (provider) | Compressed | Reduction | Runs collapsed | Evidence | Probe E / E+CI |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|
| H01 | hosted | passed | 338 | 28268 | 10962 | 7231 | 34.04% | 4 | complete | 3/3 / 3/3 |
| H02 | hosted | passed | 338 | 28269 | 10985 | 7254 | 33.96% | 4 | complete | 3/3 / 3/3 |
| H03 | hosted | passed | 2503 | 209254 | 89986 | 76523 | 14.96% | 10 | complete | 3/3 / 3/3 |
| H04 | hosted | passed | 2239 | 205853 | 83807 | 71811 | 14.31% | 9 | complete | 2/3 / 3/3 |
| H05 | hosted | passed | 1688 | 157250 | 64296 | 56578 | 12.0% | 7 | complete | 3/3 / 2/3 |
| H06 | hosted | passed | 2333 | 219216 | 91647 | 80488 | 12.18% | 10 | complete | 3/3 / 3/3 |
| H07 | hosted | passed | 3165 | 970895 | 328716 | 317215 | 3.5% | 9 | complete | - |
| H08 | hosted | passed | 3974 | 312960 | 129787 | 117841 | 9.2% | 9 | complete | - |
| H09 | hosted | passed | 11070 | 1202624 | 485302 | 472503 | 2.64% | 13 | complete | - |
| H10 | hosted | passed | 3765 | 563555 | 223516 | 210052 | 6.02% | 9 | complete | - |
| H11 | hosted | - | 110 | 3536 | 1130 | 1130 | 0.0% | 0 | complete | - |
| H12 | hosted | - | 96 | 3030 | 974 | 974 | 0.0% | 0 | complete | - |
| H13 | hosted | failed | 1999 | 182701 | 73936 | 62336 | 15.69% | 9 | complete | 2/3 / 3/3 |
| H14 | hosted | failed | 2193 | 205015 | 85030 | 74003 | 12.97% | 8 | complete | 3/3 / 3/3 |
| H15 | hosted | failed | 1889 | 173711 | 71045 | 60699 | 14.56% | 9 | complete | 3/3 / 3/3 |
| H16 | hosted | failed | 1944 | 177817 | 74136 | 65391 | 11.8% | 9 | complete | 3/3 / 2/3 |
| H17 | hosted | failed | 8439 | 1011127 | 385950 | 346696 | 10.17% | 109 | complete | - |
| H18 | hosted | failed | 3220 | 313678 | 135658 | 124784 | 8.02% | 9 | complete | - |
| H19 | hosted | failed | 13631 | 1604693 | 634661 | 620250 | 2.27% | 10 | complete | - |
| H20 | hosted | failed | 3442 | 373358 | 134887 | 123914 | 8.13% | 9 | complete | - |
| L01 | local | failed | 57 | 3340 | 839 | 839 | 0.0% | 0 | complete | 3/3 / 3/3 |
| L02 | local | failed | 88 | 5050 | 1140 | 1134 | 0.53% | 2 | complete | 3/3 / 3/3 |
| L03 | local | failed | 68 | 4067 | 852 | 832 | 2.35% | 2 | complete | 3/3 / 3/3 |
| L04 | local | failed | 401 | 18800 | 4574 | 4574 | 0.0% | 0 | complete | 3/3 / 3/3 |
| L05 | local | failed | 118 | 6271 | 1328 | 1311 | 1.28% | 1 | complete | 3/3 / 3/3 |
| L06 | local | failed | 141 | 10823 | 3196 | 3196 | 0.0% | 0 | complete | 2/3 / 3/3 |
| L07 | local | passed | 413 | 42195 | 11519 | 7562 | 34.35% | 2 | complete | 3/3 / 3/3 |

These are small samples of real logs (one CI project's builds and one developer's test runs), not an estimate for CI logs in general.
