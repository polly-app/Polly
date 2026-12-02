"""Contacts, from the AddressBook databases (the local one and one per account under `Sources/`).
They only name people: emails and phones from Mail and Messages are matched to these names, and
each contact seeds a person in the graph. Read in full each build; there is nothing to cursor."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from ..snapshot import SourceError, opened, require
from . import Person, home

_DIGITS = re.compile(r"\D")


def phone_key(phone: str) -> str:
    """The last ten digits: the same number written with or without a country code."""
    d = _DIGITS.sub("", phone or "")
    return d[-10:] if len(d) >= 7 else ""


@dataclass
class Book:
    people: list[Person] = field(default_factory=list)
    by_email: dict[str, str] = field(default_factory=dict)
    by_phone: dict[str, str] = field(default_factory=dict)

    def name_for(self, handle: str) -> str:
        if "@" in handle:
            return self.by_email.get(handle.strip().lower(), "")
        return self.by_phone.get(phone_key(handle), "")


def databases(root: Path | None = None) -> list[Path]:
    base = root or home() / "Library/Application Support/AddressBook"
    found = [base / "AddressBook-v22.abcddb", *sorted(base.glob("Sources/*/AddressBook-v22.abcddb"))]
    return [p for p in found if p.exists()]


def read(root: Path | None = None, tmp_root: Path | None = None) -> Book:
    paths = databases(root)
    if not paths:
        base = root or home() / "Library/Application Support/AddressBook"
        try:
            list(base.iterdir())
        except PermissionError as e:
            raise SourceError("no-full-disk-access") from e
        except OSError as e:
            raise SourceError("not-found") from e
        raise SourceError("not-found")
    book = Book()
    seen: set[tuple[str, str]] = set()
    errors: list[SourceError] = []
    for path in paths:
        try:
            with opened(path, tmp_root) as db:
                require(db, "ZABCDRECORD", ("Z_PK", "ZFIRSTNAME", "ZLASTNAME", "ZORGANIZATION"))
                require(db, "ZABCDEMAILADDRESS", ("ZOWNER", "ZADDRESS"))
                require(db, "ZABCDPHONENUMBER", ("ZOWNER", "ZFULLNUMBER"))
                emails: dict[int, list[str]] = {}
                for owner, addr in db.execute("SELECT ZOWNER, ZADDRESS FROM ZABCDEMAILADDRESS WHERE ZADDRESS IS NOT NULL"):
                    emails.setdefault(owner, []).append(str(addr).strip().lower())
                phones: dict[int, list[str]] = {}
                for owner, num in db.execute("SELECT ZOWNER, ZFULLNUMBER FROM ZABCDPHONENUMBER WHERE ZFULLNUMBER IS NOT NULL"):
                    phones.setdefault(owner, []).append(str(num).strip())
                for pk, first, last, org in db.execute("SELECT Z_PK, ZFIRSTNAME, ZLASTNAME, ZORGANIZATION FROM ZABCDRECORD"):
                    name = " ".join(p for p in (first or "", last or "") if p).strip()
                    org = (org or "").strip()
                    if not name and not org:
                        continue
                    em, ph = emails.get(pk, []), phones.get(pk, [])
                    if not em and not ph:
                        continue
                    key = (name.lower(), (em[:1] or ph[:1] or [""])[0])
                    if key in seen:
                        continue
                    seen.add(key)
                    person = Person(name=name or org, emails=em, phones=ph, org=org if name else "")
                    book.people.append(person)
                    for e in em:
                        book.by_email.setdefault(e, person.name)
                    for p in ph:
                        if k := phone_key(p):
                            book.by_phone.setdefault(k, person.name)
        except SourceError as e:
            errors.append(e)
    if errors and not book.people:
        raise errors[0]
    return book
