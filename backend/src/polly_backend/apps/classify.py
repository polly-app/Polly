"""What kind of thing an app action is: `read`, `write` or `ask` (always ask the user).

Pure. The rule, in order:

1. Composio's destructive hint means `ask`.
2. A sending or deleting word in the name means `ask`. The one exception is a read-only hint on
   an action whose first verb is a reading one ("list send-as addresses").
3. A read-only hint means `read`; a create or update hint means `write`.
4. With no hint, the name's first word decides, when it is a reading or a writing verb.
5. Anything else is `ask`. An action Polly cannot place is never allowed quietly.
"""

import re
from collections.abc import Iterable

from .models import ActionClass

# Sending: something leaves the account. Deleting: something is lost or taken away.
ASK_WORDS = frozenset(
    {
        "send", "reply", "forward", "share", "invite", "publish", "broadcast", "notify",
        "delete", "remove", "trash", "archive", "purge", "destroy", "empty", "clear", "revoke",
        "unshare", "kick", "ban", "wipe", "erase", "discard", "cancel", "close", "leave",
        # Money: paying, buying or booking always goes to the user.
        "pay", "transfer", "purchase", "buy", "checkout", "charge", "refund", "book", "order",
        "subscribe", "unsubscribe", "accept", "decline",
    }
)  # fmt: skip
READ_WORDS = frozenset(
    {
        "list", "get", "search", "read", "fetch", "find", "lookup", "query", "view", "retrieve",
        "count", "check", "download", "show", "describe",
    }
)  # fmt: skip
WRITE_WORDS = frozenset(
    {
        "create", "update", "add", "edit", "insert", "upload", "set", "rename", "append", "copy",
        "duplicate", "patch", "modify", "write", "save", "draft", "label", "mark", "assign",
        "star", "pin", "move", "comment", "upsert", "replace", "restore", "open", "join",
    }
)  # fmt: skip
# Words for a message that goes to someone: posting or scheduling one is sending it.
_MESSAGE_WORDS = frozenset({"message", "email", "mail", "dm", "chat"})
_OUTBOUND_VERBS = frozenset({"post", "schedule"})

_VOCAB = ASK_WORDS | READ_WORDS | WRITE_WORDS | _MESSAGE_WORDS | _OUTBOUND_VERBS
_IRREGULAR = {"replies": "reply", "sent": "send", "copies": "copy", "queries": "query", "emails": "email"}


def stem(word: str) -> str:
    """`sends` -> `send`, `sharing` -> `share`, `deleted` -> `delete`. Unknown words pass through."""
    if word in _VOCAB:
        return word
    if word in _IRREGULAR:
        return _IRREGULAR[word]
    for cut, add in (("ing", ""), ("ing", "e"), ("ed", ""), ("ed", "e"), ("es", ""), ("s", ""), ("d", "")):
        if word.endswith(cut) and word[: -len(cut)] + add in _VOCAB:
            return word[: -len(cut)] + add
    return word


def words_of(app: str, action: str) -> list[str]:
    """The action's name as lower-case stems, without the app's own name in front."""
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", action)
    words = [stem(w) for w in re.split(r"[^A-Za-z0-9]+", spaced.lower()) if w]
    while words and words[0] in (app.lower(), "google", "googledrive", "drive"):
        words.pop(0)
    return words


def classify(app: str, action: str, tags: Iterable[str] = ()) -> ActionClass:
    hints = {t.lower() for t in tags}
    if "destructivehint" in hints:
        return "ask"
    words = words_of(app, action)
    # Only the first word counts as the verb: in "run query or mutation", "query" is a noun.
    lead = words[0] if words else None
    asks = any(w in ASK_WORDS for w in words) or (
        any(w in _OUTBOUND_VERBS for w in words) and any(w in _MESSAGE_WORDS for w in words)
    )
    read_only = "readonlyhint" in hints
    if asks and not (read_only and lead in READ_WORDS):
        return "ask"
    if read_only:
        return "read"
    if hints & {"createhint", "updatehint"}:
        return "write"
    if lead in READ_WORDS:
        return "read"
    if lead in WRITE_WORDS:
        return "write"
    return "ask"


def covers(level: str | None, action_class: ActionClass) -> bool:
    """Whether a grant level allows an action class. Write includes read; nothing covers `ask`."""
    if action_class == "read":
        return level in ("read", "write")
    if action_class == "write":
        return level == "write"
    return False
