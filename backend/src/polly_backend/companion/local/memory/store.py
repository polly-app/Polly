"""`memory.db`: one SQLCipher file, encrypted with a 32-byte key the Mac app keeps in the Keychain
and hands over on its own socket. The key is held in memory only.

Tables:

| table    | rows                                                                       |
|----------|----------------------------------------------------------------------------|
| items    | one per mail, chat window, note, file, event, screenshot: text and who     |
| chunks   | pieces of an item's text with their embedding (float16)                    |
| entities | people, organisations, projects, places; `me` is the user (id 1)           |
| edges    | entity to entity, with a kind and a weight                                 |
| facts    | short statements about an entity, from a chunk, with their embedding       |
| profiles | a summary per entity whose facts changed (`dirty`), and the user's style    |
| cursors  | per source: where the next build starts                                    |

A forgotten entity keeps its row (`forgotten = 1`, names and addresses only) so a later build
merges into it and adds nothing; its facts, edges and profile are gone, and so are the chunks of
items that came from or went to it."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .readers import Item, Person

ME = 1
SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, key TEXT NOT NULL, at REAL NOT NULL, title TEXT NOT NULL,
  who TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, people TEXT NOT NULL DEFAULT '[]', mine TEXT NOT NULL DEFAULT '[]',
  from_me INTEGER NOT NULL DEFAULT 0, grp INTEGER NOT NULL DEFAULT 0, built INTEGER NOT NULL DEFAULT 0,
  dropped TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', UNIQUE(source, key));
CREATE INDEX IF NOT EXISTS items_built ON items(built, at);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY, item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  text TEXT NOT NULL, vec BLOB);
CREATE INDEX IF NOT EXISTS chunks_item ON chunks(item);
CREATE TABLE IF NOT EXISTS entities (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, norm TEXT NOT NULL,
  emails TEXT NOT NULL DEFAULT '[]', phones TEXT NOT NULL DEFAULT '[]', org TEXT NOT NULL DEFAULT '',
  forgotten INTEGER NOT NULL DEFAULT 0, mentions INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL, updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS entities_norm ON entities(norm);
CREATE TABLE IF NOT EXISTS entity_keys (key TEXT PRIMARY KEY, entity INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS edges (
  a INTEGER NOT NULL, b INTEGER NOT NULL, kind TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1, PRIMARY KEY(a, b, kind));
CREATE TABLE IF NOT EXISTS facts (
  id INTEGER PRIMARY KEY, entity INTEGER NOT NULL REFERENCES entities(id) ON DELETE CASCADE, text TEXT NOT NULL,
  item INTEGER REFERENCES items(id) ON DELETE SET NULL, chunk INTEGER, at REAL NOT NULL, edited INTEGER NOT NULL DEFAULT 0, vec BLOB);
CREATE INDEX IF NOT EXISTS facts_entity ON facts(entity);
CREATE TABLE IF NOT EXISTS profiles (entity INTEGER PRIMARY KEY, text TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '',
  updated REAL NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS cursors (source TEXT PRIMARY KEY, value TEXT NOT NULL, updated REAL NOT NULL);
"""


class MemoryLocked(Exception):
    """No key yet, or the key does not open the file."""


def _blob(vec: Any) -> bytes | None:
    if vec is None:
        return None
    import numpy as np

    return np.asarray(vec, dtype=np.float16).tobytes()


def _people(raw: list[Person]) -> str:
    return json.dumps([{"name": p.name, "emails": p.emails, "phones": p.phones, "org": p.org} for p in raw])


class Store:
    def __init__(self, path: Path, key: bytes) -> None:
        if len(key) != 32:
            raise MemoryLocked("bad-key")
        try:
            from sqlcipher3 import dbapi2 as sqlcipher
        except ImportError as e:
            raise MemoryLocked("no-runtime") from e
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.db = sqlcipher.connect(str(path), timeout=10, check_same_thread=False)
        self.db.execute(f"PRAGMA key = \"x'{key.hex()}'\"")
        try:
            self.db.execute("SELECT count(*) FROM sqlite_master").fetchone()
        except sqlcipher.DatabaseError as e:
            self.db.close()
            raise MemoryLocked("wrong-key") from e
        self.db.execute("PRAGMA foreign_keys = ON")
        self.db.execute("PRAGMA journal_mode = WAL")
        self.db.executescript(SCHEMA)
        now = time.time()
        self.db.execute(
            "INSERT OR IGNORE INTO entities(id, type, name, norm, created, updated) VALUES (?, 'me', 'You', 'you', ?, ?)", (ME, now, now)
        )
        self.db.commit()
        self.version = 0

    def close(self) -> None:
        self.db.close()

    @contextmanager
    def tx(self) -> Iterator[Any]:
        try:
            yield self.db
            self.db.commit()
        except BaseException:
            self.db.rollback()
            raise
        finally:
            self.version += 1

    # --- Items and cursors ----------------------------------------------------------------------

    def cursor(self, source: str) -> str:
        row = self.db.execute("SELECT value FROM cursors WHERE source = ?", (source,)).fetchone()
        return row[0] if row else ""

    def save_batch(self, source: str, items: list[Item], cursor: str) -> int:
        """Stores the items and moves the cursor in one transaction. Returns how many changed."""
        changed = 0
        with self.tx() as db:
            for it in items:
                row = db.execute("SELECT id, text, mine, title, at FROM items WHERE source = ? AND key = ?", (it.source, it.key)).fetchone()
                if row is None:
                    db.execute(
                        "INSERT INTO items(source, key, at, title, who, text, people, mine, from_me, grp) VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (it.source, it.key, it.at, it.title, it.who, it.text, _people(it.people), json.dumps(it.mine), int(it.from_me), int(it.group)),
                    )
                else:
                    item_id, old_text, old_mine, old_title, old_at = row
                    if not it.append and it.text == old_text and it.title == old_title and it.at == old_at:
                        continue  # read again, unchanged (a calendar read in full): nothing to rebuild
                    text = f"{old_text}\n{it.text}" if it.append and old_text else it.text
                    mine = (json.loads(old_mine) if it.append else []) + it.mine
                    db.execute("DELETE FROM chunks WHERE item = ?", (item_id,))
                    db.execute("DELETE FROM facts WHERE item = ? AND edited = 0", (item_id,))
                    db.execute(
                        "UPDATE items SET at = ?, title = ?, who = ?, text = ?, people = ?, mine = ?, from_me = ?, grp = ?, built = 0, dropped = '' WHERE id = ?",
                        (it.at, it.title, it.who, text[-48_000:], _people(it.people), json.dumps(mine[-200:]), int(it.from_me), int(it.group), item_id),
                    )
                changed += 1
            db.execute(
                "INSERT INTO cursors(source, value, updated) VALUES (?, ?, ?) ON CONFLICT(source) DO UPDATE SET value = excluded.value, updated = excluded.updated",
                (source, cursor, time.time()),
            )
        return changed

    def unbuilt(self, limit: int) -> list[dict]:
        rows = self.db.execute(
            "SELECT id, source, at, title, who, text, people, from_me, grp FROM items WHERE built = 0 ORDER BY at DESC LIMIT ?", (limit,)
        ).fetchall()
        return [
            {"id": r[0], "source": r[1], "at": r[2], "title": r[3], "who": r[4], "text": r[5], "people": json.loads(r[6]), "from_me": bool(r[7]), "group": bool(r[8])}
            for r in rows
        ]

    def count_unbuilt(self) -> int:
        return self.db.execute("SELECT count(*) FROM items WHERE built = 0").fetchone()[0]

    def drop(self, item_id: int, why: str) -> None:
        with self.tx() as db:
            db.execute("DELETE FROM chunks WHERE item = ?", (item_id,))
            db.execute("UPDATE items SET text = '', mine = '[]', built = 1, dropped = ? WHERE id = ?", (why, item_id))

    def finish_item(self, item_id: int, summary: str, chunks: list[tuple[str, Any]]) -> list[int]:
        with self.tx() as db:
            db.execute("DELETE FROM chunks WHERE item = ?", (item_id,))
            ids = []
            for n, (text, vec) in enumerate(chunks):
                cur = db.execute("INSERT INTO chunks(item, n, text, vec) VALUES (?, ?, ?, ?)", (item_id, n, text, _blob(vec)))
                ids.append(cur.lastrowid)
            db.execute("UPDATE items SET built = 1, summary = ? WHERE id = ?", (summary[:400], item_id))
        return ids

    def mine(self, limit: int = 200) -> list[str]:
        """The user's own recent words (sent mail, their chat lines, their notes), newest first."""
        out: list[str] = []
        for (raw,) in self.db.execute("SELECT mine FROM items WHERE mine != '[]' ORDER BY at DESC LIMIT ?", (limit,)):
            out.extend(json.loads(raw))
            if len(out) >= limit:
                break
        return out[:limit]

    # --- Profiles -------------------------------------------------------------------------------

    def dirty_profiles(self, limit: int) -> list[int]:
        return [r[0] for r in self.db.execute(
            "SELECT p.entity FROM profiles p JOIN entities e ON e.id = p.entity WHERE p.dirty = 1 AND e.forgotten = 0 ORDER BY e.mentions DESC LIMIT ?", (limit,)
        )]

    def set_profile(self, entity: int, text: str | None = None, style: str | None = None) -> None:
        with self.tx() as db:
            db.execute("INSERT OR IGNORE INTO profiles(entity) VALUES (?)", (entity,))
            if text is not None:
                db.execute("UPDATE profiles SET text = ?, updated = ?, dirty = 0 WHERE entity = ?", (text[:2000], time.time(), entity))
            if style is not None:
                db.execute("UPDATE profiles SET style = ?, updated = ? WHERE entity = ?", (style[:2000], time.time(), entity))

    def profile(self, entity: int) -> tuple[str, str]:
        row = self.db.execute("SELECT text, style FROM profiles WHERE entity = ?", (entity,)).fetchone()
        return (row[0], row[1]) if row else ("", "")

    # --- The Memory view ------------------------------------------------------------------------

    def stats(self) -> dict[str, int]:
        q = lambda sql: self.db.execute(sql).fetchone()[0]
        return {
            "items": q("SELECT count(*) FROM items WHERE dropped = ''"),
            "people": q("SELECT count(*) FROM entities WHERE type = 'person' AND forgotten = 0"),
            "projects": q("SELECT count(*) FROM entities WHERE type IN ('project', 'organization') AND forgotten = 0"),
            "facts": q("SELECT count(*) FROM facts"),
        }

    def entities(self, kinds: tuple[str, ...], q: str = "", limit: int = 200) -> list[dict]:
        marks = ",".join("?" * len(kinds))
        args: list[Any] = list(kinds)
        where = f"e.type IN ({marks}) AND e.forgotten = 0"
        if q:
            where += " AND (e.norm LIKE ? OR e.emails LIKE ? OR EXISTS (SELECT 1 FROM facts f WHERE f.entity = e.id AND f.text LIKE ?))"
            like = f"%{q.lower()}%"
            args += [like, like, f"%{q}%"]
        rows = self.db.execute(
            f"SELECT e.id, e.type, e.name, e.emails, e.org, e.mentions, (SELECT count(*) FROM facts f WHERE f.entity = e.id), "
            f"COALESCE((SELECT text FROM profiles p WHERE p.entity = e.id), '') FROM entities e WHERE {where} "
            "ORDER BY e.mentions DESC, e.name LIMIT ?",
            [*args, limit],
        ).fetchall()
        return [
            {"id": r[0], "type": r[1], "name": r[2], "emails": json.loads(r[3])[:3], "org": r[4], "mentions": r[5], "facts": r[6], "summary": r[7]}
            for r in rows
        ]

    def facts_of(self, entity: int, limit: int = 100) -> list[dict]:
        rows = self.db.execute(
            "SELECT f.id, f.text, f.at, f.edited, i.source, i.title, i.at FROM facts f LEFT JOIN items i ON i.id = f.item "
            "WHERE f.entity = ? ORDER BY f.at DESC LIMIT ?",
            (entity, limit),
        ).fetchall()
        return [
            {"id": r[0], "text": r[1], "at": r[2], "edited": bool(r[3]), "source": {"kind": r[4], "title": r[5], "at": r[6]} if r[4] else None}
            for r in rows
        ]

    def edit_fact(self, fact_id: int, text: str, vec: Any) -> bool:
        with self.tx() as db:
            cur = db.execute("UPDATE facts SET text = ?, edited = 1, vec = ? WHERE id = ?", (text[:500], _blob(vec), fact_id))
            if cur.rowcount:
                db.execute("UPDATE profiles SET dirty = 1 WHERE entity = (SELECT entity FROM facts WHERE id = ?)", (fact_id,))
        return cur.rowcount > 0

    def delete_fact(self, fact_id: int) -> bool:
        with self.tx() as db:
            row = db.execute("SELECT entity FROM facts WHERE id = ?", (fact_id,)).fetchone()
            cur = db.execute("DELETE FROM facts WHERE id = ?", (fact_id,))
            if row:
                db.execute("UPDATE profiles SET dirty = 1 WHERE entity = ?", (row[0],))
        return cur.rowcount > 0

    def forget(self, entity: int) -> bool:
        """The entity's facts, edges and profile go, and so do the chunks of items that came from or
        went to them. The row stays, marked forgotten, so a later build adds nothing about them."""
        if entity == ME:
            return False
        row = self.db.execute("SELECT emails, phones, name FROM entities WHERE id = ? AND forgotten = 0", (entity,)).fetchone()
        if row is None:
            return False
        emails, phones = set(json.loads(row[0])), {p[-10:] for p in json.loads(row[1])}
        with self.tx() as db:
            db.execute("DELETE FROM facts WHERE entity = ?", (entity,))
            db.execute("DELETE FROM edges WHERE a = ? OR b = ?", (entity, entity))
            db.execute("DELETE FROM profiles WHERE entity = ?", (entity,))
            db.execute("UPDATE entities SET forgotten = 1, org = '', mentions = 0 WHERE id = ?", (entity,))
            if emails or phones:
                for item_id, people in db.execute("SELECT id, people FROM items WHERE dropped = ''").fetchall():
                    for p in json.loads(people):
                        if emails & set(p.get("emails", [])) or phones & {x[-10:] for x in p.get("phones", [])}:
                            db.execute("DELETE FROM chunks WHERE item = ?", (item_id,))
                            db.execute("UPDATE items SET text = '', mine = '[]', built = 1, dropped = 'forgotten' WHERE id = ?", (item_id,))
                            break
        return True

    # --- The graph the Memory view draws ----------------------------------------------------------

    def graph(self, max_entities: int = 90, max_items: int = 60) -> dict:
        """People, organisations, projects and places, the newest items they came from, and the
        links between them, grouped into clusters around "you". Text is titles and summaries only."""
        groups = {
            "person": "People", "organization": "Work", "project": "Work", "place": "Places", "event": "Events",
        }
        item_groups = {
            "mail": "Mail", "messages": "Messages", "notes": "Notes", "calendar": "Calendar",
            "folders": "Files", "screenshots": "Screenshots",
        }
        nodes: list[dict] = []
        me_row = self.db.execute("SELECT name FROM entities WHERE id = ?", (ME,)).fetchone()
        me_summary, _ = self.profile(ME)
        nodes.append({"id": f"e{ME}", "kind": "me", "group": "You", "label": "You", "title": me_row[0] if me_row and me_row[0] != "You" else "You",
                      "snippet": me_summary, "weight": 1.0})
        rows = self.db.execute(
            "SELECT e.id, e.type, e.name, e.org, e.mentions, (SELECT count(*) FROM facts f WHERE f.entity = e.id), "
            "COALESCE((SELECT text FROM profiles p WHERE p.entity = e.id), ''), "
            "COALESCE((SELECT text FROM facts f WHERE f.entity = e.id ORDER BY f.at DESC LIMIT 1), '') "
            "FROM entities e WHERE e.forgotten = 0 AND e.id != ? ORDER BY e.mentions DESC, e.id LIMIT ?",
            (ME, max_entities * 3),
        ).fetchall()
        # The people who matter most, and room for everything else: no one cluster swallows the map.
        people = [r for r in rows if r[1] == "person"][: max_entities // 2]
        rest = [r for r in rows if r[1] != "person"][: max_entities - len(people)]
        rows = sorted(people + rest, key=lambda r: -r[4])
        top = max((r[4] for r in rows), default=1) or 1
        ids: set[str] = {f"e{ME}"}
        for eid, kind, name, org, mentions, nfacts, summary, fact in rows:
            nid = f"e{eid}"
            ids.add(nid)
            nodes.append({
                "id": nid, "kind": "entity", "type": kind, "group": groups.get(kind, "People"), "label": groups.get(kind, "People"),
                "title": name, "snippet": summary or fact or (f"Works at {org}" if org else ""), "facts": nfacts,
                "weight": round(0.25 + 0.75 * min(1.0, mentions / top), 3),
            })
        items = self.db.execute(
            "SELECT id, source, title, summary, at, people FROM items WHERE dropped = '' AND built = 1 ORDER BY at DESC LIMIT ?", (max_items,)
        ).fetchall()
        for iid, source, title, summary, at, _people in items:
            nid = f"i{iid}"
            ids.add(nid)
            nodes.append({"id": nid, "kind": "item", "source": source, "group": item_groups.get(source, "Files"), "label": item_groups.get(source, "Files"),
                          "title": title[:90], "snippet": summary[:220], "at": at, "weight": 0.3})
        edges: list[dict] = []
        seen: set[tuple[str, str]] = set()

        def link(a: str, b: str, kind: str, w: float = 1.0) -> None:
            if a == b or a not in ids or b not in ids:
                return
            key = (a, b) if a < b else (b, a)
            if key in seen:
                return
            seen.add(key)
            edges.append({"a": key[0], "b": key[1], "kind": kind, "weight": round(w, 2)})

        for a, b, kind, w in self.db.execute("SELECT a, b, kind, weight FROM edges").fetchall():
            link(f"e{a}", f"e{b}", kind, min(3.0, w))
        for item, entity in self.db.execute("SELECT DISTINCT item, entity FROM facts WHERE item IS NOT NULL").fetchall():
            link(f"i{item}", f"e{entity}", "mentions")
        by_key = dict(self.db.execute("SELECT key, entity FROM entity_keys").fetchall())
        for iid, _s, _t, _sum, _at, people in items:
            for p in json.loads(people):
                for e in p.get("emails", []):
                    if (ent := by_key.get(f"email:{e}")) is not None:
                        link(f"i{iid}", f"e{ent}", "from")
        # Anything still alone hangs off "you", so nothing floats with no link.
        linked = {e["a"] for e in edges} | {e["b"] for e in edges}
        for n in nodes:
            if n["id"] not in linked and n["kind"] == "entity":
                link(f"e{ME}", n["id"], "knows", 0.5)
        return {"nodes": nodes, "edges": edges}

    # --- Search's view --------------------------------------------------------------------------

    def chunk_vectors(self) -> tuple[list[int], list[bytes]]:
        rows = self.db.execute(
            "SELECT c.id, c.vec FROM chunks c JOIN items i ON i.id = c.item WHERE c.vec IS NOT NULL AND i.dropped = ''"
        ).fetchall()
        return [r[0] for r in rows], [r[1] for r in rows]

    def fact_vectors(self) -> tuple[list[int], list[bytes]]:
        rows = self.db.execute(
            "SELECT f.id, f.vec FROM facts f JOIN entities e ON e.id = f.entity WHERE f.vec IS NOT NULL AND e.forgotten = 0"
        ).fetchall()
        return [r[0] for r in rows], [r[1] for r in rows]
