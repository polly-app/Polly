"""Spaces on disk, in Polly's data folder:

    spaces/<id>/space.json        what the office knows about it (title, version, history...)
    spaces/<id>/index.html        the page as the agent wrote it
    spaces/<id>/state.json        what the user typed, ticked or picked in it
    spaces/<id>/versions/v7.html  the last versions, newest kept
    spaces/screens.json           what each space screen was set to show

Every write goes to a temporary file first and replaces the old one, so a crash never leaves half
a page."""

import json
import os
import re
import shutil
import tempfile
from pathlib import Path
from typing import Any

from ..floors import NAMED_LEVELS
from .models import VERSIONS_KEPT, SpaceMeta

_SAFE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
_HQ_SCREEN = re.compile(r"^hq:L(\d+)-S\d+$")


def _named_floor_screen(key: str) -> bool:
    """A screen key such as `hq:L28-S1` on one of the HQ's named floors, which have no space
    screens."""
    m = _HQ_SCREEN.match(key)
    return m is not None and int(m.group(1)) in NAMED_LEVELS


def safe_id(space_id: str) -> bool:
    return bool(_SAFE.match(space_id))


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


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None


class SpaceStore:
    def __init__(self, root: Path) -> None:
        self.root = Path(root) / "spaces"

    def folder(self, space_id: str) -> Path:
        if not safe_id(space_id):
            raise ValueError("not a space id")
        return self.root / space_id

    def ids(self) -> list[str]:
        if not self.root.is_dir():
            return []
        return sorted(p.name for p in self.root.iterdir() if (p / "space.json").is_file())

    def meta(self, space_id: str) -> SpaceMeta | None:
        if not safe_id(space_id):
            return None
        raw = _read_json(self.folder(space_id) / "space.json")
        try:
            return SpaceMeta.model_validate(raw) if isinstance(raw, dict) else None
        except ValueError:
            return None

    def html(self, space_id: str) -> str:
        try:
            return (self.folder(space_id) / "index.html").read_text(encoding="utf-8")
        except FileNotFoundError:
            return ""

    def state(self, space_id: str) -> dict[str, Any]:
        raw = _read_json(self.folder(space_id) / "state.json")
        return raw if isinstance(raw, dict) else {}

    def save(self, meta: SpaceMeta, html: str) -> None:
        """The page, a copy of it as this version, then what the office knows about it."""
        folder = self.folder(meta.id)
        _write(folder / "index.html", html)
        versions = folder / "versions"
        _write(versions / f"v{meta.version}.html", html)
        kept = sorted(
            (p for p in versions.glob("v*.html") if p.stem[1:].isdigit()),
            key=lambda p: int(p.stem[1:]),
        )
        for old in kept[:-VERSIONS_KEPT]:
            old.unlink(missing_ok=True)
        self.save_meta(meta)

    def save_meta(self, meta: SpaceMeta) -> None:
        _write(self.folder(meta.id) / "space.json", json.dumps(meta.wire(), indent=2))

    def save_state(self, space_id: str, state: dict[str, Any]) -> None:
        _write(self.folder(space_id) / "state.json", json.dumps(state, ensure_ascii=False))

    def versions(self, space_id: str) -> list[int]:
        folder = self.folder(space_id) / "versions"
        if not folder.is_dir():
            return []
        return sorted(int(p.stem[1:]) for p in folder.glob("v*.html") if p.stem[1:].isdigit())

    def remove(self, space_id: str) -> None:
        shutil.rmtree(self.folder(space_id), ignore_errors=True)

    # --- What the space screens show -----------------------------------------------------------

    def screens(self) -> dict[str, str]:
        raw = _read_json(self.root / "screens.json")
        if not isinstance(raw, dict):
            return {}
        screens = {str(k): str(v) for k, v in raw.items() if isinstance(v, str)}
        # A choice saved for a space screen of an HQ level that is now a named floor (the
        # Meeting floor, 28, was an office floor with two space screens) is dropped, once.
        kept = {k: v for k, v in screens.items() if not _named_floor_screen(k)}
        if len(kept) != len(screens):
            self.save_screens(kept)
        return kept

    def save_screens(self, screens: dict[str, str]) -> None:
        _write(self.root / "screens.json", json.dumps(screens, indent=2, sort_keys=True))
