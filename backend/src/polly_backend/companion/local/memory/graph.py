"""The graph inside `memory.db`: entities merged by email, phone and name, edges between them, and
facts on the entities they are about.

An entity is found by its keys, in this order: an email (`email:a@b.c`), a phone's last ten digits
(`phone:5551234567`), then its type and normalised name (`name:person:maya chen`). A match on any
key is the same entity; its new keys are added. A forgotten entity matches like any other and
takes nothing new."""

from __future__ import annotations

import json
import re
import time
from typing import Any

from .readers.contacts import phone_key
from .store import ME

TYPES = ("person", "organization", "project", "place", "event")
EDGE_KINDS = ("works_with", "works_at", "member_of", "part_of", "related_to", "knows", "reports_to", "family", "located_in")
_PUNCT = re.compile(r"[^\w\s@.+-]", re.UNICODE)
_SPACES = re.compile(r"\s+")
ME_NAMES = {"me", "i", "myself", "the user", "user", "you", "yourself"}


def norm(name: str) -> str:
    return _SPACES.sub(" ", _PUNCT.sub(" ", name.lower())).strip()


def _keys(kind: str, name: str, emails: list[str], phones: list[str]) -> list[str]:
    keys = [f"email:{e.strip().lower()}" for e in emails if "@" in e]
    keys += [f"phone:{k}" for k in (phone_key(p) for p in phones) if k]
    n = norm(name)
    if len(n) >= 2:
        keys.append(f"name:{kind}:{n}")
    return keys


def resolve(db: Any, kind: str, name: str, emails: list[str] | None = None, phones: list[str] | None = None, org: str = "") -> int | None:
    """The entity's id (made if new), or None for a forgotten entity or a name with nothing in it."""
    kind = kind if kind in TYPES else "person"
    name = name.strip()[:120]
    emails = [e.strip().lower() for e in (emails or []) if "@" in e][:10]
    phones = [p.strip() for p in (phones or []) if phone_key(p)][:10]
    if norm(name) in ME_NAMES:
        return ME
    keys = _keys(kind, name, emails, phones)
    if not keys:
        return None
    found = None
    for k in keys:
        row = db.execute("SELECT entity FROM entity_keys WHERE key = ?", (k,)).fetchone()
        if row:
            found = row[0]
            break
    now = time.time()
    if found is None:
        cur = db.execute(
            "INSERT INTO entities(type, name, norm, emails, phones, org, mentions, created, updated) VALUES (?,?,?,?,?,?,1,?,?)",
            (kind, name or (emails or phones)[0], norm(name), json.dumps(emails), json.dumps(phones), org[:120], now, now),
        )
        found = cur.lastrowid
    else:
        row = db.execute("SELECT name, emails, phones, forgotten, org FROM entities WHERE id = ?", (found,)).fetchone()
        if row is None:
            return None
        old_name, old_emails, old_phones, forgotten, old_org = row
        if forgotten:
            for k in keys:
                db.execute("INSERT OR IGNORE INTO entity_keys(key, entity) VALUES (?, ?)", (k, found))
            return None
        all_emails = list(dict.fromkeys(json.loads(old_emails) + emails))[:20]
        all_phones = list(dict.fromkeys(json.loads(old_phones) + phones))[:20]
        # A fuller name wins ("Maya Chen" over "Maya" or over an address).
        better = name if name and (("@" in old_name and "@" not in name) or (len(name.split()) > len(old_name.split()))) else old_name
        db.execute(
            "UPDATE entities SET name = ?, norm = ?, emails = ?, phones = ?, org = ?, mentions = mentions + 1, updated = ? WHERE id = ?",
            (better, norm(better), json.dumps(all_emails), json.dumps(all_phones), old_org or org[:120], now, found),
        )
    for k in keys:
        db.execute("INSERT OR IGNORE INTO entity_keys(key, entity) VALUES (?, ?)", (k, found))
    return found


def claim_me(db: Any, emails: list[str], phones: list[str] | None = None) -> None:
    """The user's own addresses (the sender of their sent mail): they are "me", never another person."""
    emails = [e.strip().lower() for e in emails if "@" in e]
    phones = [p for p in (phones or []) if phone_key(p)]
    if not emails and not phones:
        return
    for k in _keys("person", "", emails, phones):
        row = db.execute("SELECT entity FROM entity_keys WHERE key = ?", (k,)).fetchone()
        if row and row[0] != ME:
            # Made as a person before it was known to be the user: their facts move to "me".
            db.execute("UPDATE facts SET entity = ? WHERE entity = ?", (ME, row[0]))
            db.execute("DELETE FROM edges WHERE a = ? OR b = ?", (row[0], row[0]))
            db.execute("DELETE FROM entity_keys WHERE entity = ?", (row[0],))
            db.execute("DELETE FROM entities WHERE id = ?", (row[0],))
        db.execute("INSERT OR REPLACE INTO entity_keys(key, entity) VALUES (?, ?)", (k, ME))
    row = db.execute("SELECT emails, phones FROM entities WHERE id = ?", (ME,)).fetchone()
    if row:
        db.execute(
            "UPDATE entities SET emails = ?, phones = ? WHERE id = ?",
            (json.dumps(list(dict.fromkeys(json.loads(row[0]) + emails))[:20]), json.dumps(list(dict.fromkeys(json.loads(row[1]) + phones))[:20]), ME),
        )


def me_line(db: Any) -> str:
    """What the extraction is told about the user, so it says "me" for them."""
    row = db.execute("SELECT emails FROM entities WHERE id = ?", (ME,)).fetchone()
    emails = json.loads(row[0])[:5] if row else []
    return f"The user (call them \"me\") writes from: {', '.join(emails)}" if emails else ""


def edge(db: Any, a: int | None, b: int | None, kind: str) -> None:
    if a is None or b is None or a == b:
        return
    kind = kind if kind in EDGE_KINDS else "related_to"
    a, b = (a, b) if a < b else (b, a)
    db.execute(
        "INSERT INTO edges(a, b, kind, weight) VALUES (?, ?, ?, 1) ON CONFLICT(a, b, kind) DO UPDATE SET weight = weight + 1",
        (a, b, kind),
    )


def fact(db: Any, entity: int | None, text: str, item: int | None, chunk: int | None, at: float, vec: Any = None) -> int | None:
    if entity is None:
        return None
    text = _SPACES.sub(" ", text).strip()[:500]
    if len(text) < 8:
        return None
    if db.execute("SELECT 1 FROM facts WHERE entity = ? AND lower(text) = lower(?)", (entity, text)).fetchone():
        return None
    from .store import _blob

    cur = db.execute(
        "INSERT INTO facts(entity, text, item, chunk, at, vec) VALUES (?, ?, ?, ?, ?, ?)", (entity, text, item, chunk, at, _blob(vec))
    )
    dirty(db, entity)
    return cur.lastrowid


def dirty(db: Any, entity: int) -> None:
    db.execute("INSERT OR IGNORE INTO profiles(entity) VALUES (?)", (entity,))
    db.execute("UPDATE profiles SET dirty = 1 WHERE entity = ?", (entity,))


def neighbours(db: Any, entity: int, limit: int = 6) -> list[tuple[int, str, str]]:
    """(id, name, edge kind) of the entity's strongest links."""
    rows = db.execute(
        "SELECT CASE WHEN g.a = ? THEN g.b ELSE g.a END AS other, g.kind, g.weight FROM edges g WHERE g.a = ? OR g.b = ? "
        "ORDER BY g.weight DESC LIMIT ?",
        (entity, entity, entity, limit * 2),
    ).fetchall()
    out: list[tuple[int, str, str]] = []
    for other, kind, _w in rows:
        r = db.execute("SELECT name FROM entities WHERE id = ? AND forgotten = 0", (other,)).fetchone()
        if r and other != entity:
            out.append((other, r[0], kind))
        if len(out) >= limit:
            break
    return out
