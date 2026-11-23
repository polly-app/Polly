"""Slack, the Mac app or app.slack.com. Reads the window title (the channel) and the text on screen
or selected. A message that asks the user to do something gives a To-do card. Slack's own
conversations are never kept: only a to-do the user accepts is saved."""

from . import Adapter, Item, KindConfig, Match, register


def prepare(values: dict[str, str]) -> Item:
    title = values.get("title", "")
    body = values.get("selection") or values.get("body", "")
    if not body:
        return Item("", "")
    return Item(key=f"{title}|{len(body)}|{body[:60]}"[:200], text=f"Slack: {title}\n{body}", subject=title[:120])


CONFIG = register(
    Adapter(
        id="slack",
        name="Slack",
        plain="The channel name and the messages on screen, or the text you select.",
        match=Match(bundles=("com.tinyspeck.slackmacgap",), host="app.slack.com"),
        triggers=("switch", "new-item", "selection"),
        reads=("title", "body", "selection"),
        kinds=(KindConfig("todo", ("switch", "new-item", "selection"), min_chars=20, wants="task"),),
        browser=True,
        prepare=prepare,
    )
)
