"""Data model shared by the pipeline stages.

A `Case` is one review input (a small repository checkout + the diff that
changes it + the PR text + optional CI output) together with the planted
defect and the evidence that a compressed request must not lose. A `Bundle`
is what the stages transform: the context as it would be sent, before it is
rendered to text.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Any


@dataclass(frozen=True)
class Defect:
    """The planted defect a review must find."""

    file: str
    line: int  # 1-based, in the head version of `file`
    tolerance: int
    keywords: tuple[str, ...]  # any one of these must appear in the finding text


@dataclass(frozen=True)
class Case:
    case_id: str
    family: str
    description: str
    pr_title: str
    pr_body: str
    repo_files: dict[str, str]  # head checkout: path -> text
    changed: tuple[tuple[str, str], ...]  # (filename, unified-diff patch)
    test_output: str | None
    defect: Defect
    required_evidence: tuple[str, ...]  # substrings that must survive into the request

    @staticmethod
    def from_dict(d: dict[str, Any]) -> Case:
        df = d["defect"]
        return Case(
            case_id=d["case_id"],
            family=d["family"],
            description=d["description"],
            pr_title=d["pr"]["title"],
            pr_body=d["pr"]["body"],
            repo_files=dict(d["repo_files"]),
            changed=tuple((c["filename"], c["patch"]) for c in d["changed"]),
            test_output=d.get("test_output"),
            defect=Defect(df["file"], df["line"], df["tolerance"], tuple(df["keywords"])),
            required_evidence=tuple(d["required_evidence"]),
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "case_id": self.case_id,
            "family": self.family,
            "description": self.description,
            "pr": {"title": self.pr_title, "body": self.pr_body},
            "repo_files": dict(sorted(self.repo_files.items())),
            "changed": [{"filename": f, "patch": p} for f, p in self.changed],
            "test_output": self.test_output,
            "defect": {
                "file": self.defect.file,
                "line": self.defect.line,
                "tolerance": self.defect.tolerance,
                "keywords": list(self.defect.keywords),
            },
            "required_evidence": list(self.required_evidence),
        }


@dataclass(frozen=True)
class Related:
    """One related file as it will be shown.

    `content is None` means the entry is listed but its text is not sent
    (`note` says why). An entry is never silently deleted by the budget,
    dedup or staging stages -- only by retrieval's own symbol filter, which
    is the one stage whose job is to remove entries.
    """

    path: str
    relation: str  # "imports" | "imported_by"
    symbols: tuple[str, ...]
    names: tuple[str, ...]  # imported names on the edges to this file (evidence for windowing)
    confirmed: bool  # some edge's name appears in the diff's added/removed lines
    content: str | None
    note: str | None = None


@dataclass(frozen=True)
class Bundle:
    pr_title: str
    pr_body: str
    patches: tuple[tuple[str, str], ...]
    related: tuple[Related, ...]
    test_output: str | None
    include_schema_example: bool = True
    log: tuple[str, ...] = field(default=())

    def with_log(self, line: str, **changes: Any) -> Bundle:
        return replace(self, log=self.log + (line,), **changes)
