# Phase B feasibility — UPDATE (2026-09-22): real PR + real CI log + real defect, RESOLVED via GitLab

Earlier feasibility checks (`results/ci_log/phase2/20260921T181637Z/real_pr_feasibility.md`,
`results/ci_log/phase3/20260922T032720Z/`) concluded Phase B was blocked: GitHub Actions logs need
authentication (403 on both whole-run and per-job downloads), and the public CI systems checked at
the time (Travis, CircleCI, Jenkins, Azure Pipelines on pandas/scipy/numpy) either lacked
code-logic defects, had gone stale, or had too few builds to match a real, independently-reported
bug to a real CI log. That conclusion is UNCHANGED for those specific sources.

## What changed this time

The task explicitly permitted trying other public CI systems ("Azure Pipelines等"). GitLab-hosted
projects were checked and, after one real obstacle was found and fixed, turned out to work:

1. **GitLab MRs, issues and diffs are public and unauthenticated** on gitlab.gnome.org,
   gitlab.freedesktop.org, gitlab.com and invent.kde.org (verified with real `curl` calls).
2. **The documented job-trace REST endpoint is NOT accessible without auth**: `GET
   /api/v4/projects/{id}/jobs/{job_id}/trace` returned `401 Unauthorized` on every one of the 4
   instances above, even for fully public projects with public pipeline/job metadata. This was
   verified directly (not assumed) before concluding anything.
3. **Fix found and verified**: the GitLab web UI's raw-log route,
   `GET {instance}/{project_path}/-/jobs/{job_id}/raw` (a 302 redirect to a signed, public,
   no-auth CDN URL), returns the same real log text with zero authentication. Verified with real
   `curl -sL` calls returning real, non-trivial content (12KB-1.3MB) on all 4 instances. The
   project that owns the pipeline/job must be resolved correctly -- for a merge request this is
   often the CONTRIBUTOR'S FORK, not the target project, found via the pipeline object's own
   `project_id`.

This single fix unblocked candidate collection; see `tools/build_real_pr_case.py`'s
`fetch_trace`/`resolve_project_path` for the implementation.

## Candidate collection (delegated research + independent verification)

A background research pass across the 4 instances (plus a check of salsa.debian.org, which yielded
nothing usable -- Debian packaging repos, not upstream application source) found **23 candidate
merged MRs** meeting all of: merged, diff fetchable, linked issue or substantive MR description
fetchable (13/20 issue-linked cases have a reporter confirmed different from the MR author; 3 cases
had no GitLab issue link and used the MR's own description per the task's fallback clause), real
non-empty CI job trace fetchable (via the `/raw` route above), real application/library source code
(not a data/config-only file), and a bounded diff size (target: 1-6 files, under ~400 lines).

Languages found: C (14), Python (4), JavaScript (2), C++ (2), Go (1). No Java, C# or TypeScript
candidate was found within the search budget -- TypeScript searches on gitlab.com only turned up
stale (2020-2022) projects with expired traces; Java/C# were not found on any of the 5 instances
checked. C ended up dominant because libinput/nautilus/pipewire happened to have unusually long
job-trace retention (`artifacts:expire_in` in their `.gitlab-ci.yml`), while several otherwise-good
candidates (GNOME/meld, gjs, gnome-builder, eog, evince, pitivi) were dropped purely because their
job traces had already expired by the time of this research -- a retention issue, not an auth
issue. Other exclusions: `.lang`/`.ini` data-file-only changes (not code), oversized diffs, and
Vala-language projects (outside the adapter's supported language set).

Full candidate table, one-line bug descriptions and the complete negative-results log are preserved
at `C:\Users\dev\AppData\Local\Temp\claude\C--Users-dev\306c710c-35ed-4e2b-8af6-8c6cac9e6147\scratchpad\real_pr_candidates\SHORTLIST.md`
(a session scratch path, not part of this results directory, but referenced here for
reproducibility since it is where the raw fetched artifacts -- `mr.json`, `diff.json`, `issue.json`,
`pipeline.json`, `jobs.json`, `trace.log`, `meta.json` per candidate -- were saved).

## From 23 candidates to 21 evaluated cases

2 candidates were excluded when building cases (see `../tools/build_real_pr_case.py`'s recipe,
`build_phase5_cases.py` in this run's provenance): `pipewire!2935`'s v4l2 enumerate/filter function
was in fact a large rewrite spanning ~10 hunks and 337 lines, and `libinput!1414` renamed a struct
across 5 files (287 lines) -- both too large/diffuse to honestly assign a single defect location.
This was a case-design judgment call, not a fetch or auth failure; both candidates' raw artifacts
remain in the scratch directory above.

## Case construction methodology (why the diff is reversed)

The existing system prompt (`prompt.py`, unchanged) asks the reviewer to find a defect the shown
diff "introduces or exposes" -- a real merged bug-FIX diff runs the other direction (buggy ->
fixed). To use the existing, unmodified `quality.score()` without touching detection_logic, each
case's diff is the REAL historical fix, REVERSED (`tools/build_real_pr_case.py::reverse_patch`):
the materialized "head" checkout is the real PRE-FIX (buggy) file content, and the shown patch is
`unified_diff(fixed_text, buggy_text)`, so it reads as "this change introduces the (real,
historical) bug." Every byte of code is real; only the narrative direction is a deliberate,
disclosed choice. Defect location (file + line + tolerance) is read directly off the real diff's
hunk headers; defect keywords and case descriptions were hand-picked by the evaluator from each
issue's or MR's own independently-written text, before any model call, and are recorded per case in
`build_phase5_cases.py`'s `RECIPE` list (kept in the session scratchpad, referenced here; the
resulting `defect` field is saved verbatim in each `cases/RPR-*.json`).

## Result

Phase B RAN, on 21 real, verified cases, with 0 API errors across 168 trials. See
`final_report.md` for the measured results. This does not retroactively unblock the earlier
GitHub-Actions-specific blocker (still true, still documented in phase2/3's feasibility docs) --
it is a different, independently-verified path that happened to work.
