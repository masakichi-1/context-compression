"""Evidence-preserving reduction of a CI log.

One rule, nothing learned, no model:

    A run of `min_run` or more consecutive lines that have the SAME FORM and carry no
    failure text is replaced by its first line plus one marker line saying how many
    lines were left out. Every other line is kept, verbatim and in order.

So a line is removed only when it is a repetition of the line before it (a
"test_case_0001 PASSED, test_case_0002 PASSED, ..." block, a heartbeat, a progress
line). A unique line is never removed. A line with failure text is never removed,
whether or not it repeats. The last non-empty line (the CI result) is never removed.

"Same form" = equal after digit runs are replaced by '#', except a number written
directly after '=' (queue=0, lag=97ms) which is treated as a value and kept, so a
metric that changes breaks the run.

"Failure text" is deliberately over-inclusive (a false hit only keeps a line that could
have been dropped): see `is_signal`.

This is the only compression axis of the CI-log experiment. The evidence check that
judges it lives in quality.py and is written separately and more broadly, so that the
compressor cannot pass by construction.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

DEFAULT_MIN_RUN = 4

_SIGNAL_WORDS = (
    "fail", "error", "exception", "traceback", "assert", "panic", "fatal", "critical", "abort", "segfault",
    "segmentation", "crash", "timed out", "timeout", "time-out", "denied", "refused", "not found", "unhandled",
    "uncaught", "non-zero", "nonzero", "killed",
)
_SIGNAL_PATTERNS = (
    re.compile(r"^\s*E\s"),  # pytest: the error lines of a failure block
    re.compile(r"^\s*>\s"),  # pytest: the statement that failed
    re.compile(r"\b\d+\s+(?:passed|failed|errors?|skipped|xfailed|xpassed|deselected)\b", re.I),  # result summaries
    re.compile(r"\bran\s+\d+\s+tests?\b", re.I),
    re.compile(r"\bexit(?:ed)?\b[^\n]{0,20}\d|\b(?:return|status)\s*code\b|\breturncode\b", re.I),
    re.compile(r"\.\w{1,6}:\d+(?::\d+)?[:\s]"),  # file:line[:col] references (compiler, linter, traceback)
    re.compile(r"short test summary", re.I),  # pytest's section of failed tests (a bare "summary" is too common in paths)
)

# A number is a "variable part" of a line unless it is written directly after '=' (or continues a number).
_VARIABLE = re.compile(r"(?<![=\d.])\d+(?:\.\d+)?")


def is_signal(line: str) -> bool:
    """True if the line carries failure text (or a result / exit code / file:line reference)."""
    low = line.lower()
    if any(w in low for w in _SIGNAL_WORDS):
        return True
    return any(p.search(line) for p in _SIGNAL_PATTERNS)


def shape(line: str) -> str:
    """The form of a line: its text with the variable numbers replaced by '#'."""
    return _VARIABLE.sub("#", line.rstrip())


def marker(omitted: int) -> str:
    noun = "line" if omitted == 1 else "lines"
    return f"[... {omitted} more routine {noun} of the same form as the line above omitted; none of them reports a failure ...]"


@dataclass(frozen=True)
class CiLogResult:
    text: str
    original_lines: int
    kept_lines: int
    runs: tuple[tuple[int, int], ...]  # (0-based index of the run's first line, run length) for every collapsed run

    @property
    def omitted_lines(self) -> int:
        return sum(length - 1 for _start, length in self.runs)


def compress(text: str, *, min_run: int = DEFAULT_MIN_RUN) -> CiLogResult:
    """Collapse repeated routine lines; keep everything else. Never returns more characters than it was given."""
    if min_run < 2:
        raise ValueError("min_run must be at least 2")
    lines = text.split("\n")
    n = len(lines)
    last = max((i for i, ln in enumerate(lines) if ln.strip()), default=-1)
    keep_always = [i == last or not ln.strip() or is_signal(ln) for i, ln in enumerate(lines)]
    forms = [None if keep_always[i] else shape(ln) for i, ln in enumerate(lines)]

    out: list[str] = []
    runs: list[tuple[int, int]] = []
    i = 0
    while i < n:
        if keep_always[i]:
            out.append(lines[i])
            i += 1
            continue
        j = i + 1
        while j < n and not keep_always[j] and forms[j] == forms[i]:
            j += 1
        length = j - i
        note = marker(length - 1)
        saved = sum(len(ln) + 1 for ln in lines[i + 1:j])
        if length >= min_run and saved > len(note) + 1:
            out += [lines[i], note]
            runs.append((i, length))
        else:
            out += lines[i:j]
        i = j
    return CiLogResult("\n".join(out), n, len(out), tuple(runs))
