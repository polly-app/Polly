"""Private Intelligence: the encrypted memory, the build on made-up sources with the stand-in
runtime, entity merging, cursors, search budgets and Forget."""

import asyncio
import json
import time
from pathlib import Path

import local_fixtures as fx
import pytest

from polly_backend.companion.local.memory import graph
from polly_backend.companion.local.memory.build import Builder, batch_from_app, chunks_of
from polly_backend.companion.local.memory.readers.contacts import read as read_book
from polly_backend.companion.local.memory.readers.mail import MailReader
from polly_backend.companion.local.memory.readers.messages import MessagesReader
from polly_backend.companion.local.memory.readers.notes import NotesReader
from polly_backend.companion.local.memory.search import Search
from polly_backend.companion.local.memory.store import ME, MemoryLocked, Store
from polly_backend.companion.local.runtime import FakeRuntime

KEY = bytes(range(32))
SINCE = time.time() - 30 * 86400


def extract_script(_system: str, user: str) -> str:
    """Entities and facts the way the real model answers, drawn from the fixture text."""
    out: dict = {"entities": [], "edges": [], "facts": []}
    if "Q3 roadmap" in user and "platform team" in user:
        out["entities"] = [{"name": "Maya Chen", "type": "person", "email": "maya.chen@northwind.test", "org": "Northwind"}]
        out["facts"] = [{"about": "Maya Chen", "text": "Maya Chen leads the platform team at Northwind"}]
        out["edges"] = [{"a": "me", "b": "Maya Chen", "kind": "works_with"}]
    if "Flat lease" in user:
        out["entities"] = [{"name": "Priya Nair", "type": "person", "email": "priya.nair@lettings.test"}]
        out["facts"] = [{"about": "me", "text": "The user's flat lease ends on 31 March"}, {"about": "Priya Nair", "text": "Priya Nair is the user's landlord"}]
    if "Boulder Barn" in user:
        out["facts"] = [{"about": "Jordan Lee", "text": "Jordan Lee climbs with the user on Saturdays at Boulder Barn"}]
    return json.dumps(out)


def make_builder(tmp_path: Path, store: Store, rt: FakeRuntime) -> Builder:
    fx.make_mail(tmp_path)
    fx.make_chat(tmp_path)
    fx.make_notes(tmp_path)
    fx.make_contacts(tmp_path)
    book = read_book(tmp_path / "AddressBook")
    readers = {
        "mail": MailReader(root=tmp_path / "Mail"),
        "messages": MessagesReader(path=tmp_path / "Messages" / "chat.db", names=book.name_for),
        "notes": NotesReader(path=tmp_path / "Notes" / "NoteStore.sqlite"),
    }
    sources = {"mail": SINCE, "messages": SINCE, "notes": SINCE, "contacts": SINCE}
    return Builder(store, rt, sources, readers, book=lambda: book)


@pytest.fixture
def store(tmp_path: Path):
    s = Store(tmp_path / "local" / "memory.db", KEY)
    yield s
    s.close()


def test_encrypted_and_needs_the_key(tmp_path: Path, store: Store) -> None:
    with store.tx() as db:
        graph.fact(db, ME, "The user's favourite tea is genmaicha", None, None, time.time())
    store.db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    raw = b"".join(p.read_bytes() for p in (tmp_path / "local").iterdir() if p.is_file())
    assert b"genmaicha" not in raw
    with pytest.raises(MemoryLocked):
        Store(tmp_path / "local" / "memory.db", bytes(32))
    with pytest.raises(MemoryLocked):
        Store(tmp_path / "local" / "memory.db", b"short")


def test_build_reads_triages_links_and_profiles(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    out = asyncio.run(make_builder(tmp_path, store, rt).run())
    assert out.ok and not out.stopped, out
    assert out.sources == {}
    db = store.db
    # The verification code never entered the memory; bulk and junk were never read.
    titles = {r[0] for r in db.execute("SELECT title FROM items")}
    assert "Your verification code" not in titles
    assert "48% off everything" not in titles
    # Contacts seeded people and the mail's sender merged into the same person by email.
    maya = db.execute("SELECT id, name, org FROM entities WHERE norm = 'maya chen'").fetchall()
    assert len(maya) == 1 and maya[0][2] == "Northwind"
    facts = [r[0] for r in db.execute("SELECT text FROM facts")]
    assert "Maya Chen leads the platform team at Northwind" in facts
    assert "The user's flat lease ends on 31 March" in facts
    assert db.execute("SELECT count(*) FROM facts WHERE entity = ?", (ME,)).fetchone()[0] >= 1
    # The sender of the user's own sent mail is the user, never a person of their own.
    assert db.execute("SELECT count(*) FROM entities WHERE norm = 'sam rivera' AND type != 'me'").fetchone()[0] == 0
    assert db.execute("SELECT name FROM entities WHERE id = ?", (ME,)).fetchone()[0] == "Sam Rivera"
    assert "me@home.test" in json.loads(db.execute("SELECT emails FROM entities WHERE id = ?", (ME,)).fetchone()[0])
    # Jordan comes from Contacts (phone) and from the chat handle: one person.
    assert db.execute("SELECT count(*) FROM entities WHERE norm = 'jordan lee'").fetchone()[0] == 1
    # Every item is built; chunks have embeddings; the user's style was written from what they sent.
    assert store.count_unbuilt() == 0
    assert db.execute("SELECT count(*) FROM chunks WHERE vec IS NULL").fetchone()[0] == 0
    assert store.profile(ME)[1]
    assert store.profile(maya[0][0])[0]
    assert any(task == "triage" for task, _ in rt.calls)


def test_second_build_reads_only_new_items(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    builder = make_builder(tmp_path, store, rt)
    asyncio.run(builder.run())
    before = store.db.execute("SELECT count(*) FROM items").fetchone()[0]
    rt.calls.clear()
    again = asyncio.run(builder.run())
    assert again.read == 0 and again.built == 0
    assert not any(task in ("triage", "extract") for task, _ in rt.calls)
    # A new chat message adds to the same day's window and rebuilds it.
    fx.make_chat(tmp_path, [(4, 1, "+1 555 010 2233", "See you there", False)])
    third = asyncio.run(builder.run())
    assert third.read == 1 and third.built == 1
    assert store.db.execute("SELECT count(*) FROM items").fetchone()[0] == before
    window = store.db.execute("SELECT text FROM items WHERE source = 'messages'").fetchone()[0]
    assert "Boulder Barn" in window and "See you there" in window


def test_triage_drops_junk_and_deletes_its_text(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"triage": lambda s, u: '{"junk": true, "sensitive": false, "summary": ""}'})
    out = asyncio.run(make_builder(tmp_path, store, rt).run())
    assert out.dropped >= 3
    assert store.db.execute("SELECT count(*) FROM items WHERE dropped = '' AND built = 1").fetchone()[0] == 0
    assert store.db.execute("SELECT count(*) FROM items WHERE dropped != '' AND text != ''").fetchone()[0] == 0


def test_a_stopped_build_keeps_cursors_and_goes_on(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    builder = make_builder(tmp_path, store, rt)
    calls = {"n": 0}

    def stop() -> bool:
        calls["n"] += 1
        return calls["n"] > 6

    builder.should_stop = stop
    out = asyncio.run(builder.run())
    assert out.stopped
    assert store.count_unbuilt() > 0
    builder.should_stop = lambda: False
    out = asyncio.run(builder.run())
    assert out.ok and store.count_unbuilt() == 0


def test_failed_source_is_reported_others_go_on(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    builder = make_builder(tmp_path, store, rt)
    builder.readers["mail"] = MailReader(root=tmp_path / "missing")
    out = asyncio.run(builder.run())
    assert out.sources == {"mail": "not-found"}
    assert store.db.execute("SELECT count(*) FROM items WHERE source = 'notes'").fetchone()[0] == 1


def test_search_names_facts_and_budget(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    asyncio.run(make_builder(tmp_path, store, rt).run())
    search = Search(store, rt)
    found = asyncio.run(search.query("Reply to Maya Chen about the roadmap review"))
    assert "Maya Chen" in found.named
    assert "leads the platform team" in found.text
    small = asyncio.run(search.query("Reply to Maya Chen about the roadmap review", budget_tokens=20))
    assert len(small.text) <= 80
    lease = asyncio.run(search.query("when does my flat lease end"))
    assert "31 March" in lease.text


def test_forget_removes_facts_chunks_and_stays_forgotten(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    builder = make_builder(tmp_path, store, rt)
    asyncio.run(builder.run())
    maya = store.db.execute("SELECT id FROM entities WHERE norm = 'maya chen'").fetchone()[0]
    assert store.forget(maya)
    assert store.db.execute("SELECT count(*) FROM facts WHERE entity = ?", (maya,)).fetchone()[0] == 0
    found = asyncio.run(Search(store, rt).query("Maya Chen roadmap platform team"))
    assert "Maya" not in found.text
    assert not store.forget(ME)
    # A later build that sees her again adds nothing about her.
    fx.make_mail(tmp_path, [(6, "imap://acct/INBOX", "maya.chen@northwind.test", "Maya Chen", "Q3 roadmap again",
                             "Q3 roadmap: I lead the platform team at Northwind, numbers attached.", "")])
    asyncio.run(builder.run())
    assert store.db.execute("SELECT count(*) FROM facts WHERE entity = ?", (maya,)).fetchone()[0] == 0
    assert store.db.execute("SELECT forgotten FROM entities WHERE id = ?", (maya,)).fetchone()[0] == 1


def test_graph_for_the_memory_view(tmp_path: Path, store: Store) -> None:
    rt = FakeRuntime({"extract": extract_script})
    asyncio.run(make_builder(tmp_path, store, rt).run())
    g = store.graph()
    ids = {n["id"] for n in g["nodes"]}
    assert g["nodes"][0]["kind"] == "me" and g["nodes"][0]["title"] == "Sam Rivera"
    groups = {n["group"] for n in g["nodes"]}
    assert {"You", "People", "Mail", "Notes", "Messages"} <= groups
    assert all(e["a"] in ids and e["b"] in ids for e in g["edges"])
    maya = next(n for n in g["nodes"] if n.get("title") == "Maya Chen")
    assert any(maya["id"] in (e["a"], e["b"]) for e in g["edges"])
    assert all("text" not in n for n in g["nodes"])  # titles and summaries only, never an item's text


def test_edit_and_delete_fact(tmp_path: Path, store: Store) -> None:
    with store.tx() as db:
        fid = graph.fact(db, ME, "The user prefers morning meetings", None, None, time.time())
    assert store.edit_fact(fid, "The user prefers afternoon meetings", None)
    assert store.facts_of(ME)[0]["edited"] is True
    assert store.delete_fact(fid)
    assert store.facts_of(ME) == []


def test_claim_me_moves_an_earlier_person_into_the_user(store: Store) -> None:
    with store.tx() as db:
        sam = graph.resolve(db, "person", "Sam Rivera", ["me@home.test"])
        graph.fact(db, sam, "Sam Rivera prefers morning meetings", None, None, time.time())
        graph.claim_me(db, ["Me@Home.test"])
        assert graph.resolve(db, "person", "Sam", ["me@home.test"]) == ME
    assert store.db.execute("SELECT count(*) FROM entities WHERE id = ?", (sam,)).fetchone()[0] == 0
    assert [f["text"] for f in store.facts_of(ME)] == ["Sam Rivera prefers morning meetings"]
    with store.tx() as db:
        assert "me@home.test" in graph.me_line(db)


def test_entity_merge_rules(store: Store) -> None:
    with store.tx() as db:
        a = graph.resolve(db, "person", "Maya", ["maya@x.test"])
        b = graph.resolve(db, "person", "Maya Chen", ["maya@x.test"])
        c = graph.resolve(db, "person", "maya chen")
        d = graph.resolve(db, "person", "Someone", [], ["+44 20 7946 0000"])
        e = graph.resolve(db, "person", "", [], ["020 7946 0000"])
        assert graph.resolve(db, "person", "me") == ME
        assert graph.resolve(db, "person", "") is None
    assert a == b == c
    assert d == e
    assert store.db.execute("SELECT name FROM entities WHERE id = ?", (a,)).fetchone()[0] == "Maya Chen"


def test_chunks_and_app_items() -> None:
    text = "\n\n".join(f"Paragraph {i} " + "word " * 60 for i in range(10))
    parts = chunks_of(text)
    assert len(parts) > 2 and all(len(p) <= 1300 for p in parts)
    batch = batch_from_app({"ok": True, "items": [{"key": "e1", "text": "Dentist at 9", "at": 1, "title": "Dentist"}, {"key": "", "text": "x"}], "cursor": "c"}, "calendar")
    assert [it.key for it in batch.items] == ["e1"] and batch.cursor == "c"
