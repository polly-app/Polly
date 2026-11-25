"""Short-lived signed paths for sandboxed frames. A video or poster shown in the app runs in a
frame that must never see the backend token, so its files come from

    /signed/<signature>/<path>

where the signature names one item and an expiry ten minutes ahead, signed with a secret made
when the backend starts (a restart ends every signed path)."""

import hashlib
import hmac
import os
import re
import time

TTL = 600
_SECRET = os.urandom(32)
_ITEM = re.compile(r"^item-[0-9a-f]{8}$")


def _mac(body: str) -> str:
    return hmac.new(_SECRET, body.encode(), hashlib.sha256).hexdigest()[:40]


def sign(item_id: str, ttl: int = TTL, clock: float | None = None) -> tuple[str, int]:
    """(signature, expiry as unix seconds)."""
    expires = int((clock if clock is not None else time.time()) + ttl)
    body = f"{item_id}.{expires}"
    return f"{body}.{_mac(body)}", expires


def item_of(signature: str, clock: float | None = None) -> str | None:
    """The item a signature is for, or None when it is forged or expired."""
    parts = signature.split(".")
    if len(parts) != 3 or not _ITEM.match(parts[0]) or not parts[1].isdigit():
        return None
    body = f"{parts[0]}.{parts[1]}"
    if not hmac.compare_digest(_mac(body), parts[2]):
        return None
    if int(parts[1]) < (clock if clock is not None else time.time()):
        return None
    return parts[0]
