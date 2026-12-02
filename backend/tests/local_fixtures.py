"""Made-up sources for Private Intelligence tests, built in a temporary folder with the same tables
and columns the real apps use: Mail's Envelope Index and `.emlx` files, Messages' `chat.db`,
Notes' `NoteStore.sqlite` (gzip-compressed protobuf bodies) and an AddressBook database.

Every name, address and message here is invented."""

from __future__ import annotations

import gzip
import sqlite3
import time
from pathlib import Path

APPLE = 978307200.0
NOW = time.time()

MAIL = [
    # rowid, mailbox, sender, name, subject, body, extra headers
    (1, "imap://acct/INBOX", "maya.chen@northwind.test", "Maya Chen", "Q3 roadmap review",
     "Hi,\n\nCan we move the Q3 roadmap review to Thursday? I lead the platform team at Northwind and need the numbers first.\n\nMaya", ""),
    (2, "imap://acct/INBOX", "deals@shop.test", "Shop", "48% off everything",
     "Huge sale ends tonight. Unsubscribe here.", "List-Unsubscribe: <mailto:u@shop.test>\n"),
    (3, "imap://acct/Sent%20Messages", "me@home.test", "Sam Rivera", "Re: Q3 roadmap review",
     "Thursday works. Cheers, Sam\n\nOn Mon, Maya Chen wrote:\n> Can we move the review?", ""),
    (4, "imap://acct/INBOX", "no-reply@bank.test", "Bank", "Your verification code",
     "Your verification code is 482913. Do not share it.", ""),
    (5, "imap://acct/Junk", "spam@spam.test", "Spam", "You won", "Claim your prize now", ""),
]

CHAT = [
    # rowid, from_me, handle, text, use attributedBody
    (1, 0, "+1 555 010 2233", "Are we still on for the climbing gym on Saturday?", False),
    (2, 1, "+1 555 010 2233", "Yes! 10am at Boulder Barn", True),
    (3, 0, "+1 555 010 2233", "Great, I'll bring the spare harness", False),
]

NOTES = [
    (1, "Flat lease", "Flat lease ends on 31 March. Landlord is Priya Nair, priya.nair@lettings.test."),
    (2, "Locked diary", "secret thoughts"),
]


def emlx(subject: str, sender: str, name: str, body: str, extra: str) -> bytes:
    msg = (
        f"From: {name} <{sender}>\nTo: Sam Rivera <me@home.test>\nSubject: {subject}\n"
        f"Message-ID: <{abs(hash(subject))}@test>\n{extra}Content-Type: text/plain; charset=utf-8\n\n{body}\n"
    ).encode()
    return str(len(msg)).encode() + b"\n" + msg + b"<?xml version=\"1.0\"?><plist></plist>"


def make_mail(root: Path, rows: list | None = None) -> Path:
    rows = MAIL if rows is None else rows
    v = root / "Mail" / "V10"
    (v / "MailData").mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(v / "MailData" / "Envelope Index")
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS messages (ROWID INTEGER PRIMARY KEY, message_id INTEGER, global_message_id INTEGER, sender INTEGER,
          subject INTEGER, summary INTEGER, date_sent INTEGER, date_received INTEGER, mailbox INTEGER, deleted INTEGER DEFAULT 0,
          list_id_hash INTEGER, unsubscribe_type INTEGER);
        CREATE TABLE IF NOT EXISTS subjects (ROWID INTEGER PRIMARY KEY, subject TEXT);
        CREATE TABLE IF NOT EXISTS addresses (ROWID INTEGER PRIMARY KEY, address TEXT, comment TEXT);
        CREATE TABLE IF NOT EXISTS recipients (ROWID INTEGER PRIMARY KEY, message INTEGER, address INTEGER, type INTEGER, position INTEGER);
        CREATE TABLE IF NOT EXISTS mailboxes (ROWID INTEGER PRIMARY KEY, url TEXT);
        CREATE TABLE IF NOT EXISTS message_global_data (ROWID INTEGER PRIMARY KEY, message_id_header TEXT, model_category INTEGER);
        CREATE TABLE IF NOT EXISTS summaries (ROWID INTEGER PRIMARY KEY, summary TEXT);
        """
    )
    me = db.execute("INSERT INTO addresses(address, comment) VALUES ('me@home.test', 'Sam Rivera')").lastrowid
    for rowid, box, sender, name, subject, body, extra in rows:
        mb = db.execute("SELECT ROWID FROM mailboxes WHERE url = ?", (box,)).fetchone()
        mb = mb[0] if mb else db.execute("INSERT INTO mailboxes(url) VALUES (?)", (box,)).lastrowid
        a = db.execute("INSERT INTO addresses(address, comment) VALUES (?, ?)", (sender, name)).lastrowid
        s = db.execute("INSERT INTO subjects(subject) VALUES (?)", (subject,)).lastrowid
        db.execute(
            "INSERT INTO messages(ROWID, sender, subject, date_received, mailbox, deleted, list_id_hash, unsubscribe_type) VALUES (?,?,?,?,?,0,0,0)",
            (rowid, a, s, int(NOW - 3600 * (10 - rowid)), mb),
        )
        db.execute("INSERT INTO recipients(message, address, type, position) VALUES (?, ?, 0, 0)", (rowid, me))
        folder = v / "acct" / (box.rsplit("/", 1)[-1] + ".mbox") / "Data" / "Messages"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{rowid}.emlx").write_bytes(emlx(subject, sender, name, body, extra))
    db.commit()
    db.close()
    return root / "Mail"


def attributed(text: str) -> bytes:
    raw = text.encode()
    return b"\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85\x92\x84\x84\x84\x08NSString\x01\x94\x84\x01+" + bytes([len(raw)]) + raw + b"\x86\x84"


def make_chat(root: Path, rows: list | None = None) -> Path:
    rows = CHAT if rows is None else rows
    path = root / "Messages" / "chat.db"
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.executescript(
        """
        CREATE TABLE IF NOT EXISTS message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, handle_id INTEGER, date INTEGER,
          is_from_me INTEGER, associated_message_type INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, is_spam INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS handle (ROWID INTEGER PRIMARY KEY, id TEXT);
        CREATE TABLE IF NOT EXISTS chat (ROWID INTEGER PRIMARY KEY, chat_identifier TEXT, display_name TEXT, style INTEGER,
          is_filtered INTEGER DEFAULT 0, is_blackholed INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS chat_message_join (chat_id INTEGER, message_id INTEGER);
        CREATE TABLE IF NOT EXISTS chat_handle_join (chat_id INTEGER, handle_id INTEGER);
        """
    )
    if not db.execute("SELECT 1 FROM chat").fetchone():
        db.execute("INSERT INTO chat(ROWID, chat_identifier, display_name, style) VALUES (1, '+15550102233', '', 45)")
    for rowid, from_me, handle, text, use_blob in rows:
        h = db.execute("SELECT ROWID FROM handle WHERE id = ?", (handle,)).fetchone()
        h = h[0] if h else db.execute("INSERT INTO handle(id) VALUES (?)", (handle,)).lastrowid
        if not db.execute("SELECT 1 FROM chat_handle_join WHERE handle_id = ?", (h,)).fetchone():
            db.execute("INSERT INTO chat_handle_join VALUES (1, ?)", (h,))
        date = int((NOW - APPLE - 600 + rowid) * 1e9)
        db.execute(
            "INSERT INTO message(ROWID, text, attributedBody, handle_id, date, is_from_me) VALUES (?,?,?,?,?,?)",
            (rowid, None if use_blob else text, attributed(text) if use_blob else None, h, date, from_me),
        )
        db.execute("INSERT INTO chat_message_join VALUES (1, ?)", (rowid,))
    db.commit()
    db.close()
    return path


def _proto_field(number: int, payload: bytes) -> bytes:
    def varint(n: int) -> bytes:
        out = b""
        while True:
            b = n & 0x7F
            n >>= 7
            out += bytes([b | (0x80 if n else 0)])
            if not n:
                return out

    return varint((number << 3) | 2) + varint(len(payload)) + payload


def note_blob(text: str) -> bytes:
    note = _proto_field(2, text.encode())
    doc = _proto_field(3, note)
    return gzip.compress(_proto_field(2, doc))


def make_notes(root: Path) -> Path:
    path = root / "Notes" / "NoteStore.sqlite"
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.executescript(
        """
        CREATE TABLE ZICCLOUDSYNCINGOBJECT (Z_PK INTEGER PRIMARY KEY, ZTITLE1 TEXT, ZMODIFICATIONDATE1 REAL, ZISPASSWORDPROTECTED INTEGER,
          ZMARKEDFORDELETION INTEGER, ZFOLDER INTEGER, ZFOLDERTYPE INTEGER);
        CREATE TABLE ZICNOTEDATA (Z_PK INTEGER PRIMARY KEY, ZNOTE INTEGER, ZDATA BLOB);
        """
    )
    for pk, title, text in NOTES:
        locked = 1 if "Locked" in title else 0
        db.execute("INSERT INTO ZICCLOUDSYNCINGOBJECT VALUES (?,?,?,?,0,NULL,NULL)", (pk, title, NOW - APPLE - 100 * pk, locked))
        db.execute("INSERT INTO ZICNOTEDATA(ZNOTE, ZDATA) VALUES (?, ?)", (pk, note_blob(text)))
    db.commit()
    db.close()
    return path


def make_contacts(root: Path) -> Path:
    base = root / "AddressBook"
    base.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(base / "AddressBook-v22.abcddb")
    db.executescript(
        """
        CREATE TABLE ZABCDRECORD (Z_PK INTEGER PRIMARY KEY, ZFIRSTNAME TEXT, ZLASTNAME TEXT, ZORGANIZATION TEXT);
        CREATE TABLE ZABCDEMAILADDRESS (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZADDRESS TEXT);
        CREATE TABLE ZABCDPHONENUMBER (Z_PK INTEGER PRIMARY KEY, ZOWNER INTEGER, ZFULLNUMBER TEXT);
        INSERT INTO ZABCDRECORD VALUES (1, 'Maya', 'Chen', 'Northwind'), (2, 'Jordan', 'Lee', '');
        INSERT INTO ZABCDEMAILADDRESS VALUES (1, 1, 'Maya.Chen@northwind.test');
        INSERT INTO ZABCDPHONENUMBER VALUES (1, 2, '(555) 010-2233');
        """
    )
    db.commit()
    db.close()
    return base
