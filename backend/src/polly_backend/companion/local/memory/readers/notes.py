"""Notes: `NoteStore.sqlite` in the Notes group container (a snapshot, see `snapshot.py`).

- Locked notes, notes marked for deletion and notes in Recently Deleted are skipped.
- A note's body is gzip-compressed protobuf; its text is field 2 of field 3 of field 2, read here
  by walking the wire format without a schema.
- The cursor is the latest modification time read, so an edited note is read again and replaces
  its item."""

from __future__ import annotations

import zlib
from pathlib import Path

from ..snapshot import SourceError, first, opened, require
from . import APPLE_EPOCH, Batch, Item, apple_time, cap, home

MAX_BYTES = 24 * 1024
TRASH_FOLDER = 1


def _varint(buf: bytes, i: int) -> tuple[int, int]:
    shift = value = 0
    while i < len(buf):
        b = buf[i]
        i += 1
        value |= (b & 0x7F) << shift
        if not b & 0x80:
            return value, i
        shift += 7
        if shift > 63:
            break
    raise ValueError("bad varint")


def field_bytes(buf: bytes, number: int) -> bytes | None:
    """The first length-delimited field `number` of one protobuf message."""
    i = 0
    while i < len(buf):
        key, i = _varint(buf, i)
        num, wire = key >> 3, key & 7
        if wire == 0:
            _, i = _varint(buf, i)
        elif wire == 1:
            i += 8
        elif wire == 5:
            i += 4
        elif wire == 2:
            n, i = _varint(buf, i)
            if num == number:
                return buf[i : i + n]
            i += n
        else:
            raise ValueError("unknown wire type")
    return None


def note_text(data: bytes | None) -> str:
    if not data:
        return ""
    try:
        raw = zlib.decompress(data, 16 + zlib.MAX_WBITS)
    except zlib.error:
        try:
            raw = zlib.decompress(data)
        except zlib.error:
            return ""
    try:
        doc = field_bytes(raw, 2)
        note = field_bytes(doc, 3) if doc else None
        text = field_bytes(note, 2) if note else None
    except ValueError:
        return ""
    return text.decode("utf-8", errors="replace").replace("￼", "").strip() if text else ""


def store_path(root: Path | None = None) -> Path:
    return (root or home() / "Library/Group Containers/group.com.apple.notes") / "NoteStore.sqlite"


class NotesReader:
    source = "notes"

    def __init__(self, path: Path | None = None, tmp_root: Path | None = None) -> None:
        self.path = path or store_path()
        self.tmp_root = tmp_root

    def read(self, since: float, cursor: str, limit: int) -> Batch:
        try:
            last = float(cursor) if cursor else 0.0
        except ValueError:
            last = 0.0
        floor = max(last, since - APPLE_EPOCH)
        with opened(self.path, self.tmp_root) as db:
            have = require(db, "ZICCLOUDSYNCINGOBJECT", ("Z_PK",))
            require(db, "ZICNOTEDATA", ("ZNOTE", "ZDATA"))
            title = first(have, "ZTITLE1", "ZTITLE", "ZTITLE2", alias="n")
            modified = first(have, "ZMODIFICATIONDATE1", "ZMODIFICATIONDATE", "ZMODIFIEDDATE", alias="n")
            if modified == "NULL":
                raise SourceError("schema")
            where = [f"{modified} > ?"]
            if "ZISPASSWORDPROTECTED" in have:
                where.append("COALESCE(n.ZISPASSWORDPROTECTED, 0) = 0")
            if "ZMARKEDFORDELETION" in have:
                where.append("COALESCE(n.ZMARKEDFORDELETION, 0) = 0")
            join = ""
            if "ZFOLDER" in have and "ZFOLDERTYPE" in have:
                join = "LEFT JOIN ZICCLOUDSYNCINGOBJECT f ON f.Z_PK = n.ZFOLDER"
                where.append(f"COALESCE(f.ZFOLDERTYPE, 0) != {TRASH_FOLDER}")
            sql = (
                f"SELECT n.Z_PK, {title}, {modified}, d.ZDATA FROM ZICCLOUDSYNCINGOBJECT n "
                f"JOIN ZICNOTEDATA d ON d.ZNOTE = n.Z_PK {join} WHERE {' AND '.join(where)} ORDER BY {modified} LIMIT ?"
            )
            rows = db.execute(sql, (floor, limit + 1)).fetchall()
        more = len(rows) > limit
        rows = rows[:limit]
        items: list[Item] = []
        for pk, name, mod, data in rows:
            last = max(last, float(mod or 0))
            text = note_text(data)
            if not text:
                continue
            items.append(Item(source="notes", key=str(pk), at=apple_time(mod), title=str(name or text.split("\n", 1)[0])[:200], text=cap(text, MAX_BYTES), from_me=True))
        return Batch(items, repr(last), more)
