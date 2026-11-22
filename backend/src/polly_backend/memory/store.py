"""Memory on disk: plain markdown the user can open, one file per section, one bullet per entry.

    memory/<agent-id>/facts-and-decisions.md   an agent's own memory
    memory/<agent-id>/journal/2026-11-22.md    its short log of each day's work
    memory/office/about-you.md                 the office memory every agent reads

An entry is one line; what tools and the UI need to address it sits in an HTML comment that
markdown viewers hide:

    - Prefers morning workouts before 8am. <!-- id=m-3f2a1b t=1763800000 src=user by=user -->

A line a person typed without the comment is read as an entry too and gets an id when the file
is next written."""

import os
import re
import shutil
import tempfile
import time
from datetime import datetime
from pathlib import Path

from .models import OFFICE, Entry, JournalDay, Source, new_entry_id, sections_of

_META = re.compile(r"\s*<!--(.*?)-->\s*$")
_SAFE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
JOURNAL_DAYS = 14


def _one_line(text: str) -> str:
    return " ".join(text.split())


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def parse(text: str, section: str) -> list[Entry]:
    out: list[Entry] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line.startswith(("- ", "* ")):
            continue
        body = line[2:]
        meta: dict[str, str] = {}
        m = _META.search(body)
        if m:
            body = body[: m.start()]
            for part in m.group(1).split():
                key, _, value = part.partition("=")
                meta[key] = value if _ else "1"
        body = body.strip()
        if not body:
            continue
        src = meta.get("src", "user")
        try:
            t = float(meta.get("t", "0")) or time.time()
        except ValueError:
            t = time.time()
        out.append(
            Entry(
                id=meta.get("id") or new_entry_id(),
                section=section,
                text=body,
                source=src if src in ("user", "agent", "content") else "user",  # type: ignore[arg-type]
                pinned="pin" in meta,
                by=meta.get("by", "user"),
                created_at=t,
            )
        )
    return out


def render(title: str, entries: list[Entry]) -> str:
    lines = [f"# {title}", ""]
    for e in entries:
        meta = f"id={e.id} t={int(e.created_at)} src={e.source} by={e.by}" + (
            " pin" if e.pinned else ""
        )
        lines.append(f"- {_one_line(e.text)} <!-- {meta} -->")
    return "\n".join(lines) + "\n"


class MemoryStore:
    def __init__(self, root: Path) -> None:
        self.root = Path(root) / "memory"

    def folder(self, scope: str) -> Path:
        if scope != OFFICE and not _SAFE.match(scope):
            raise ValueError("not a memory scope")
        return self.root / scope

    def read(self, scope: str, section: str) -> list[Entry]:
        spec = sections_of(scope).get(section)
        if spec is None:
            raise KeyError(section)
        path = self.folder(scope) / spec.file
        try:
            text = path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return []
        return parse(text, section)

    def write(self, scope: str, section: str, entries: list[Entry]) -> None:
        spec = sections_of(scope)[section]
        _write(self.folder(scope) / spec.file, render(spec.title, entries))

    def all(self, scope: str) -> dict[str, list[Entry]]:
        return {key: self.read(scope, key) for key in sections_of(scope)}

    # --- Journal --------------------------------------------------------------------------------

    def journal_add(self, scope: str, text: str, by: str, source: Source = "agent") -> None:
        now = datetime.now()
        path = self.folder(scope) / "journal" / f"{now:%Y-%m-%d}.md"
        head = "" if path.exists() else f"# {now:%A %d %B %Y}\n\n"
        path.parent.mkdir(parents=True, exist_ok=True)
        who = "" if by in ("", "user") else f" ({by})"
        with path.open("a", encoding="utf-8") as f:
            f.write(f"{head}- {now:%H:%M} {_one_line(text)}{who}\n")

    def journal(self, scope: str, days: int = JOURNAL_DAYS) -> list[JournalDay]:
        folder = self.folder(scope) / "journal"
        if not folder.is_dir():
            return []
        files = sorted(folder.glob("*.md"), reverse=True)[:days]
        out = []
        for path in files:
            lines = [
                line[2:].strip()
                for line in path.read_text(encoding="utf-8").splitlines()
                if line.startswith("- ")
            ]
            out.append(JournalDay(day=path.stem, lines=lines))
        return out

    def forget(self, scope: str) -> None:
        shutil.rmtree(self.folder(scope), ignore_errors=True)
