"""Render a Bundle to the (system, user) text that is sent to the model.

The prompt is this project's own; it mirrors the sections the reviewer
product sends (PR text, diffs, related files, CI output) without importing
the product's prompt module. Whatever the pipeline decided is shown here
verbatim -- nothing in this file shortens anything.
"""

from __future__ import annotations

from context_compression.model import Bundle

_SCHEMA = (
    'Respond with a single JSON object of the form {"findings": [{"file": string, "line": integer, '
    '"severity": "low"|"medium"|"high"|"critical", "description": string}]}. '
    '"line" is the line number in the NEW version of the file. Report at most 5 findings. '
    'Return {"findings": []} if the change is correct.'
)

_EXAMPLE = (
    "Example of a valid response:\n"
    '{"findings": [{"file": "app/example.py", "line": 12, "severity": "high", '
    '"description": "Dereferences the result of lookup() without checking for None."}]}'
)

_INSTRUCTIONS = (
    "You are a meticulous code reviewer. Review the pull request below. Report only real defects that this "
    "change introduces or exposes, and cite the file and line where the defect is. Related files are shown "
    "read-only for reference; they are not part of the change. Use them to check how the changed code "
    "interacts with the code around it."
)


def system_prompt(*, include_schema_example: bool) -> str:
    parts = [_INSTRUCTIONS, _SCHEMA]
    if include_schema_example:
        parts.append(_EXAMPLE)
    return "\n\n".join(parts)


def _fence(lang: str, text: str) -> str:
    return f"```{lang}\n{text.rstrip(chr(10))}\n```"


def user_prompt(bundle: Bundle) -> str:
    out: list[str] = ["## Pull request", f"Title: {bundle.pr_title}", "Description:", bundle.pr_body, ""]
    out.append("## Changed files (unified diff)")
    for filename, patch in bundle.patches:
        out += [f"### {filename}", _fence("diff", patch), ""]
    if bundle.related:
        out.append("## Related files (read-only reference)")
        for r in bundle.related:
            sym = f"; symbols: {', '.join(r.symbols)}" if r.symbols else ""
            out.append(f"### {r.path} ({r.relation}{sym})")
            if r.content is None:
                out.append(f"(content not shown: {r.note})")
            else:
                out.append(_fence("python", r.content))
            out.append("")
    if bundle.test_output:
        out += ["## CI test output", _fence("text", bundle.test_output), ""]
    return "\n".join(out)


def render(bundle: Bundle) -> tuple[str, str]:
    return system_prompt(include_schema_example=bundle.include_schema_example), user_prompt(bundle)
