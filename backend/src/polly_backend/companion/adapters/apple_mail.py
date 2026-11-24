"""Apple Mail. Reads the message window's title (the subject), the sender, the body text and the
selection. A reply is offered only when the reply field is focused and empty."""

from . import Adapter, Item, KindConfig, Match, register


def prepare(values: dict[str, str]) -> Item:
    subject = values.get("subject") or values.get("title", "")
    body = values.get("body") or values.get("selection", "")
    if not subject and not body:
        return Item("", "")
    sender = values.get("sender", "")
    text = f"Subject: {subject}\n" + (f"From: {sender}\n" if sender else "") + f"Message:\n{body}"
    return Item(key=f"{subject}|{sender}"[:200], text=text, subject=subject[:120])


CONFIG = register(
    Adapter(
        id="apple_mail",
        name="Apple Mail",
        plain="The subject, sender and text of the message you have open, and text you select.",
        match=Match(bundles=("com.apple.mail",)),
        triggers=("switch", "new-item", "selection", "pause"),
        reads=("title", "subject", "sender", "body", "selection", "field"),
        kinds=(
            KindConfig("todo", ("new-item", "switch"), needs=("body",), min_chars=20, wants="task"),
            KindConfig("draft_reply", ("switch", "pause"), needs=("body",), min_chars=40, wants="reply", needs_empty_field=True),
            KindConfig("summarise", ("selection",), needs=("selection",), min_chars=600, wants="long"),
        ),
        prepare=prepare,
    )
)
