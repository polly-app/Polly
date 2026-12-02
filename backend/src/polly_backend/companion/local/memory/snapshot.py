"""Databases other apps write (Mail's index, `chat.db`, Notes, AddressBook) are never read in place:
a snapshot is taken into memory with SQLite's backup API, and the columns a reader needs are checked
before anything is read. A missing column fails the source closed with a reason.

The database is opened read-only. If that fails while the app writes its log (some WAL states need
the shared-memory file), the database and its `-wal` and `-shm` are copied into a private folder,
read from there, and deleted at once."""

from __future__ import annotations

import contextlib
import os
import shutil
import sqlite3
import tempfile
from collections.abc import Iterator
from pathlib import Path


class SourceError(Exception):
    """A source that cannot be read. `code`: no-full-disk-access, not-found, schema, read-failed."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _backup(src: sqlite3.Connection) -> sqlite3.Connection:
    dst = sqlite3.connect(":memory:")
    src.backup(dst)
    return dst


def _classify(e: BaseException) -> SourceError:
    if isinstance(e, PermissionError):
        return SourceError("no-full-disk-access")
    text = str(e).lower()
    if "authorization denied" in text or "operation not permitted" in text or "permission" in text:
        return SourceError("no-full-disk-access")
    if "unable to open" in text:
        return SourceError("read-failed")
    return SourceError("read-failed")


def snapshot(path: Path, tmp_root: Path | None = None) -> sqlite3.Connection:
    """An in-memory copy of the database at `path`. Raises `SourceError`."""
    try:
        if not path.exists():
            raise SourceError("not-found")
        with path.open("rb"):
            pass
    except PermissionError as e:
        raise SourceError("no-full-disk-access") from e
    except SourceError:
        raise
    except OSError as e:
        raise _classify(e) from e
    try:
        src = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
        try:
            return _backup(src)
        finally:
            src.close()
    except sqlite3.Error:
        pass
    # Copy the database and its log into a private folder and read the copy.
    tmp = Path(tempfile.mkdtemp(prefix="snap", dir=tmp_root)) if tmp_root else Path(tempfile.mkdtemp(prefix="polly-snap"))
    try:
        os.chmod(tmp, 0o700)
        for suffix in ("", "-wal", "-shm"):
            part = Path(str(path) + suffix)
            if part.exists():
                shutil.copy2(part, tmp / (path.name + suffix))
        src = sqlite3.connect(str(tmp / path.name), timeout=5)
        try:
            return _backup(src)
        finally:
            src.close()
    except (OSError, sqlite3.Error) as e:
        raise _classify(e) from e
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def columns(conn: sqlite3.Connection, table: str) -> set[str]:
    try:
        return {r[1] for r in conn.execute(f"PRAGMA table_info('{table}')")}
    except sqlite3.Error:
        return set()


def require(conn: sqlite3.Connection, table: str, needed: tuple[str, ...]) -> set[str]:
    """The table's columns; `SourceError("schema")` if any needed one is missing."""
    have = columns(conn, table)
    if not have or any(c not in have for c in needed):
        raise SourceError("schema")
    return have


def first(have: set[str], *names: str, alias: str = "") -> str:
    """`COALESCE` over the columns that exist (column names move between macOS versions)."""
    found = [f"{alias}.{n}" if alias else n for n in names if n in have]
    if not found:
        return "NULL"
    return found[0] if len(found) == 1 else f"COALESCE({', '.join(found)})"


@contextlib.contextmanager
def opened(path: Path, tmp_root: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = snapshot(path, tmp_root)
    try:
        yield conn
    finally:
        conn.close()
