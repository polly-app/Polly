"""Google Sheets in a browser, and the shared reading for Excel and Numbers. A selected cell next to
numbers offers "Formula for this cell"; a long selected text offers "Summarise".

The reader gives one `cell` fact of two lines: the cell's address, then the numbers above it:

    C7
    B2:B6=10,20,30,40,50

Only that and the selection are read, never the whole sheet. Anything else is dropped here."""

import re

from . import Adapter, Item, KindConfig, Match, register

ADDRESS = re.compile(r"[A-Z]{1,3}[1-9]\d{0,6}")
RANGE = re.compile(r"([A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6})")
NUMBER = re.compile(r"-?\d+(?:\.\d+)?")
NUMBERS_LINE = re.compile(r"^Numbers above \(([A-Z]+\d+:[A-Z]+\d+)\): (.+)$", re.MULTILINE)
MAX_NUMBERS = 12


def numbers_above(text: str) -> tuple[str, list[str]] | None:
    """(range, numbers) from the item's "Numbers above" line, or None when fewer than two numbers."""
    m = NUMBERS_LINE.search(text)
    if m is None:
        return None
    nums = [n for n in (p.strip() for p in m.group(2).split(",")) if NUMBER.fullmatch(n)]
    return (m.group(1), nums) if len(nums) >= 2 else None


def prepare(values: dict[str, str]) -> Item:
    title = values.get("title", "")
    selected = values.get("selection", "")
    lines = [ln.strip() for ln in values.get("cell", "").splitlines() if ln.strip()]
    parts = [f"Sheet: {title}"]
    address = lines[0] if lines and ADDRESS.fullmatch(lines[0]) else ""
    if address:
        parts.append(f"Cell: {address}")
        rng, _, raw = lines[1].partition("=") if len(lines) > 1 else ("", "", "")
        nums = [n for n in raw.split(",") if NUMBER.fullmatch(n.strip())][-MAX_NUMBERS:]
        if RANGE.fullmatch(rng) and len(nums) >= 2:
            parts.append(f"Numbers above ({rng}): {', '.join(n.strip() for n in nums)}")
    if selected:
        parts.append(f"Selected text: {selected}")
    if len(parts) == 1:
        return Item("", "")
    return Item(key=f"{title}|{address}|{selected[:60]}"[:200], text="\n".join(parts), subject=title[:120])


def sheet_kinds() -> tuple[KindConfig, ...]:
    return (
        KindConfig("formula", ("cell",), needs=("cell",), wants="numbers", needs_empty_field=True),
        KindConfig("summarise", ("selection",), needs=("selection",), min_chars=600, wants="long"),
    )


CONFIG = register(
    Adapter(
        id="google_sheets",
        name="Google Sheets",
        plain="The title of the sheet, the cell you select with the numbers just above it, and text you select, on docs.google.com.",
        match=Match(host="docs.google.com", title=r"Google Sheets$"),
        triggers=("cell", "selection"),
        reads=("title", "cell", "selection", "field"),
        kinds=sheet_kinds(),
        browser=True,
        prepare=prepare,
    )
)
