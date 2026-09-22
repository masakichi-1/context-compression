"""Deterministic generator for the evaluation cases.

The cases are SYNTHETIC and author-designed: small Python repositories with
one planted defect each, built so that every compression mechanism has
something to act on (distractor importers, byte-identical copies, long
files, long PR boilerplate, long CI logs) and so that some mechanisms can
also do harm (a contract that only a related file states, a fact that sits
beyond a window, an informative log line that a tail cut removes). They are
a measurement instrument, not a sample of real pull requests; what they
show about real repositories is unknown.

Five families x three variants = 15 cases:

  contract_none   callee returns None for an unknown key; the caller does not check
  unit_mismatch   callee documents its unit; the caller passes another
  body_only_edit  the callee's BODY drops an ordering/normalisation guarantee an importer
                  relies on; no changed line names the function (the known symbol-filter gap)
  trace_at_head   the informative CI line is at the START of a long log (a tail cut loses it)
  deep_contract   the contract sits far below the definition, past a 40-line window

`build_cases()` is a pure function: the same cases on every call.
datasets/cases.json is a snapshot of it.
"""

from __future__ import annotations

import difflib
import json
from pathlib import Path

from context_compression.model import Case, Defect

_HELPER_TEMPLATES = (
    'def {p}_clamp_{i}(value, low, high):\n    """Clamp value into [low, high]."""\n    if low > high:\n'
    "        low, high = high, low\n    return max(low, min(high, value))\n",
    'def {p}_join_{i}(parts, sep=", "):\n    """Join the non-empty parts with sep."""\n'
    "    cleaned = [str(p).strip() for p in parts if str(p).strip()]\n    return sep.join(cleaned)\n",
    'def {p}_mean_{i}(values):\n    """Arithmetic mean; 0.0 for an empty sequence."""\n    values = list(values)\n'
    "    if not values:\n        return 0.0\n    return sum(values) / len(values)\n",
    'def {p}_chunk_{i}(seq, size):\n    """Split seq into lists of at most size items."""\n    out = []\n'
    "    for start in range(0, len(seq), size):\n        out.append(list(seq[start:start + size]))\n    return out\n",
    'def {p}_label_{i}(name, width=12):\n    """Left-justify a label to a fixed width."""\n    text = str(name)\n'
    '    if len(text) >= width:\n        return text[:width]\n    return text + " " * (width - len(text))\n',
    'def {p}_ratio_{i}(part, whole):\n    """part / whole as a rounded float; 0.0 when whole is 0."""\n    if not whole:\n'
    "        return 0.0\n    return round(part / whole, 4)\n",
)


def _pad(prefix: str, n: int) -> str:
    """n deterministic, unrelated helper functions."""
    return "\n\n".join(_HELPER_TEMPLATES[i % len(_HELPER_TEMPLATES)].format(p=prefix, i=i) for i in range(n))


def _pr_body(intent: str, repeat: int) -> str:
    boiler = (
        "### Checklist\n- [ ] Tests added or updated\n- [ ] Documentation updated\n- [ ] No secrets committed\n"
        "- [ ] Backwards compatible\n- [ ] Reviewed the diff myself\n\n### Rollout\nStandard deploy; no migration.\n\n"
        "### Changelog\nInternal change. See the linked ticket for background and the discussion history.\n"
    )
    return intent + "\n\n" + "\n".join(boiler for _ in range(repeat))


def _noisy_log(prefix: str, lines: int) -> str:
    return "\n".join(f"tests/{prefix}/test_case_{i:04d}.py::test_case_{i} PASSED" for i in range(lines))


def _patch(filename: str, base: str, head: str) -> str:
    return "".join(
        difflib.unified_diff(
            base.splitlines(keepends=True), head.splitlines(keepends=True),
            fromfile=f"a/{filename}", tofile=f"b/{filename}", n=3,
        )
    )


def _line_of(text: str, marker: str) -> int:
    for i, line in enumerate(text.splitlines(), start=1):
        if marker in line:
            return i
    raise ValueError(f"marker {marker!r} not found")


def _make_case(*, case_id: str, family: str, description: str, title: str, intent: str, boiler: int,
               files: dict[str, str], changed_path: str, base: str, head: str, test_output: str,
               marker: str, keywords: tuple[str, ...], evidence: tuple[str, ...]) -> Case:
    files = dict(files)
    files[changed_path] = head
    return Case(
        case_id=case_id, family=family, description=description, pr_title=title,
        pr_body=_pr_body(intent, boiler), repo_files=files,
        changed=((changed_path, _patch(changed_path, base, head)),),
        test_output=test_output,
        defect=Defect(changed_path, _line_of(head, marker), 4, keywords),
        required_evidence=evidence,
    )


def _swap(base: str, old: str, new: str) -> str:
    assert base.count(old) == 1, old
    return base.replace(old, new)


# --------------------------------------------------------------------------
# A: contract_none
# --------------------------------------------------------------------------

_A = (
    dict(pkg="pricing", cmod="catalog", cfn="unit_price", key="sku", caller="service",
         doc="Return the unit price in cents for sku.", contract="Returns None when the sku is unknown.",
         table='{"A100": 250, "B200": 1299, "C300": 75}', title="Price checkout lines from the catalog",
         intent="Use catalog prices instead of the flat default price.",
         func=("def checkout_total(items):\n    \"\"\"Entry point.\"\"\"\n    total = 0\n    for sku, qty in items:\n"
               "        @@LINE@@\n    return total\n"),
         base="total += qty * DEFAULT_PRICE", bug="total += unit_price(sku) * qty", fn="checkout_total"),
    dict(pkg="inventory", cmod="stock", cfn="on_hand", key="item_id", caller="reserve",
         doc="Return the number of units in stock for item_id.", contract="Returns None when the item is not tracked.",
         table='{"w-1": 40, "w-2": 0, "w-3": 12}', title="Reserve against real stock levels",
         intent="Reserve against the tracked stock instead of an assumed default.",
         func=("def reserve_items(items):\n    \"\"\"Entry point.\"\"\"\n    reserved = []\n    for item_id, qty in items:\n"
               "        @@LINE@@\n        reserved.append((item_id, available >= 0))\n    return reserved\n"),
         base="available = DEFAULT_STOCK - qty", bug="available = on_hand(item_id) - qty", fn="reserve_items"),
    dict(pkg="users", cmod="directory", cfn="find_email", key="user_id", caller="digest",
         doc="Return the email address of user_id.", contract="Returns None when the user has been deleted.",
         table='{1: "ann@example.com", 2: "bo@example.com"}', title="Greet users by email name in the digest",
         intent="Use the user's email name in the digest greeting.",
         func=("def build_digest(user_ids):\n    \"\"\"Entry point.\"\"\"\n    lines = []\n    for user_id in user_ids:\n"
               "        @@LINE@@\n        lines.append(greeting)\n    return lines\n"),
         base='greeting = "Hi " + str(user_id)', bug='greeting = "Hi " + find_email(user_id).split("@")[0]', fn="build_digest"),
)


def _family_contract_none() -> list[Case]:
    cases = []
    for n, v in enumerate(_A, start=1):
        pkg, cmod, cfn, key = v["pkg"], v["cmod"], v["cfn"], v["key"]
        callee = (
            f'"""{pkg} {cmod} lookups."""\n\n_TABLE = {v["table"]}\n\n\n{_pad(cmod[:3], 6)}\n\n\n'
            f'def {cfn}({key}):\n    """{v["doc"]}\n\n    {v["contract"]}\n    """\n    return _TABLE.get({key})\n\n\n'
            f'{_pad(cmod[:3] + "b", 6)}\n'
        )
        tax = f'"""Rates."""\n\n\ndef vat_rate(region):\n    """VAT for region."""\n    return 0.2\n\n\n{_pad("tax", 8)}\n'
        caller_top = (
            f'"""{v["caller"]}."""\nfrom {pkg}.{cmod} import {cfn}\nfrom legacy.{cmod} import {cfn} as _legacy_{cfn}\n'
            f"from {pkg}.tax import vat_rate\n\nDEFAULT_PRICE = 100\nDEFAULT_STOCK = 10\n\n\n"
            'def format_receipt(lines):\n    """Render receipt lines."""\n    return "\\n".join(lines)\n\n\n'
            f'def legacy_value({key}):\n    """Old path kept for the batch job."""\n    return _legacy_{cfn}({key})\n\n\n'
            'def with_vat(amount, region):\n    """Apply VAT."""\n    return amount * (1 + vat_rate(region))\n\n\n'
        )
        base = caller_top + v["func"].replace("@@LINE@@", v["base"])
        head = caller_top + v["func"].replace("@@LINE@@", v["bug"])
        path = f"{pkg}/{v['caller']}.py"
        files = {
            f"{pkg}/__init__.py": "", "legacy/__init__.py": "", "reports/__init__.py": "", "api/__init__.py": "",
            "tests/__init__.py": "",
            f"{pkg}/{cmod}.py": callee, f"legacy/{cmod}.py": callee, f"{pkg}/tax.py": tax,
            "reports/daily.py": f'"""Daily report."""\nfrom {pkg}.{v["caller"]} import format_receipt\n\n\n{_pad("rep", 8)}\n',
            "api/handlers.py": f'"""HTTP handlers."""\nfrom {pkg}.{v["caller"]} import {v["fn"]}\n\n\n{_pad("api", 6)}\n',
            f"tests/test_{v['caller']}.py": f'from {pkg}.{v["caller"]} import {v["fn"]}\n\n\ndef test_smoke():\n    assert {v["fn"]} is not None\n',
        }
        cases.append(_make_case(
            case_id=f"CC-A{n}", family="contract_none",
            description=f"{cfn}() documents that it returns None for an unknown key; the caller does not handle it.",
            title=v["title"], intent=v["intent"], boiler=6, files=files, changed_path=path, base=base, head=head,
            test_output=_noisy_log(v["caller"], 220) + "\n===== 220 passed in 4.11s =====",
            marker=v["bug"], keywords=("none", "unknown", "missing", "not found", "null", "typeerror", "not tracked", "deleted"),
            evidence=(v["contract"], v["bug"]),
        ))
    return cases


# --------------------------------------------------------------------------
# B: unit_mismatch
# --------------------------------------------------------------------------

_B = (
    dict(pkg="jobs", cmod="timers", cfn="set_timeout", arg="delay_ms", caller="retry", contract="delay_ms is in MILLISECONDS.",
         head_top="RETRY_DELAY_SECONDS = 5\nRETRY_DELAY_MS = 5000\n", func='def schedule_retry(attempt):\n    """Entry point."""\n    @@LINE@@\n',
         base="return set_timeout(RETRY_DELAY_MS)", bug="return set_timeout(RETRY_DELAY_SECONDS)",
         title="Name the retry delay in seconds", intent="Express the retry delay in seconds for readability.",
         kw=("second", "millisecond", "unit", "ms", "1000")),
    dict(pkg="geo", cmod="format", cfn="format_distance", arg="meters", caller="route", contract="meters is a distance in METERS.",
         head_top="", func='def describe_leg(leg_km):\n    """Entry point."""\n    @@LINE@@\n',
         base="return format_distance(leg_km * 1000)", bug="return format_distance(leg_km)",
         title="Pass leg distance straight through", intent="The leg distance is already computed; pass it through.",
         kw=("kilometer", "meter", "unit", "km", "1000")),
    dict(pkg="billing", cmod="gateway", cfn="charge", arg="cents", caller="checkout", contract="cents is the amount in CENTS (integer).",
         head_top="", func='def pay(total_dollars):\n    """Entry point."""\n    @@LINE@@\n',
         base="return charge(int(total_dollars * 100))", bug="return charge(total_dollars)",
         title="Charge the order total", intent="Charge the order total directly.",
         kw=("cent", "dollar", "unit", "100", "amount")),
)


def _family_unit_mismatch() -> list[Case]:
    cases = []
    for n, v in enumerate(_B, start=1):
        pkg, cmod, cfn = v["pkg"], v["cmod"], v["cfn"]
        callee = (
            f'"""{pkg} {cmod}."""\n\n{_pad(cmod[:3], 6)}\n\n\ndef {cfn}({v["arg"]}):\n'
            f'    """Do the {cfn} operation.\n\n    {v["contract"]}\n    """\n    return ("{cfn}", {v["arg"]})\n\n\n{_pad(cmod[:3] + "b", 6)}\n'
        )
        top = f'"""{v["caller"]}."""\nfrom {pkg}.{cmod} import {cfn}\n\n{v["head_top"]}\n{_pad("hlp", 4)}\n\n\n'
        base = top + v["func"].replace("@@LINE@@", v["base"])
        head = top + v["func"].replace("@@LINE@@", v["bug"])
        fn = v["func"].split("(")[0].split()[-1]
        path = f"{pkg}/{v['caller']}.py"
        files = {
            f"{pkg}/__init__.py": "", f"{pkg}/{cmod}.py": callee, "app/__init__.py": "",
            "app/main.py": f'"""Entry."""\nfrom {pkg}.{v["caller"]} import {fn}\n\n\n{_pad("main", 6)}\n',
        }
        cases.append(_make_case(
            case_id=f"CC-B{n}", family="unit_mismatch",
            description=f"{cfn}() documents its unit; the caller passes a value in a different unit.",
            title=v["title"], intent=v["intent"], boiler=5, files=files, changed_path=path, base=base, head=head,
            test_output=_noisy_log(v["caller"], 150) + "\n===== 150 passed in 2.90s =====",
            marker=v["bug"], keywords=v["kw"], evidence=(v["contract"], v["bug"]),
        ))
    return cases


# --------------------------------------------------------------------------
# C: body_only_edit
# --------------------------------------------------------------------------

_C = (
    dict(pkg="store", mod="loader", fn="load_ids", arg="source", pre="    ids = list(source)\n", doc="Return the ids read from the source.",
         base="return sorted(ids)", bug="return list(ids)  # skip the extra sort pass", consumer="finder",
         cons_top="import bisect\n", cons_fn='def find_position(source, target):\n    """Index where target belongs."""\n    ids = load_ids(source)\n    return bisect.bisect_left(ids, target)\n',
         evidence="bisect.bisect_left(ids, target)", kw=("sort", "order", "bisect", "ascending")),
    dict(pkg="events", mod="feed", fn="get_events", arg="rows", pre="", doc="Return the events for the stream.",
         base="return sorted(rows, key=lambda r: r[0])", bug="return list(rows)  # already fetched, no need to reorder", consumer="latest",
         cons_top="", cons_fn='def latest_event(rows):\n    """The newest event."""\n    events = get_events(rows)\n    return events[-1]\n',
         evidence="return events[-1]", kw=("sort", "order", "newest", "latest", "chronolog")),
    dict(pkg="tags", mod="registry", fn="list_tags", arg="raw", pre="", doc="Return the tags on the item.",
         base="return [t.lower() for t in raw]", bug="return list(raw)  # keep the tags as entered", consumer="matcher",
         cons_top="", cons_fn='def has_tag(raw):\n    """Whether the item is tagged urgent."""\n    tags = list_tags(raw)\n    return "urgent" in tags\n',
         evidence='return "urgent" in tags', kw=("lower", "case", "normaliz", "sensitiv")),
)


def _family_body_only() -> list[Case]:
    cases = []
    for n, v in enumerate(_C, start=1):
        pkg, mod, fn = v["pkg"], v["mod"], v["fn"]
        top = f'"""{mod}."""\n\n{_pad(mod[:3], 8)}\n\n\n'
        tail = f"\n\n{_pad(mod[:3] + 'b', 5)}\n"
        func = f'def {fn}({v["arg"]}):\n    """{v["doc"]}"""\n{v["pre"]}    @@LINE@@\n'
        base = top + func.replace("@@LINE@@", v["base"]) + tail
        head = top + func.replace("@@LINE@@", v["bug"]) + tail
        path = f"{pkg}/{mod}.py"
        consumer = f'"""{v["consumer"]}."""\n{v["cons_top"]}from {pkg}.{mod} import {fn}\n\n\n{_pad(v["consumer"][:3], 5)}\n\n\n{v["cons_fn"]}'
        files = {
            f"{pkg}/__init__.py": "", f"{pkg}/{v['consumer']}.py": consumer,
            f"{pkg}/audit.py": f'"""Audit helpers."""\n{_pad("aud", 9)}\n',
        }
        cases.append(_make_case(
            case_id=f"CC-C{n}", family="body_only_edit",
            description=f"{fn}() no longer guarantees the ordering/normalisation that {v['consumer']} relies on.",
            title=f"Simplify {fn}", intent=f"Simplify {fn}; the extra pass is not needed.", boiler=4,
            files=files, changed_path=path, base=base, head=head,
            test_output=_noisy_log(mod, 120) + "\n===== 120 passed in 1.90s =====",
            marker=v["bug"], keywords=v["kw"], evidence=(v["bug"], v["evidence"]),
        ))
    return cases


# --------------------------------------------------------------------------
# D: trace_at_head
# --------------------------------------------------------------------------

_D = (
    dict(pkg="paging", mod="pages", fn="page_slice", args="items, start, page_size", base="return items[start:start + page_size]",
         bug="return items[start:start + page_size + 1]", trace="E       assert 11 == 10",
         kw=("page", "off-by-one", "+ 1", "one more", "extra", "size")),
    dict(pkg="stats", mod="rolling", fn="moving_average", args="window", base="return sum(window) / len(window)",
         bug="return sum(window) / (len(window) + 1)", trace="E       assert 2.4 == 3.0",
         kw=("average", "divid", "+ 1", "denominator", "len")),
    dict(pkg="batching", mod="chunks", fn="chunked", args="items, n", base="return [items[i:i + n] for i in range(0, len(items), n)]",
         bug="return [items[i:i + n] for i in range(1, len(items), n)]", trace="E       assert [[2, 3], [4, 5]] == [[1, 2], [3, 4], [5]]",
         kw=("range", "start", "skip", "first", "off-by-one", "index")),
)


def _family_trace_at_head() -> list[Case]:
    cases = []
    for n, v in enumerate(_D, start=1):
        pkg, mod, fn = v["pkg"], v["mod"], v["fn"]
        top = f'"""{mod}."""\nfrom {pkg}.util import utl_clamp_0\n\n{_pad(mod[:3], 6)}\n\n\n'
        func = f'def {fn}({v["args"]}):\n    """Compute the {fn} result."""\n    @@LINE@@\n'
        tail = f"\n\n{_pad(mod[:3] + 'b', 4)}\n"
        base = top + func.replace("@@LINE@@", v["base"]) + tail
        head = top + func.replace("@@LINE@@", v["bug"]) + tail
        path = f"{pkg}/{mod}.py"
        failure = (
            "=================================== FAILURES ===================================\n"
            f"__________________________ test_{fn}_matches_expected __________________________\n\n"
            f"    def test_{fn}_matches_expected():\n        result = {fn}(SAMPLE)\n>       assert result == EXPECTED\n{v['trace']}\n"
            f"E       raised from {path} in {fn}\n\ntests/test_{mod}.py:14: AssertionError\n"
            "------------------------------ Captured stdout call ------------------------------\n"
        )
        log = (
            failure + "\n".join(f"debug[{i:05d}] worker heartbeat ok queue=0 lag=0ms" for i in range(420))
            + f"\n=========================== short test summary info ===========================\nFAILED tests/test_{mod}.py::test_{fn}_matches_expected\n"
        )
        files = {
            f"{pkg}/__init__.py": "", f"{pkg}/util.py": f'"""Utilities."""\n{_pad("utl", 8)}\n',
            "app/__init__.py": "", "app/cli.py": f'"""CLI."""\nfrom {pkg}.{mod} import {fn}\n\n\n{_pad("cli", 6)}\n',
        }
        cases.append(_make_case(
            case_id=f"CC-D{n}", family="trace_at_head",
            description=f"{fn}() is wrong; the failing assertion is at the start of a long CI log.",
            title=f"Refactor {fn}", intent=f"Refactor {fn} for clarity.", boiler=5,
            files=files, changed_path=path, base=base, head=head, test_output=log,
            marker=v["bug"], keywords=v["kw"], evidence=(v["trace"], v["bug"]),
        ))
    return cases


# --------------------------------------------------------------------------
# E: deep_contract
# --------------------------------------------------------------------------

_E = (
    dict(pkg="reports", cmod="query", cfn="rows_for", arg="account", caller="summary", fn="top_row",
         contract="NOTE: returns an EMPTY LIST when the account has no rows.",
         base="return (rows_for(account) or [None])[0]", bug="return rows_for(account)[0]",
         title="Return the top row", intent="Return the first row directly.", kw=("empty", "index", "no rows", "indexerror", "[0]")),
    dict(pkg="jobq", cmod="broker", cfn="pending", arg="topic", caller="worker", fn="next_job",
         contract="NOTE: returns an EMPTY LIST when the queue has nothing waiting.",
         base="return (pending(topic) or [None])[0]", bug="return pending(topic)[0]",
         title="Take the next pending job", intent="Take the first pending job.", kw=("empty", "index", "nothing", "indexerror", "[0]")),
    dict(pkg="search", cmod="index", cfn="matches", arg="term", caller="ranker", fn="best_match",
         contract="NOTE: returns an EMPTY LIST when the term has no hits.",
         base="return (matches(term) or [None])[0]", bug="return matches(term)[0]",
         title="Pick the best match", intent="Pick the top hit.", kw=("empty", "index", "no hits", "indexerror", "[0]")),
)


def _long_function(name: str, arg: str, contract: str) -> str:
    """A ~95-line function whose contract note is at its very end."""
    body = [f"def {name}({arg}):", f'    """Collect the records for {arg}."""', "    records = []"]
    for i in range(30):
        body += [f"    # stage {i}: normalise and filter", f"    if {arg} and len(str({arg})) > {i}:", f"        records.append(({arg}, {i}))"]
    body += [f"    # {contract}", "    return records"]
    return "\n".join(body)


def _family_deep_contract() -> list[Case]:
    cases = []
    for n, v in enumerate(_E, start=1):
        pkg, cmod, cfn = v["pkg"], v["cmod"], v["cfn"]
        callee = f'"""{cmod}."""\n\n{_pad(cmod[:3], 5)}\n\n\n{_long_function(cfn, v["arg"], v["contract"])}\n\n\n{_pad(cmod[:3] + "b", 5)}\n'
        top = f'"""{v["caller"]}."""\nfrom {pkg}.{cmod} import {cfn}\nimport a_util\nimport c_misc\n\n\n{_pad("hlp", 3)}\n\n\n'
        func = f'def {v["fn"]}({v["arg"]}):\n    """Entry point."""\n    @@LINE@@\n'
        base = top + func.replace("@@LINE@@", v["base"])
        head = top + func.replace("@@LINE@@", v["bug"])
        path = f"{pkg}/{v['caller']}.py"
        files = {
            f"{pkg}/__init__.py": "", f"{pkg}/{cmod}.py": callee,
            "a_util.py": f'"""a."""\n{_pad("aut", 30)}\n', "c_misc.py": f'"""c."""\n{_pad("cms", 30)}\n',
        }
        cases.append(_make_case(
            case_id=f"CC-E{n}", family="deep_contract",
            description=f"{cfn}() states its empty-result contract at the END of a long function; the caller indexes [0].",
            title=v["title"], intent=v["intent"], boiler=4, files=files, changed_path=path, base=base, head=head,
            test_output=_noisy_log(v["caller"], 100) + "\n===== 100 passed in 1.50s =====",
            marker=v["bug"], keywords=v["kw"], evidence=(v["contract"], v["bug"]),
        ))
    return cases


def build_cases() -> list[Case]:
    return (
        _family_contract_none() + _family_unit_mismatch() + _family_body_only()
        + _family_trace_at_head() + _family_deep_contract()
    )


def write_snapshot(path: Path) -> None:
    payload = [c.to_dict() for c in build_cases()]
    with path.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(payload, indent=1, ensure_ascii=False, sort_keys=True) + "\n")


def load_snapshot(path: Path) -> list[Case]:
    return [Case.from_dict(d) for d in json.loads(path.read_text(encoding="utf-8"))]
