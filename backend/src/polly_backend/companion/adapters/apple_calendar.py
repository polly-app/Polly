"""Apple Calendar. Reads the window title, the event you have open (its title and notes) and text
you select. Same rules as Google Calendar: a quiet day gives nothing."""

from . import Adapter, Item, KindConfig, Match, register


def prepare(values: dict[str, str]) -> Item:
    events = values.get("events", "")
    notes = values.get("notes") or values.get("selection", "")
    title = values.get("title", "")
    body = "\n".join(p for p in (events, notes) if p)
    if not body:
        return Item("", "")
    return Item(key=f"{title}|{len(body)}"[:200], text=f"Calendar window: {title}\n{body}", subject=title[:120])


CONFIG = register(
    Adapter(
        id="apple_calendar",
        name="Apple Calendar",
        plain="The window title, the event you open (its title and notes), and text you select.",
        match=Match(bundles=("com.apple.ical",)),
        triggers=("switch", "selection"),
        reads=("title", "events", "notes", "selection"),
        kinds=(
            KindConfig("todo", ("switch", "selection"), needs=("notes",), min_chars=20, wants="task"),
            KindConfig("summarise", ("switch", "selection"), min_chars=600, wants="long"),
        ),
        prepare=prepare,
    )
)
