"""Private Intelligence: the backend's source readers on made-up databases (snapshots, skipped
mail, attributedBody, Notes protobuf, contacts) and the skip rules."""

import sqlite3
import time
from pathlib import Path

import local_fixtures as fx
import pytest

from polly_backend.companion.local.memory import skip
from polly_backend.companion.local.memory.readers import contacts, folders
from polly_backend.companion.local.memory.readers.mail import MailReader, parse_emlx
from polly_backend.companion.local.memory.readers.messages import MessagesReader, decode_attributed
from polly_backend.companion.local.memory.readers.notes import NotesReader, note_text
from polly_backend.companion.local.memory.snapshot import SourceError, snapshot

SINCE = time.time() - 30 * 86400


def test_mail_skips_bulk_junk_and_keeps_own_words(tmp_path: Path) -> None:
    reader = MailReader(root=fx.make_mail(tmp_path))
    batch = reader.read(SINCE, "", 100)
    keys = {it.key for it in batch.items}
    assert keys == {"1", "3", "4"}  # bulk (2) and junk (5) are gone; the code (4) is for skip rules
    sent = next(it for it in batch.items if it.key == "3")
    assert sent.from_me and sent.mine == ["Thursday works. Cheers, Sam"]
    assert "> Can we move" not in sent.text
    first = next(it for it in batch.items if it.key == "1")
    assert "Maya Chen <maya.chen@northwind.test>" in first.who
    assert {e for p in first.people for e in p.emails} >= {"maya.chen@northwind.test", "me@home.test"}
    assert batch.cursor == "5"
    assert reader.read(SINCE, batch.cursor, 100).items == []


def test_mail_batches_move_the_cursor(tmp_path: Path) -> None:
    reader = MailReader(root=fx.make_mail(tmp_path))
    one = reader.read(SINCE, "", 1)
    assert one.more and one.cursor == "1"
    two = reader.read(SINCE, one.cursor, 10)
    assert "1" not in {it.key for it in two.items}


def test_emlx_parse_takes_plain_text() -> None:
    _, text = parse_emlx(fx.emlx("Hi", "a@b.test", "A", "Plain words here", ""))
    assert text == "Plain words here"


def test_messages_windows_names_and_attributed_body(tmp_path: Path) -> None:
    book = contacts.read(fx.make_contacts(tmp_path))
    reader = MessagesReader(path=fx.make_chat(tmp_path), names=book.name_for)
    batch = reader.read(SINCE, "", 100)
    assert len(batch.items) == 1
    window = batch.items[0]
    assert window.append and window.source == "messages"
    assert "Jordan Lee: Are we still on" in window.text
    assert "Me: Yes! 10am at Boulder Barn" in window.text  # from attributedBody
    assert window.mine == ["Yes! 10am at Boulder Barn"]
    assert batch.cursor == "3"


def test_attributed_body_decoder() -> None:
    assert decode_attributed(fx.attributed("hello there")) == "hello there"
    assert decode_attributed(b"") == ""
    assert decode_attributed(b"no marker") == ""


def test_notes_skip_locked_and_read_protobuf(tmp_path: Path) -> None:
    reader = NotesReader(path=fx.make_notes(tmp_path))
    batch = reader.read(SINCE, "", 50)
    assert [it.title for it in batch.items] == ["Flat lease"]
    assert "31 March" in batch.items[0].text
    assert reader.read(SINCE, batch.cursor, 50).items == []
    assert note_text(fx.note_blob("abc def")) == "abc def"
    assert note_text(b"not gzip") == ""


def test_contacts_by_email_and_phone(tmp_path: Path) -> None:
    book = contacts.read(fx.make_contacts(tmp_path))
    assert book.name_for("maya.chen@northwind.test") == "Maya Chen"
    assert book.name_for("+1-555-010-2233") == "Jordan Lee"


def test_missing_column_fails_closed(tmp_path: Path) -> None:
    root = tmp_path / "Mail" / "V10" / "MailData"
    root.mkdir(parents=True)
    db = sqlite3.connect(root / "Envelope Index")
    db.execute("CREATE TABLE messages (ROWID INTEGER PRIMARY KEY, sender INTEGER)")
    db.commit()
    db.close()
    with pytest.raises(SourceError) as e:
        MailReader(root=tmp_path / "Mail").read(SINCE, "", 10)
    assert e.value.code == "schema"


def test_missing_source_is_a_reason_not_empty(tmp_path: Path) -> None:
    with pytest.raises(SourceError) as e:
        MailReader(root=tmp_path / "nowhere").read(SINCE, "", 10)
    assert e.value.code == "not-found"
    with pytest.raises(SourceError):
        snapshot(tmp_path / "missing.db")


def test_skip_rules() -> None:
    assert skip.reason("Your verification code is 482913") == "code"
    assert skip.reason("Click to reset your password") == "password-reset"
    assert skip.reason("card 4111 1111 1111 1111 exp") == "card-number"
    assert skip.reason("We met on 2024 at 10:30, invoice 12345678") == ""
    assert skip.reason("Order 1234 5678 9012 3456") == ""  # not Luhn-valid
    assert skip.strip_quoted("Sounds good\n\nOn Tue, Ann wrote:\n> old") == "Sounds good"


def test_folders_inside_home_only(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(folders, "home", lambda: tmp_path)
    docs = tmp_path / "Docs"
    (docs / ".git").mkdir(parents=True)
    (docs / "plan.md").write_text("The garden plan: plant tomatoes in April along the south fence.")
    (docs / ".git" / "x.md").write_text("ignored ignored ignored ignored")
    assert folders.allowed_root(str(tmp_path)) is None
    assert folders.allowed_root("/etc") is None
    reader = folders.FoldersReader([str(docs)])
    batch = reader.read(0, "", 10)
    assert [it.title for it in batch.items] == ["plan.md"]
    assert reader.read(0, batch.cursor, 10).items == []
