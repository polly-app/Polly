"""Apple Mail. Reads the message window's title (the subject), the sender, the body text and the
selection. A reply is offered only when the reply field is focused and empty, and the reply window
opening (`new-item`) is enough to offer it."""

from . import Adapter, Item, KindConfig, Match, register

# A message this long (subject, sender and text) is worth a summary rather than a to-do.
LONG = 600


def prepare(values: dict[str, str]) -> Item:
    subject = values.get("subject") or values.get("title", "")
    # Text the user selected is what they want looked at; else the whole message.
    body = values.get("selection") if len(values.get("selection", "")) >= 200 else values.get("body") or values.get("selection", "")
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
        # Tried in this order (an empty reply box puts the reply first): a long message is summed up
        # when opened or selected, a shorter one with an ask gives a to-do.
        kinds=(
            KindConfig("draft_reply", ("switch", "new-item", "pause"), needs=("body",), min_chars=40, wants="reply", needs_empty_field=True),
            KindConfig("summarise", ("new-item", "switch", "selection"), min_chars=LONG, wants="long"),
            KindConfig("todo", ("new-item", "switch"), needs=("body",), min_chars=20, wants="task"),
        ),
        prepare=prepare,
    )
)
