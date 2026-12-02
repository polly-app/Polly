"""The sources the backend reads. Each reader turns new rows into `Item`s from a cursor, a batch at a
time; a failure is a `SourceError` with a reason, never an empty batch.

Text is budgeted in UTF-8 bytes, a hard bound on tokens: 24 KB per mail, 1,000 characters per chat
message, 12 KB per chat window, 24 KB per note or file."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from ..snapshot import SourceError

__all__ = ["APPLE_EPOCH", "Batch", "Item", "Person", "Reader", "SourceError", "apple_time", "cap", "home"]

# Core Data and Messages count from 2001-01-01.
APPLE_EPOCH = 978307200.0


def apple_time(value: Any) -> float:
    """Seconds since 1970 from a Core Data date (seconds) or a Messages date (nanoseconds)."""
    try:
        v = float(value or 0)
    except (TypeError, ValueError):
        return 0.0
    if v > 1e14:
        v /= 1e9
    return v + APPLE_EPOCH if v else 0.0


def cap(text: str, limit: int) -> str:
    """At most `limit` UTF-8 bytes, cut on a character boundary."""
    raw = text.encode("utf-8")
    if len(raw) <= limit:
        return text
    return raw[:limit].decode("utf-8", errors="ignore").rstrip() + " …"


def home() -> Path:
    return Path.home()


@dataclass
class Person:
    name: str = ""
    emails: list[str] = field(default_factory=list)
    phones: list[str] = field(default_factory=list)
    org: str = ""


@dataclass
class Item:
    source: str
    key: str
    at: float
    title: str
    text: str
    who: str = ""
    people: list[Person] = field(default_factory=list)
    from_me: bool = False
    # Lines the user wrote themself (their sent mail, their chat messages), for the writing style.
    mine: list[str] = field(default_factory=list)
    group: bool = False
    # A later batch adds to the item with the same key instead of replacing it (chat windows).
    append: bool = False


@dataclass
class Batch:
    items: list[Item]
    cursor: str
    more: bool = False


class Reader(Protocol):
    source: str

    def read(self, since: float, cursor: str, limit: int) -> Batch: ...
