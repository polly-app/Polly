"""Apple Mail: the rows of Mail's `Envelope Index` (a snapshot, see `snapshot.py`) and the message
files (`.emlx`) under `~/Library/Mail/V<n>/`.

- Skipped: deleted messages; junk, trash, drafts and the Gmail "All Mail" copy (by the mailbox's
  URL); bulk mail (a list id or an unsubscribe link); Mail's own promotion and update categories.
- An `.emlx` file is the message's byte count on the first line, the RFC 822 message, then a
  property list. Only text is kept (HTML is stripped, attachments are not read), cut to 24 KB.
  Quoted earlier messages are cut off: each message is its own item.
- Sent mail is the user's own writing (`mine`), used for their writing style.
- The cursor is the last ROWID read, so a build reads only newer rows."""

from __future__ import annotations

import email
import email.policy
import html
import re
from pathlib import Path

from ..skip import strip_quoted
from ..snapshot import SourceError, columns, opened, require
from . import Batch, Item, Person, cap, home

MAX_BYTES = 24 * 1024
SKIP_BOXES = ("junk", "spam", "trash", "deleted", "/bin", "drafts", "all%20mail", "all mail", "outbox")
SKIP_CATEGORIES = (2, 3)  # Mail's updates and promotions
_TAG = re.compile(r"<(script|style)[^>]*>.*?</\1>|<[^>]+>", re.DOTALL | re.IGNORECASE)
_WS = re.compile(r"[ \t ]+")
_BLANKS = re.compile(r"\n{3,}")


def mail_root(root: Path | None = None) -> Path:
    base = root or home() / "Library/Mail"
    try:
        versions = sorted((p for p in base.iterdir() if p.is_dir() and re.fullmatch(r"V\d+", p.name)), key=lambda p: int(p.name[1:]))
    except PermissionError as e:
        raise SourceError("no-full-disk-access") from e
    except OSError as e:
        raise SourceError("not-found") from e
    if not versions:
        raise SourceError("not-found")
    return versions[-1]


def html_to_text(raw: str) -> str:
    text = _TAG.sub(" ", raw)
    text = re.sub(r"(?i)<br\s*/?>|</p>", "\n", text)
    text = html.unescape(text)
    text = _WS.sub(" ", text)
    return _BLANKS.sub("\n\n", text).strip()


def parse_emlx(data: bytes) -> tuple[str, str]:
    """(Message-ID header, plain text) of one `.emlx` file."""
    head, _, rest = data.partition(b"\n")
    try:
        count = int(head.strip())
        message = rest[:count]
    except ValueError:
        message = data
    msg = email.message_from_bytes(message, policy=email.policy.default)
    plain, rich = "", ""
    for part in msg.walk():
        if part.is_multipart() or part.get_content_disposition() == "attachment":
            continue
        ctype = part.get_content_type()
        try:
            content = part.get_content()
        except (LookupError, ValueError, AssertionError):
            continue
        if not isinstance(content, str):
            continue
        if ctype == "text/plain" and not plain:
            plain = content
        elif ctype == "text/html" and not rich:
            rich = content
    text = plain or (html_to_text(rich) if rich else "")
    return str(msg.get("Message-ID", "") or ""), text.replace("\r\n", "\n").strip()


def is_bulk_headers(data: bytes) -> bool:
    head = data[:16384].lower()
    return b"\nlist-unsubscribe:" in head or b"\nprecedence: bulk" in head or b"\nprecedence: list" in head


class MailReader:
    source = "mail"

    def __init__(self, root: Path | None = None, tmp_root: Path | None = None) -> None:
        self.root = root
        self.tmp_root = tmp_root
        self._files: dict[int, Path] | None = None

    def _index(self, vdir: Path) -> dict[int, Path]:
        """ROWID -> its `.emlx` file (a full file before a `.partial.emlx`)."""
        if self._files is not None:
            return self._files
        files: dict[int, Path] = {}
        for path in vdir.rglob("*.emlx"):
            if path.is_symlink() or "Attachments" in path.parts:
                continue
            stem = path.name.split(".", 1)[0]
            if not stem.isdigit():
                continue
            rowid = int(stem)
            if rowid in files and not files[rowid].name.endswith(".partial.emlx"):
                continue
            files[rowid] = path
        self._files = files
        return files

    def read(self, since: float, cursor: str, limit: int) -> Batch:
        vdir = mail_root(self.root)
        index_path = vdir / "MailData" / "Envelope Index"
        last = int(cursor) if cursor.isdigit() else 0
        with opened(index_path, self.tmp_root) as db:
            have = require(db, "messages", ("ROWID", "sender", "subject", "date_received", "mailbox", "deleted"))
            require(db, "addresses", ("ROWID", "address", "comment"))
            require(db, "subjects", ("ROWID", "subject"))
            require(db, "mailboxes", ("ROWID", "url"))
            extra, joins, where = [], [], []
            if "list_id_hash" in have:
                where.append("COALESCE(m.list_id_hash, 0) = 0")
            if "unsubscribe_type" in have:
                where.append("COALESCE(m.unsubscribe_type, 0) = 0")
            if "global_message_id" in have and "model_category" in columns(db, "message_global_data"):
                joins.append("LEFT JOIN message_global_data g ON g.ROWID = m.global_message_id")
                extra.append("g.model_category")
            else:
                extra.append("NULL")
            if "summary" in have and columns(db, "summaries"):
                joins.append("LEFT JOIN summaries su ON su.ROWID = m.summary")
                extra.append("su.summary")
            else:
                extra.append("NULL")
            sql = (
                "SELECT m.ROWID, m.date_received, s.subject, a.address, a.comment, mb.url, "
                + ", ".join(extra)
                + " FROM messages m LEFT JOIN subjects s ON s.ROWID = m.subject "
                "LEFT JOIN addresses a ON a.ROWID = m.sender LEFT JOIN mailboxes mb ON mb.ROWID = m.mailbox "
                + " ".join(joins)
                + " WHERE m.ROWID > ? AND m.date_received >= ? AND COALESCE(m.deleted, 0) = 0 "
                + "".join(f"AND {w} " for w in where)
                + "ORDER BY m.ROWID LIMIT ?"
            )
            rows = db.execute(sql, (last, int(since), limit + 1)).fetchall()
            more = len(rows) > limit
            rows = rows[:limit]
            recipients: dict[int, list[tuple[str, str]]] = {}
            if rows and columns(db, "recipients"):
                ids = [r[0] for r in rows]
                marks = ",".join("?" * len(ids))
                for msg, addr, comment in db.execute(
                    f"SELECT r.message, a.address, a.comment FROM recipients r JOIN addresses a ON a.ROWID = r.address WHERE r.message IN ({marks})",
                    ids,
                ):
                    recipients.setdefault(msg, []).append((str(addr or "").lower(), str(comment or "")))
        files = self._index(vdir) if rows else {}
        items: list[Item] = []
        for rowid, received, subject, addr, comment, url, category, summary in rows:
            last = rowid
            box = (url or "").lower()
            if any(s in box for s in SKIP_BOXES):
                continue
            if category in SKIP_CATEGORIES:
                continue
            sender = str(addr or "").lower()
            text = ""
            path = files.get(rowid)
            if path is not None:
                try:
                    data = path.read_bytes()
                except OSError:
                    data = b""
                if data and is_bulk_headers(data):
                    continue
                if data:
                    try:
                        _, text = parse_emlx(data)
                    except Exception:  # noqa: BLE001 — one broken file never stops the source
                        text = ""
            if not text:
                text = str(summary or "")
            if not text.strip():
                continue
            own = strip_quoted(text)
            text = cap(own if own.strip() else text, MAX_BYTES)
            from_me = "sent" in box
            people = [Person(name=str(comment or ""), emails=[sender])] if sender else []
            people += [Person(name=n, emails=[e]) for e, n in recipients.get(rowid, []) if e]
            to = ", ".join(n or e for e, n in recipients.get(rowid, [])[:6])
            who = f"From: {comment or sender} <{sender}>" + (f"\nTo: {to}" if to else "")
            items.append(
                Item(
                    source="mail",
                    key=str(rowid),
                    at=float(received or 0),
                    title=str(subject or "(no subject)")[:300],
                    text=text,
                    who=who,
                    people=people,
                    from_me=from_me,
                    mine=[own] if from_me and own else [],
                )
            )
        return Batch(items, str(last), more)
