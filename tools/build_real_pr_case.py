"""Build one real-PR evaluation Case from a real, merged GitLab merge request that fixes a
real, independently-reported bug (Phase B, 2026-09-22).

No new compression mechanism, no change to model.py/quality.py/prompt.py/stages.py. This is a
DATA ADAPTER only: it turns real, fetched GitLab artifacts into the same `Case` JSON shape
`dataset.py`'s synthetic generator produces, so the existing, UNCHANGED pipeline/quality code can
run on it exactly as it runs on the synthetic dataset.

Methodology (see results/ci_log/phase5/*/final_report.md for the full disclosure):

The existing system prompt (prompt.py, unchanged) says the reviewer should "report only real
defects that this change introduces or exposes" -- it expects a diff that ADDS a problem, not one
that fixes one. A real merged bug-fix MR runs the other way (buggy -> fixed). To use the existing,
unmodified `quality.score()` (which checks for a finding at `defect.file`/`defect.line` naming
`defect.keywords`) without touching detection_logic, this script REVERSES the real fix diff:

    Case.repo_files (materialized "head" checkout) = the REAL pre-fix (buggy) file content
    Case.changed[i].patch                          = unified_diff(fixed_text -> buggy_text)
    defect.file / defect.line                       = where the real bug was, in the buggy text
    defect.keywords / required_evidence              = hand-picked from the REAL, independently
                                                        written linked issue's own text, decided
                                                        BEFORE any model call, never from a model's
                                                        own answer

Every byte of code and every word of the defect description is real and historical -- only the
narrative direction (which side of history is "head") is a deliberate, disclosed choice made to
fit the existing "diff introduces a defect" evaluation frame.

Usage: see build_case() below; driven by a small per-case recipe dict (hand-curated after reading
the real issue text), not run standalone from argv.
"""

from __future__ import annotations

import difflib
import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote

UA = {"User-Agent": "context-compression-real-pr/1.0 (research; read-only)"}
TIMEOUT = 60


def _get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=TIMEOUT) as r:
        return r.read()


def get_json(url: str) -> Any:
    return json.loads(_get(url))


def enc(path: str) -> str:
    return quote(path, safe="")


@dataclass(frozen=True)
class GitLabRef:
    instance: str  # e.g. "https://gitlab.gnome.org"
    project: str  # path_with_namespace, e.g. "GNOME/meld"

    @property
    def api(self) -> str:
        return f"{self.instance}/api/v4/projects/{enc(self.project)}"


def fetch_mr(ref: GitLabRef, iid: int) -> dict:
    return get_json(f"{ref.api}/merge_requests/{iid}")


def fetch_changes(ref: GitLabRef, iid: int) -> dict:
    try:
        return get_json(f"{ref.api}/merge_requests/{iid}/diffs?per_page=100")
    except urllib.error.HTTPError:
        return get_json(f"{ref.api}/merge_requests/{iid}/changes")["changes"]


def fetch_issue(ref: GitLabRef, issue_iid: int) -> dict:
    return get_json(f"{ref.api}/issues/{issue_iid}")


def fetch_pipelines(ref: GitLabRef, iid: int) -> list[dict]:
    """Pipelines for this MR. NOTE: `project_id` on each pipeline is the pipeline's OWN project, which is
    often the CONTRIBUTOR'S FORK, not `ref.project` -- use `resolve_project_path` + that id for jobs/traces,
    not `ref` directly."""
    return get_json(f"{ref.api}/merge_requests/{iid}/pipelines")


def resolve_project_path(instance: str, project_id: int) -> str:
    return get_json(f"{instance}/api/v4/projects/{project_id}")["path_with_namespace"]


def fetch_jobs(instance: str, project_id: int, pipeline_id: int) -> list[dict]:
    return get_json(f"{instance}/api/v4/projects/{project_id}/pipelines/{pipeline_id}/jobs?per_page=100")


def fetch_trace(instance: str, project_path: str, job_id: int) -> str:
    """The REST API's `/jobs/:id/trace` needs auth even on fully public projects (verified: 401 on
    gitlab.com, gitlab.gnome.org, gitlab.freedesktop.org, invent.kde.org). The web UI's raw-log route
    (`/<namespace>/<project>/-/jobs/:id/raw`) is what a browser uses to show the same text and IS reachable
    unauthenticated for a public project -- verified with a real curl on all four instances above."""
    with urllib.request.urlopen(
        urllib.request.Request(f"{instance}/{project_path}/-/jobs/{job_id}/raw", headers=UA), timeout=TIMEOUT
    ) as r:
        raw = r.read()
    return raw.decode("utf-8", errors="replace").replace("\r\n", "\n")


def fetch_file_raw(ref: GitLabRef, path: str, sha: str) -> str:
    raw = _get(f"{ref.api}/repository/files/{enc(path)}/raw?ref={sha}")
    return raw.decode("utf-8", errors="replace")


def fetch_tree(ref: GitLabRef, sha: str, path: str = "", recursive: bool = True) -> list[dict]:
    out: list[dict] = []
    page = 1
    while True:
        url = f"{ref.api}/repository/tree?ref={sha}&per_page=100&page={page}&recursive={'true' if recursive else 'false'}"
        if path:
            url += f"&path={enc(path)}"
        chunk = get_json(url)
        if not chunk:
            break
        out += chunk
        if len(chunk) < 100:
            break
        page += 1
    return out


_TEXT_SUFFIXES = (
    ".py", ".pyi", ".js", ".jsx", ".ts", ".tsx", ".c", ".h", ".cc", ".cpp", ".hpp", ".cxx", ".hh",
    ".java", ".cs", ".go",
)


def build_repo_slice(
    ref: GitLabRef, sha: str, changed_paths: list[str], *, max_files: int = 300, max_bytes: int = 3_000_000,
) -> dict[str, str]:
    """A bounded, real slice of the repo at `sha`: the directories containing the changed files,
    breadth-first outward by directory distance, capped by file count and total bytes. This is a
    disclosed practicality limit (the real project's own materialize()/build_graph() step still
    scans exactly this slice, unmodified) -- it is not a synthetic substitute for the files
    themselves, every file fetched is the real blob at the real commit.
    """
    changed_dirs = sorted({str(Path(p).parent).replace("\\", "/") for p in changed_paths})
    roots = sorted({d.split("/")[0] for d in changed_dirs if d != "."})
    seen_dirs: set[str] = set()
    candidates: list[str] = []
    for root in (roots or [""]):
        for entry in fetch_tree(ref, sha, path=root, recursive=True):
            if entry["type"] != "blob":
                continue
            p = entry["path"]
            if not p.endswith(_TEXT_SUFFIXES):
                continue
            candidates.append(p)

    def distance(p: str) -> int:
        d = str(Path(p).parent).replace("\\", "/")
        best = 999
        for cd in changed_dirs:
            a, b = d.split("/"), cd.split("/")
            common = 0
            for x, y in zip(a, b):
                if x != y:
                    break
                common += 1
            best = min(best, (len(a) - common) + (len(b) - common))
        return best

    candidates = sorted(set(candidates) | set(changed_paths), key=lambda p: (distance(p), p))

    out: dict[str, str] = {}
    total = 0
    for p in candidates:
        if len(out) >= max_files or total >= max_bytes:
            break
        try:
            text = fetch_file_raw(ref, p, sha)
        except urllib.error.HTTPError:
            continue
        if len(text.encode("utf-8")) > 400_000:  # skip single huge generated files
            continue
        out[p] = text
        total += len(text.encode("utf-8"))
    for p in changed_paths:  # changed files are mandatory even if the size cap would have skipped them
        if p not in out:
            try:
                out[p] = fetch_file_raw(ref, p, sha)
            except urllib.error.HTTPError:
                pass
    return out


def reverse_patch(filename: str, fixed_text: str, buggy_text: str) -> str:
    """unified_diff(fixed -> buggy), same helper shape as dataset.py's _patch(), so the shown
    diff reads as "this change introduces the (real, historical) bug"."""
    return "".join(
        difflib.unified_diff(
            fixed_text.splitlines(keepends=True), buggy_text.splitlines(keepends=True),
            fromfile=f"a/{filename}", tofile=f"b/{filename}", n=3,
        )
    )


def build_case(
    *,
    case_id: str,
    ref: GitLabRef,
    mr_iid: int,
    primary_file: str,
    defect_line_in_buggy_text: int,
    defect_tolerance: int,
    defect_keywords: tuple[str, ...],
    required_evidence: tuple[str, ...],
    description: str,
    test_output: str | None,
    diff_paths: list[str] | None = None,
    max_repo_files: int = 300,
    max_repo_bytes: int = 3_000_000,
) -> dict:
    """Fetch everything and assemble one Case dict (Case.to_dict() shape). `defect_line_in_buggy_text`,
    `defect_keywords`, `required_evidence` and `test_output` are hand-decided by the caller (see the
    module docstring) -- this function does no judgment, only fetching and format conversion.

    `diff_paths`, if given, restricts which of the MR's changed files are shown (reversed) as "the
    change under review" -- e.g. to exclude a companion test file the real MR added, so the model
    reviews only the real source-code change, not "a test was un-added". The repo slice (related-file
    retrieval) still scans starting from ALL real changed files' directories either way; this only
    controls what appears in the diff section of the prompt."""
    mr = fetch_mr(ref, mr_iid)
    diff_refs = mr["diff_refs"]
    base_sha, head_sha = diff_refs["base_sha"], diff_refs["head_sha"]  # base=merge-base (pre-fix), head=MR tip (post-fix)
    changes = fetch_changes(ref, mr_iid)
    changes_list = changes["diffs"] if isinstance(changes, dict) and "diffs" in changes else changes
    all_changed_paths = [c["new_path"] for c in changes_list if not c.get("deleted_file")]
    shown_paths = diff_paths if diff_paths is not None else all_changed_paths

    fixed_texts = {p: fetch_file_raw(ref, p, head_sha) for p in shown_paths}  # post-fix, real
    buggy_texts = {p: fetch_file_raw(ref, p, base_sha) for p in shown_paths}  # pre-fix, real

    repo_slice = build_repo_slice(ref, base_sha, all_changed_paths, max_files=max_repo_files, max_bytes=max_repo_bytes)
    repo_slice.update(buggy_texts)  # the mandatory shown-as-changed files, pre-fix (buggy) version

    changed_patches = tuple(
        (p, reverse_patch(p, fixed_texts[p], buggy_texts[p])) for p in shown_paths
    )

    return {
        "case_id": case_id,
        "family": "real_pr",
        "description": description,
        "pr": {"title": mr["title"], "body": mr.get("description") or ""},
        "repo_files": repo_slice,
        "changed": [{"filename": p, "patch": patch} for p, patch in changed_patches],
        "test_output": test_output,
        "defect": {
            "file": primary_file, "line": defect_line_in_buggy_text, "tolerance": defect_tolerance,
            "keywords": list(defect_keywords),
        },
        "required_evidence": list(required_evidence),
        "_real_pr_provenance": {
            "instance": ref.instance, "project": ref.project, "mr_iid": mr_iid,
            "mr_web_url": mr.get("web_url"), "base_sha": base_sha, "head_sha": head_sha,
            "repo_slice_files": len(repo_slice), "repo_slice_bytes": sum(len(t.encode("utf-8")) for t in repo_slice.values()),
        },
    }


if __name__ == "__main__":
    raise SystemExit("build_real_pr_case.py is a library driven by a per-case recipe, not a CLI entry point")
