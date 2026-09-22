# Phase B feasibility check (real PR + real CI log + real defect + independent human ground truth)

Read-only checks, no model calls, no repo cloning. Goal: find a source of (a) a real merged bug-fix PR with a
diff, (b) a CI log for that PR, and (c) a defect description written independently by a human (not by me, not
by the model under test) -- for example a linked issue filed by a reporter, or at minimum the PR author's own
description of the bug they found.

## What was checked

| Source | Result |
|---|---|
| GitHub Actions run logs (whole run) | Blocked without auth: `403 Must have admin rights to Repository` |
| GitHub Actions job logs (single job) | Blocked without auth: same 403 |
| Travis CI (api.travis-ci.com) job log | `404 could not retrieve log` without auth (build/job listing works, log text does not) |
| CircleCI (v1.1 and v2 API) | No build data returned for a real project (pallets/flask) without auth |
| Jenkins (ci.jenkins.io) | Reachable but returned no job listing without auth |
| Azure Pipelines, conda-forge/feedstock-builds | Logs downloadable without auth (used in phase 2) -- but these are conda RECIPE / build-system changes, not application code-logic defects |
| Azure Pipelines, pandas-dev/pandas | Most recent COMPLETED build is from 2022-05-13; nothing since (project has moved off Azure) |
| Azure Pipelines, scipy-org/scipy | Most recent seen: 2023-05 |
| Azure Pipelines, numpy/numpy | 3 completed builds total in the reachable recent window, tied to only 2 PRs: #30412 ("BLD: Add Android support" -- a build-system change, not a logic defect) and #30243 ("BUG: Add missing PyErr_Occurred() check to fast-path" -- a real logic fix, but its PR body has no linked issue (no independently-written bug report) and only ONE build exists for it (succeeded; no failing run to contrast) |

GitHub's own REST/search API (unauthenticated, public data) works fine for PR text, diffs and linked issues --
that part is not the blocker. Three real numpy bug-fix PRs with linked issues were found this way (e.g. PR
#32738 fixes issue #32700 "`_array_converter.as_arrays()` can segfault..."; PR #32679 fixes issues #30917 and
#18527), but NONE of them have a matching Azure Pipelines build -- their CI ran on GitHub Actions, whose logs
this environment cannot read without authentication.

## Conclusion

Real PR text, diffs and independently-written issue descriptions ARE obtainable without authentication. A CI
LOG for the SAME pull request is not, for the well-documented bug-fix PRs found: the CI systems that were open
without authentication either carry no code-logic defects (conda-forge recipes) or have stopped covering the
repositories checked (pandas, scipy) or cover them too sparsely to supply a real pull request that has both a
genuine linked bug report and an accessible failing-or-passing CI log (numpy: 1 usable build, no linked issue,
no failing run).

This meets the user's stop condition 1 ("real PR data cannot be sufficiently collected"): a matched
(PR + CI log + independent human defect description) triple could not be assembled at any usable n without
either (a) authenticated GitHub access (a token was not available in this environment) or (b) a much larger,
unbounded search across many more repositories, which risks assembling a haphazard sample and was not run.

Per the user's instruction ("無理に数値を作らない" / do not force a number), Phase B was NOT run. No real-PR
token-reduction, evidence or detection number is reported. Options for the user, if this is wanted next:
provide a GitHub personal access token (unblocks Actions logs for essentially any public repo with real,
well-documented bug-fix PRs); or accept AI-drafted candidate ground truth with the same explicit caveats used
in the ai-code-reviewer project's AI-reviewer precedent (never presented as human-equivalent); or name specific
real PRs to use.
