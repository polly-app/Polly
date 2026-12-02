"""Messages: `~/Library/Messages/chat.db` (a snapshot, see `snapshot.py`).

- Kept: plain messages (no reactions, no group events), in chats that are not filtered as junk or
  blocked, and not marked as spam.
- Text that newer macOS keeps only in `attributedBody` (a serialised attributed string) is read
  from the bytes after the `NSString` marker: a length (one byte, or 0x81 and two bytes) then UTF-8.
- One item per chat per day (a chat window), each line "Me: …" or "<name>: …", 1,000 characters
  per message and 12 KB per window. A later batch adds to the same window (`append`).
- Names come from Contacts when it is on (`Book.name_for`), else the handle is used.
- The cursor is the last ROWID read."""

from __future__ import annotations

import time
from collections.abc import Callable
from pathlib import Path

from ..snapshot import columns, opened, require
from . import APPLE_EPOCH, Batch, Item, Person, apple_time, cap

MSG_CHARS = 1000
WINDOW_BYTES = 12 * 1024
GROUP_STYLE = 43


def decode_attributed(blob: bytes | None) -> str:
    if not blob:
        return ""
    at = blob.find(b"NSString")
    if at < 0:
        return ""
    i = at + len(b"NSString") + 5
    if i >= len(blob):
        return ""
    n = blob[i]
    i += 1
    if n == 0x81:
        if i + 2 > len(blob):
            return ""
        n = int.from_bytes(blob[i : i + 2], "little")
        i += 2
    elif n == 0x82:
        if i + 3 > len(blob):
            return ""
        n = int.from_bytes(blob[i : i + 3], "little")
        i += 3
    return blob[i : i + n].decode("utf-8", errors="replace").strip("\x00").strip()


class MessagesReader:
    source = "messages"

    def __init__(self, path: Path | None = None, names: Callable[[str], str] | None = None, tmp_root: Path | None = None) -> None:
        self.path = path or Path.home() / "Library/Messages/chat.db"
        self.names = names or (lambda handle: "")
        self.tmp_root = tmp_root

    def read(self, since: float, cursor: str, limit: int) -> Batch:
        last = int(cursor) if cursor.isdigit() else 0
        with opened(self.path, self.tmp_root) as db:
            have = require(db, "message", ("ROWID", "date", "is_from_me", "text", "handle_id"))
            require(db, "chat_message_join", ("chat_id", "message_id"))
            chat_cols = require(db, "chat", ("ROWID", "chat_identifier"))
            require(db, "handle", ("ROWID", "id"))
            where = ["m.ROWID > ?", "(m.date >= ? OR (m.date < 100000000000 AND m.date >= ?))"]
            if "associated_message_type" in have:
                where.append("COALESCE(m.associated_message_type, 0) = 0")
            if "item_type" in have:
                where.append("COALESCE(m.item_type, 0) = 0")
            if "is_spam" in have:
                where.append("COALESCE(m.is_spam, 0) = 0")
            if "is_filtered" in chat_cols:
                where.append("COALESCE(c.is_filtered, 0) <= 1")
            if "is_blackholed" in chat_cols:
                where.append("COALESCE(c.is_blackholed, 0) = 0")
            body = "m.attributedBody" if "attributedBody" in have else "NULL"
            name = "c.display_name" if "display_name" in chat_cols else "NULL"
            style = "c.style" if "style" in chat_cols else "NULL"
            since_secs = max(0.0, since - APPLE_EPOCH)
            rows = db.execute(
                f"SELECT m.ROWID, m.date, m.is_from_me, m.text, {body}, h.id, c.ROWID, c.chat_identifier, {name}, {style} "
                "FROM message m JOIN chat_message_join j ON j.message_id = m.ROWID JOIN chat c ON c.ROWID = j.chat_id "
                f"LEFT JOIN handle h ON h.ROWID = m.handle_id WHERE {' AND '.join(where)} ORDER BY m.ROWID LIMIT ?",
                (last, int(since_secs * 1e9), int(since_secs), limit + 1),
            ).fetchall()
            more = len(rows) > limit
            rows = rows[:limit]
            members: dict[int, list[str]] = {}
            if rows and columns(db, "chat_handle_join"):
                ids = sorted({r[6] for r in rows})
                marks = ",".join("?" * len(ids))
                for chat, handle in db.execute(
                    f"SELECT j.chat_id, h.id FROM chat_handle_join j JOIN handle h ON h.ROWID = j.handle_id WHERE j.chat_id IN ({marks})", ids
                ):
                    members.setdefault(chat, []).append(str(handle or ""))
        windows: dict[str, Item] = {}
        sizes: dict[str, int] = {}
        for rowid, date, from_me, text, blob, handle, chat, ident, display, chat_style in rows:
            last = max(last, rowid)
            words = (text or "").strip() or decode_attributed(blob)
            if not words or words == "￼":
                continue
            at = apple_time(date)
            day = time.strftime("%Y-%m-%d", time.localtime(at))
            key = f"{chat}:{day}"
            handle = str(handle or "")
            speaker = "Me" if from_me else (self.names(handle) or handle or "Someone")
            line = f"{speaker}: {words[:MSG_CHARS]}"
            item = windows.get(key)
            if item is None:
                people_handles = members.get(chat) or ([handle] if handle else [])
                people = [
                    Person(name=self.names(h), emails=[h.lower()] if "@" in h else [], phones=[] if "@" in h else [h])
                    for h in people_handles
                    if h
                ]
                title = str(display or "") or ", ".join(p.name or (p.emails or p.phones or [""])[0] for p in people[:4]) or str(ident or "chat")
                group = chat_style == GROUP_STYLE or len(people_handles) > 1
                item = Item(source="messages", key=key, at=at, title=title[:200], text="", who=f"Chat: {title[:200]}", people=people, group=group, append=True)
                windows[key] = item
                sizes[key] = 0
            size = len(line.encode("utf-8")) + 1
            if sizes[key] + size > WINDOW_BYTES:
                continue
            sizes[key] += size
            item.text = f"{item.text}\n{line}" if item.text else line
            item.at = max(item.at, at)
            if from_me:
                item.mine.append(words[:MSG_CHARS])
        for item in windows.values():
            item.text = cap(item.text, WINDOW_BYTES)
        return Batch(list(windows.values()), str(last), more)
