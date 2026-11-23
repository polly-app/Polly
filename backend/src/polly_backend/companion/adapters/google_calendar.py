"""Google Calendar in a browser. Reads the tab title and the event details or text you select. A
quiet day gives nothing: a card needs a task in an event's text, or a long description."""

from . import Adapter, Item, KindConfig, Match, register


def prepare(values: dict[str, str]) -> Item:
    events = values.get("events", "")
    notes = values.get("notes") or values.get("selection", "")
    title = values.get("title", "")
    body = "\n".join(p for p in (events, notes) if p)
    if not body:
        return Item("", "")
    return Item(key=f"{title}|{len(body)}"[:200], text=f"Calendar page: {title}\n{body}", subject=title[:120])


CONFIG = register(
    Adapter(
        id="google_calendar",
        name="Google Calendar",
        plain="The page title, the event you open (its title and notes), and text you select, on calendar.google.com.",
        match=Match(host="calendar.google.com"),
        triggers=("switch", "selection"),
        reads=("title", "events", "notes", "selection"),
        kinds=(
            KindConfig("todo", ("switch", "selection"), needs=("notes",), min_chars=20, wants="task"),
            KindConfig("summarise", ("switch", "selection"), min_chars=600, wants="long"),
        ),
        browser=True,
        prepare=prepare,
    )
)
