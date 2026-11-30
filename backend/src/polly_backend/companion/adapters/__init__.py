"""Proactive adapters: one config per app or website (requirements 7.1 to 7.3, design D12).

An adapter names where it matches (a bundle id, or a browser site by host and title pattern), the
triggers it reacts to, the facts the Mac app's reader may extract (`reads`), and the kinds of card
it can offer. It holds data and two small pure functions (`prepare`, and the kinds' local check). It
holds no policy: the gate, the rate limits and the proxies are in `suggest.py`.

The Swift `GenericReader` takes `reads` from this config and extracts only those facts. A fact the
config does not name is dropped here again (`clean_values`), so a reader that sends more leaks
nothing.

A website is one JSON file, no engine code (`site.example.json` shows the shape): `from_site`."""

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

TRIGGERS = ("switch", "new-item", "selection", "cell", "pause")
# The facts a reader can be told to extract. Each is plain text, capped.
FACTS = ("title", "selection", "body", "sender", "subject", "cell", "field", "notes", "events")
VALUE_CAP = 2000
TOTAL_CAP = 6000


@dataclass(frozen=True)
class KindInfo:
    title: str
    # Buttons in order. "accept" keeps a to-do; "apply" fills the focused field; "copy" copies.
    buttons: tuple[str, ...]
    prompt: str
    # The key the model answers the card's body under.
    body_key: str
    body_cap: int


KINDS: dict[str, KindInfo] = {
    "todo": KindInfo(
        "To-do detected",
        ("accept", "ignore"),
        "If the text asks the user to do something, or holds a task with a time, answer "
        '{"kind":"todo","title":"<5 words>","line":"<one short line>","text":"<the exact words from '
        'the text it is about>","body":"<the to-do, one line>"}. Otherwise answer {"kind":"none"}.',
        "body",
        200,
    ),
    "draft_reply": KindInfo(
        "Draft reply",
        ("apply", "copy", "ignore"),
        "If the message is from a person and needs an answer, write a short, polite reply in the "
        'message\'s language. Answer {"kind":"draft_reply","title":"Reply to <name>","line":"<one '
        'short line>","text":"<the exact question it answers>","body":"<the reply, plain text>"}. '
        'If no reply is needed answer {"kind":"none"}.',
        "body",
        1500,
    ),
    "summarise": KindInfo(
        "Summarise",
        ("copy", "ignore"),
        "If the text is long enough to be worth shortening, answer "
        '{"kind":"summarise","title":"Summary","line":"<one short line>","text":"<the first words '
        'of the text, exact>","body":"<a summary in at most four short lines>"}. Otherwise '
        '{"kind":"none"}.',
        "body",
        800,
    ),
    "formula": KindInfo(
        "Formula for this cell",
        ("apply", "copy", "ignore"),
        "Write one formula for the selected cell. Let its column header say what it should work out, "
        "and use only the cell addresses given: the cells in its row, or the numbers above it. "
        'Answer {"kind":"formula","title":"Formula","line":"<what it works out, in plain words>",'
        '"text":"<the column header, or the cell address>","body":"<the formula, starting with =>"}. '
        'If no formula fits, answer {"kind":"none"}.',
        "body",
        400,
    ),
}


@dataclass(frozen=True)
class Match:
    bundles: tuple[str, ...] = ()
    # A browser site: the host (`mail.google.com`, or `*.github.com`) and a regex on the window title.
    host: str = ""
    title: str = ""


@dataclass(frozen=True)
class KindConfig:
    kind: str
    triggers: tuple[str, ...]
    # Facts that must be non-empty for this kind to be tried at all.
    needs: tuple[str, ...] = ()
    min_chars: int = 0
    # The cheap local check before any model call: "task" (a request or a deadline in the text),
    # "reply" (a question or a request addressed to the user), "long" (worth shortening), "any".
    wants: str = "any"
    # Only when a text field is focused and empty (a reply being written).
    needs_empty_field: bool = False


@dataclass(frozen=True)
class Item:
    """What a fact is about, after the adapter read it."""

    key: str
    text: str
    # The one line shown as "what this is about" when the model gives none.
    subject: str = ""


@dataclass(frozen=True)
class Adapter:
    id: str
    name: str
    # The plain line the Settings switch shows: what Polly reads in this app.
    plain: str
    match: Match
    triggers: tuple[str, ...]
    reads: tuple[str, ...]
    kinds: tuple[KindConfig, ...]
    # A browser adapter is read only while a window of a browser matches its host and title.
    browser: bool = False
    prepare: Callable[[dict[str, str]], Item] | None = field(default=None, compare=False, repr=False)

    def item(self, values: dict[str, str]) -> Item:
        if self.prepare is not None:
            return self.prepare(values)
        return default_item(self.reads, values)

    def matches(self, bundle: str, host: str, title: str) -> bool:
        if self.match.bundles and bundle.lower() in {b.lower() for b in self.match.bundles}:
            return True
        if not self.match.host or not _host_ok(self.match.host, host):
            return False
        return not self.match.title or re.search(self.match.title, title, re.IGNORECASE) is not None

    def spec(self) -> dict[str, Any]:
        """What the Mac app's generic reader needs: where to look and what to extract."""
        return {
            "id": self.id,
            "name": self.name,
            "plain": self.plain,
            "bundles": list(self.match.bundles),
            "host": self.match.host,
            "title": self.match.title,
            "browser": self.browser,
            "triggers": list(self.triggers),
            "reads": list(self.reads),
        }


def _host_ok(pattern: str, host: str) -> bool:
    host = host.lower().strip(".")
    pattern = pattern.lower().strip(".")
    if pattern.startswith("*."):
        return host.endswith(pattern[1:]) and host != pattern[2:]
    return host == pattern


def clean_values(adapter: Adapter, values: Any) -> dict[str, str]:
    """Only the facts the config names, as one-line-safe text, each and all capped."""
    out: dict[str, str] = {}
    if not isinstance(values, dict):
        return out
    total = 0
    for name in adapter.reads:
        raw = values.get(name)
        if not isinstance(raw, str):
            continue
        text = "".join(ch if ch.isprintable() or ch in "\n\t" else " " for ch in raw).strip()[:VALUE_CAP]
        total += len(text)
        if total > TOTAL_CAP:
            break
        if text:
            out[name] = text
    return out


def default_item(reads: tuple[str, ...], values: dict[str, str]) -> Item:
    parts = [f"{name}: {values[name]}" for name in reads if values.get(name)]
    first = values.get("subject") or values.get("title") or values.get("selection") or ""
    return Item(key=first[:200], text="\n".join(parts), subject=first[:120])


# --- The registry -----------------------------------------------------------------------------

ADAPTERS: dict[str, Adapter] = {}


def register(adapter: Adapter) -> Adapter:
    for t in adapter.triggers:
        if t not in TRIGGERS:
            raise ValueError(f"{adapter.id}: unknown trigger {t!r}")
    for r in adapter.reads:
        if r not in FACTS:
            raise ValueError(f"{adapter.id}: unknown fact {r!r}")
    for k in adapter.kinds:
        if k.kind not in KINDS:
            raise ValueError(f"{adapter.id}: unknown kind {k.kind!r}")
        if not set(k.triggers) <= set(adapter.triggers):
            raise ValueError(f"{adapter.id}: kind {k.kind} uses a trigger the adapter does not have")
    ADAPTERS[adapter.id] = adapter
    return adapter


def get(adapter_id: str) -> Adapter | None:
    load_builtin()
    return ADAPTERS.get(adapter_id)


def all_adapters() -> list[Adapter]:
    load_builtin()
    return list(ADAPTERS.values())


BUILTIN = ("gmail", "apple_mail", "google_calendar", "apple_calendar", "google_sheets", "excel", "numbers", "slack")
_loaded = False


def load_builtin() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True
    import importlib

    for name in BUILTIN:
        try:
            importlib.import_module(f"{__package__}.{name}")
        except ModuleNotFoundError as e:
            if e.name != f"{__package__}.{name}":
                raise


# --- A website as one config file -------------------------------------------------------------

SITE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,39}")
SITE_KINDS = ("todo", "draft_reply", "summarise")


def from_site(data: Any) -> Adapter:
    """A website adapter from JSON: `{id, name, host, title?, kinds: [..]}`. Raises ValueError (TypeError for a
    non-object) with a plain reason. The site reads the window title and the selection only."""
    if not isinstance(data, dict):
        raise TypeError("a site config is an object")
    site_id = str(data.get("id", ""))
    if not SITE_ID.fullmatch(site_id):
        raise ValueError("id: lower-case letters, digits and dashes, up to 40")
    host = str(data.get("host", "")).strip().lower()
    if not re.fullmatch(r"(\*\.)?[a-z0-9.-]{3,100}", host):
        raise ValueError("host: like github.com or *.notion.so")
    title = str(data.get("title", ""))
    if len(title) > 100:
        raise ValueError("title: at most 100 characters")
    try:
        re.compile(title)
    except re.error as e:
        raise ValueError(f"title: not a pattern ({e})") from e
    names = data.get("kinds")
    if not isinstance(names, list) or not names or not all(n in SITE_KINDS for n in names):
        raise ValueError(f"kinds: a list of {', '.join(SITE_KINDS)}")
    name = str(data.get("name") or host)[:60]
    wants = {"todo": "task", "draft_reply": "reply", "summarise": "long"}
    kinds = tuple(
        KindConfig(n, ("switch", "selection"), needs=("selection",) if n != "summarise" else (), min_chars=40, wants=wants[n])
        for n in dict.fromkeys(names)
    )
    return Adapter(
        id=f"site-{site_id}",
        name=name,
        plain=f"The window title and the text you select on {host}.",
        match=Match(host=host, title=title),
        triggers=("switch", "selection"),
        reads=("title", "selection"),
        kinds=kinds,
        browser=True,
    )


def load_sites(folder: Path) -> list[str]:
    """Registers each `*.json` in `folder` (the user's own site configs). A bad file is skipped and
    named in the result; nothing is raised."""
    problems: list[str] = []
    for path in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        try:
            register(from_site(json.loads(path.read_text(encoding="utf-8"))))
        except (OSError, ValueError, TypeError) as e:
            problems.append(f"{path.name}: {e}")
    return problems
