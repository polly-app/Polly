"""The build: read what is new from each source, then turn it into memory.

1. **Read.** Each source on, from its cursor, a batch at a time (500 rows, at most 3,000 a build).
   `skip.reason` drops codes, resets and card numbers before anything is stored. A batch and its
   cursor are saved in one transaction. A source that fails records its reason and the others go on.
   Contacts are read in full and seed people (they never become items).
2. **Build each new item**, newest first: triage (junk and sensitive items are dropped and their
   text deleted); chunks of about 1,200 characters, embedded; people from the item's own headers
   linked to the user; the model's entities, edges and facts for up to four chunks. All of an item
   is written in one transaction, so a stop leaves no half-built item.
3. **Profiles** of entities whose facts changed (40 a build), and the user's writing style when
   they wrote something new.

`should_stop` is asked between steps (the user came back, the Mac went on battery or got hot); a
stopped build keeps its cursors and goes on next time."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from .. import prompts
from ..runtime import RuntimeError_
from . import graph, skip
from .readers import Batch, Item, Reader
from .readers.contacts import Book
from .snapshot import SourceError
from .store import ME, Store

log = logging.getLogger("polly.companion.local")

READ_BATCH = 500
READ_CAP = 3000
BUILD_BATCH = 20
CHUNK = 1200
OVERLAP = 150
EXTRACT_CHUNKS = 4
PROFILES_MAX = 40

Progress = Callable[[str, int, int], Awaitable[None] | None]
AppReader = Callable[[str, float, str, int], Awaitable[Batch]]


@dataclass
class Outcome:
    ok: bool = True
    stopped: bool = False
    error: str = ""
    read: int = 0
    built: int = 0
    dropped: int = 0
    sources: dict[str, str] = field(default_factory=dict)


def chunks_of(text: str, size: int = CHUNK, overlap: int = OVERLAP) -> list[str]:
    text = text.strip()
    if len(text) <= size:
        return [text] if text else []
    out: list[str] = []
    start = 0
    while start < len(text):
        end = min(len(text), start + size)
        if end < len(text):
            cut = max(text.rfind("\n\n", start + size // 2, end), text.rfind("\n", start + size // 2, end), text.rfind(". ", start + size // 2, end))
            if cut > start:
                end = cut + 1
        out.append(text[start:end].strip())
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return [c for c in out if c]


def _date(at: float) -> str:
    return time.strftime("%Y-%m-%d", time.localtime(at)) if at else ""


class Builder:
    def __init__(
        self,
        store: Store,
        runtime: Any,
        sources: dict[str, float],
        readers: dict[str, Reader],
        app_reader: AppReader | None = None,
        book: Callable[[], Book] | None = None,
        should_stop: Callable[[], bool] = lambda: False,
        on_progress: Progress | None = None,
    ) -> None:
        self.store = store
        self.runtime = runtime
        self.sources = sources  # source -> since (seconds since 1970)
        self.readers = readers
        self.app_reader = app_reader
        self.book = book
        self.should_stop = should_stop
        self.on_progress = on_progress
        self.wrote_mine = False

    async def _progress(self, phase: str, done: int, total: int) -> None:
        if self.on_progress is None:
            return
        r = self.on_progress(phase, done, total)
        if asyncio.iscoroutine(r):
            await r

    async def run(self) -> Outcome:
        out = Outcome()
        try:
            await self._read(out)
            if not out.stopped:
                await self._build(out)
            if not out.stopped:
                await self._profiles()
        except RuntimeError_ as e:
            out.ok = False
            out.error = f"model-{e.code}"
        except Exception:
            log.exception("the memory build failed")
            out.ok = False
            out.error = "build-failed"
        if self.should_stop() and out.ok:
            out.stopped = True
        return out

    # --- 1. Read ------------------------------------------------------------------------------

    async def _read(self, out: Outcome) -> None:
        if "contacts" in self.sources and self.book is not None:
            try:
                book = await asyncio.to_thread(self.book)
                with self.store.tx() as db:
                    for p in book.people:
                        graph.resolve(db, "person", p.name, p.emails, p.phones, p.org)
            except SourceError as e:
                out.sources["contacts"] = e.code
        for source, since in self.sources.items():
            if source == "contacts":
                continue
            read = 0
            while read < READ_CAP:
                if self.should_stop():
                    out.stopped = True
                    return
                cursor = self.store.cursor(source)
                try:
                    if source in self.readers:
                        batch = await asyncio.to_thread(self.readers[source].read, since, cursor, READ_BATCH)
                    elif self.app_reader is not None:
                        batch = await self.app_reader(source, since, cursor, READ_BATCH)
                    else:
                        out.sources[source] = "not-connected"
                        break
                except SourceError as e:
                    out.sources[source] = e.code
                    break
                except Exception:  # noqa: BLE001
                    log.warning("reading %s failed", source)
                    out.sources[source] = "read-failed"
                    break
                kept = [it for it in batch.items if not skip.reason(it.text, it.title)]
                self.store.save_batch(source, kept, batch.cursor)
                read += len(batch.items)
                out.read += len(kept)
                if any(it.mine for it in kept):
                    self.wrote_mine = True
                await self._progress("read", out.read, 0)
                if not batch.more or not batch.items:
                    break

    # --- 2. Build -----------------------------------------------------------------------------

    async def _build(self, out: Outcome) -> None:
        total = self.store.count_unbuilt()
        done = 0
        await self._progress("build", 0, total)
        while True:
            rows = self.store.unbuilt(BUILD_BATCH)
            if not rows:
                return
            for row in rows:
                if self.should_stop():
                    out.stopped = True
                    return
                await self._item(row, out)
                done += 1
                await self._progress("build", done, max(total, done))

    async def _item(self, row: dict, out: Outcome) -> None:
        rt = self.runtime
        answer = await rt.generate("triage", prompts.TRIAGE_SYSTEM, prompts.triage(row["source"], row["title"], row["who"], row["text"]), max_tokens=160)
        verdict = prompts.parse_json(answer)
        if not isinstance(verdict, dict):
            verdict = {}
        if verdict.get("junk") is True or verdict.get("sensitive") is True:
            self.store.drop(row["id"], "sensitive" if verdict.get("sensitive") is True else "junk")
            out.dropped += 1
            return
        summary = str(verdict.get("summary") or "")[:400]
        # The sender of the user's own sent mail is the user.
        if row["from_me"] and row["people"]:
            with self.store.tx() as db:
                graph.claim_me(db, row["people"][0].get("emails", []), row["people"][0].get("phones", []))
        me = graph.me_line(self.store.db)
        system = f"{prompts.EXTRACT_SYSTEM}\n{me}. That line is only to know who \"me\" is: never a fact." if me else prompts.EXTRACT_SYSTEM
        own = set(json.loads(self.store.db.execute("SELECT emails FROM entities WHERE id = ?", (ME,)).fetchone()[0]))
        pieces = chunks_of(row["text"])
        heads = [f"{row['title']}\n{p}" for p in pieces]
        vecs = await rt.embed(heads, "document") if heads else []
        extracted: list[tuple[int, dict]] = []
        for n, piece in enumerate(pieces[:EXTRACT_CHUNKS]):
            raw = await rt.generate(
                "extract",
                system,
                prompts.extract(row["source"], row["title"], row["who"], n, piece, _date(row["at"])),
                max_tokens=700,
            )
            got = prompts.parse_json(raw)
            if isinstance(got, dict):
                extracted.append((n, got))
        fact_texts: list[tuple[int, str, str]] = []  # chunk n, about, text
        for n, got in extracted:
            for f in got.get("facts") or []:
                if isinstance(f, dict) and isinstance(f.get("text"), str) and isinstance(f.get("about"), str):
                    # A fact that only says where the user writes from is not one.
                    if any(e in f["text"].lower() for e in own):
                        continue
                    fact_texts.append((n, f["about"], f["text"]))
        fact_vecs = await rt.embed([t for _, _, t in fact_texts], "document") if fact_texts else []
        with self.store.tx() as db:
            db.execute("DELETE FROM chunks WHERE item = ?", (row["id"],))
            chunk_ids = []
            from .store import _blob

            for n, piece in enumerate(pieces):
                cur = db.execute("INSERT INTO chunks(item, n, text, vec) VALUES (?, ?, ?, ?)", (row["id"], n, piece, _blob(vecs[n]) if len(vecs) else None))
                chunk_ids.append(cur.lastrowid)
            # People from the item's own headers: linked to the user without asking the model.
            for p in row["people"][1:] if row["from_me"] else row["people"]:
                eid = graph.resolve(db, "person", p.get("name", ""), p.get("emails", []), p.get("phones", []), p.get("org", ""))
                graph.edge(db, ME, eid, "knows")
            names: dict[str, int | None] = {}
            for _, got in extracted:
                for e in got.get("entities") or []:
                    if not isinstance(e, dict) or not isinstance(e.get("name"), str):
                        continue
                    emails = [e["email"]] if isinstance(e.get("email"), str) else []
                    eid = graph.resolve(db, str(e.get("type") or "person"), e["name"], emails, [], str(e.get("org") or ""))
                    names[graph.norm(e["name"])] = eid
                    if isinstance(e.get("org"), str) and e["org"].strip() and e.get("type", "person") == "person":
                        org = graph.resolve(db, "organization", e["org"])
                        graph.edge(db, eid, org, "works_at")
                for g in got.get("edges") or []:
                    if isinstance(g, dict) and isinstance(g.get("a"), str) and isinstance(g.get("b"), str):
                        a = names.get(graph.norm(g["a"])) or graph.resolve(db, "person", g["a"])
                        b = names.get(graph.norm(g["b"])) or graph.resolve(db, "person", g["b"])
                        graph.edge(db, a, b, str(g.get("kind") or "related_to"))
            for i, (n, about, text) in enumerate(fact_texts):
                eid = names.get(graph.norm(about))
                if eid is None and graph.norm(about) not in names:
                    eid = graph.resolve(db, "person", about)
                graph.fact(db, eid, text, row["id"], chunk_ids[n] if n < len(chunk_ids) else None, row["at"], fact_vecs[i] if len(fact_vecs) else None)
            db.execute("UPDATE items SET built = 1, summary = ? WHERE id = ?", (summary, row["id"]))
        out.built += 1

    # --- 3. Profiles --------------------------------------------------------------------------

    async def _profiles(self) -> None:
        rt = self.runtime
        db = self.store.db
        if self.wrote_mine or not self.store.profile(ME)[1]:
            samples = self.store.mine(60)
            if samples:
                cleaned = [s for s in (skip.strip_quoted(x) for x in samples) if len(s) > 2]
                if cleaned:
                    style = await rt.generate("style", prompts.STYLE_SYSTEM, prompts.style(cleaned), max_tokens=220)
                    self.store.set_profile(ME, style=style.strip())
        for eid in self.store.dirty_profiles(PROFILES_MAX):
            if self.should_stop():
                return
            row = db.execute("SELECT name, type FROM entities WHERE id = ?", (eid,)).fetchone()
            if row is None:
                continue
            facts = [r[0] for r in db.execute("SELECT text FROM facts WHERE entity = ? ORDER BY at DESC LIMIT 40", (eid,))]
            if not facts:
                self.store.set_profile(eid, text="")
                continue
            links = [f"{n} ({k.replace('_', ' ')})" for _, n, k in graph.neighbours(db, eid, 8)]
            text = await rt.generate("profile", prompts.PROFILE_SYSTEM, prompts.profile(row[0], row[1], facts, links), max_tokens=200)
            self.store.set_profile(eid, text=text.strip())


def item_from_app(raw: dict, source: str) -> Item | None:
    """An item the Mac app read (Calendar, screenshot text), checked and cut to size."""
    from .readers import Person, cap

    try:
        key = str(raw["key"])[:300]
        text = str(raw.get("text") or "").strip()
        at = float(raw.get("at") or 0)
    except (KeyError, TypeError, ValueError):
        return None
    if not key or not text:
        return None
    people = []
    for p in raw.get("people") or []:
        if isinstance(p, dict):
            people.append(Person(name=str(p.get("name") or "")[:120], emails=[str(e).lower()[:200] for e in (p.get("emails") or [])][:5]))
    return Item(source=source, key=key, at=at, title=str(raw.get("title") or "")[:300], text=cap(text, 24 * 1024), who=str(raw.get("who") or "")[:500], people=people)


def batch_from_app(reply: dict, source: str) -> Batch:
    if reply.get("ok") is not True:
        raise SourceError(str(reply.get("error") or "read-failed")[:40])
    items = [it for it in (item_from_app(r, source) for r in (reply.get("items") or [])[:READ_BATCH] if isinstance(r, dict)) if it]
    return Batch(items, str(reply.get("cursor") or "")[:200], bool(reply.get("more")))


def dumps(outcome: Outcome) -> str:
    return json.dumps(outcome.__dict__)
