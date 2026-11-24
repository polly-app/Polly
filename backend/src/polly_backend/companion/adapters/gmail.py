"""Gmail in a browser. Reads the window title and the selection only, never a walk of the page
(requirement 7.2). The title is "Subject - you@gmail.com - Gmail"; a list view ("Inbox (3)") has no
subject and gives nothing."""

import re

from . import Adapter, Item, KindConfig, Match, register

LISTS = re.compile(r"^(inbox|starred|snoozed|sent|drafts|spam|trash|all mail|important|scheduled|search results|compose)\b", re.IGNORECASE)
TAIL = re.compile(r"\s+-\s+[^-]*@[^-]*\s+-\s+Gmail\s*$|\s+-\s+Gmail\s*$", re.IGNORECASE)


def subject_of(title: str) -> str:
    """The mail's subject out of the tab title, or "" for a list or a compose window."""
    subject = TAIL.sub("", title).strip()
    return "" if not subject or LISTS.match(subject) else subject


def prepare(values: dict[str, str]) -> Item:
    subject = subject_of(values.get("title", ""))
    selected = values.get("selection", "")
    if not subject:
        return Item("", "")
    text = f"Subject: {subject}" + (f"\nSelected text: {selected}" if selected else "")
    return Item(key=subject[:200], text=text, subject=subject[:120])


CONFIG = register(
    Adapter(
        id="gmail",
        name="Gmail",
        plain="The title of the open mail and any text you select, in a browser tab on mail.google.com.",
        match=Match(host="mail.google.com"),
        triggers=("switch", "new-item", "selection"),
        reads=("title", "selection"),
        kinds=(
            KindConfig("todo", ("switch", "new-item", "selection"), needs=("title",), wants="task"),
            KindConfig("draft_reply", ("selection",), needs=("selection",), min_chars=40, wants="reply"),
            KindConfig("summarise", ("selection",), needs=("selection",), min_chars=600, wants="long"),
        ),
        browser=True,
        prepare=prepare,
    )
)
