"""Folders the user adds: text, Markdown, PDF, Word, RTF and Pages files.

- Inside the home folder only. Hidden folders, version control, dependency and build folders are
  never walked; at most 300 files a folder and the newest 1,000 a root are read.
- Text: plain files as they are; Word, RTF and OpenDocument through macOS's `textutil` (a local
  tool); PDF through `pypdf`; Pages from the preview PDF inside the package when it has one.
- The cursor is the newest modification time read per root, so a build reads new and changed
  files; a changed file replaces its item."""

from __future__ import annotations

import json
import os
import subprocess
import zipfile
from io import BytesIO
from pathlib import Path

from . import Batch, Item, cap, home

MAX_BYTES = 24 * 1024
MAX_FILE = 20 * 1024 * 1024
PER_DIR = 300
PER_ROOT = 1000
TEXT = {".txt", ".md", ".markdown", ".text", ".csv", ".org", ".rst"}
TEXTUTIL = {".rtf", ".doc", ".docx", ".odt", ".rtfd", ".webarchive"}
SKIP_DIRS = {".git", ".hg", ".svn", "node_modules", ".venv", "venv", "__pycache__", "build", "dist", "target", ".next", "DerivedData", "Pods", ".cache", "Library"}


def allowed_root(path: str) -> Path | None:
    """A folder the user may add: an existing folder inside their home folder, not the home itself."""
    try:
        p = Path(path).expanduser().resolve()
    except (OSError, RuntimeError):
        return None
    h = home().resolve()
    if p == h or not p.is_relative_to(h) or not p.is_dir():
        return None
    if any(part.startswith(".") for part in p.relative_to(h).parts) or p.is_relative_to(h / "Library"):
        return None
    return p


def _pdf_text(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        return ""
    try:
        reader = PdfReader(BytesIO(data))
        out = []
        size = 0
        for page in reader.pages[:60]:
            t = page.extract_text() or ""
            out.append(t)
            size += len(t)
            if size > MAX_BYTES * 2:
                break
        return "\n".join(out)
    except Exception:  # noqa: BLE001 — a broken PDF is skipped
        return ""


def _textutil(path: Path) -> str:
    try:
        done = subprocess.run(["/usr/bin/textutil", "-convert", "txt", "-stdout", str(path)], capture_output=True, timeout=20, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.decode("utf-8", errors="replace") if done.returncode == 0 else ""


def file_text(path: Path) -> str:
    ext = path.suffix.lower()
    try:
        if path.stat().st_size > MAX_FILE:
            return ""
        if ext in TEXT:
            return path.read_bytes()[: MAX_BYTES * 2].decode("utf-8", errors="replace")
        if ext == ".pdf":
            return _pdf_text(path.read_bytes())
        if ext in TEXTUTIL:
            return _textutil(path)
        if ext == ".pages":
            target = path / "QuickLook" / "Preview.pdf" if path.is_dir() else None
            if target is not None and target.is_file():
                return _pdf_text(target.read_bytes())
            if path.is_file() and zipfile.is_zipfile(path):
                with zipfile.ZipFile(path) as z:
                    for name in ("preview.pdf", "QuickLook/Preview.pdf"):
                        if name in z.namelist():
                            return _pdf_text(z.read(name))
    except OSError:
        return ""
    return ""


def walk(root: Path) -> list[tuple[float, Path]]:
    found: list[tuple[float, Path]] = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS and not d.endswith((".app", ".photoslibrary"))]
        # A Pages package is a folder: take it as a file.
        for d in list(dirnames):
            if d.endswith(".pages"):
                dirnames.remove(d)
                filenames.append(d)
        n = 0
        for name in filenames:
            if name.startswith("."):
                continue
            ext = Path(name).suffix.lower()
            if ext not in TEXT and ext not in TEXTUTIL and ext not in (".pdf", ".pages"):
                continue
            p = Path(dirpath) / name
            try:
                found.append((p.stat().st_mtime, p))
            except OSError:
                continue
            n += 1
            if n >= PER_DIR:
                break
    found.sort(key=lambda t: t[0], reverse=True)
    return found[:PER_ROOT]


class FoldersReader:
    source = "folders"

    def __init__(self, roots: list[str]) -> None:
        self.roots = [r for r in (allowed_root(p) for p in roots) if r is not None]

    def read(self, since: float, cursor: str, limit: int) -> Batch:
        try:
            marks = json.loads(cursor) if cursor else {}
            if not isinstance(marks, dict):
                marks = {}
        except ValueError:
            marks = {}
        items: list[Item] = []
        more = False
        for root in self.roots:
            key = str(root)
            floor = max(float(marks.get(key, 0.0)), since)
            fresh = sorted((t, p) for t, p in walk(root) if t > floor)
            for mtime, path in fresh:
                if len(items) >= limit:
                    more = True
                    break
                marks[key] = max(float(marks.get(key, 0.0)), mtime)
                text = file_text(path).strip()
                if len(text) < 20:
                    continue
                items.append(Item(source="folders", key=str(path), at=mtime, title=path.name[:200], text=cap(text, MAX_BYTES), from_me=True))
            if more:
                break
        return Batch(items, json.dumps(marks), more)
