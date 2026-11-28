"""Skills on disk, in Polly's data folder:

    skills/<name>/SKILL.md                 a skill, in the Agent Skills format, with its files
    skills/.polly/state.json               who made each skill, who has it, how often it was read
    skills/.polly/drafts.json              skills agents wrote, waiting for the user or saved
    skills/.polly/history/<name>/<t>.md    earlier versions of a SKILL.md, for Undo
    skills/.polly/removed/<name>-<t>/      removed skills (nothing is deleted)

Every folder in `skills/` not starting with a dot is a skill, so a folder dropped in by hand is
one too. Its folder name is its name in Polly; the frontmatter's `name` is kept the same."""

import json
import os
import shutil
import tempfile
import time
from pathlib import Path
from typing import Any

import yaml

from .models import Draft, SkillState, slug_of, valid_name

SKILL_FILE = "SKILL.md"
HISTORY_KEEP = 20
FILE_LIST_LIMIT = 200
# What an import may bring in.
IMPORT_FILES = 300
IMPORT_BYTES = 20 * 1024 * 1024
_SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", ".DS_Store"}
# A file an agent may read through `read_skill`.
READ_LIMIT = 100_000


def write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def split(text: str) -> tuple[dict[str, Any], str]:
    """A SKILL.md's frontmatter (as a dict, {} when there is none or it does not read) and body."""
    text = text.lstrip("﻿").replace("\r\n", "\n")
    lines = text.split("\n")
    if not lines or lines[0].strip() != "---":
        return {}, text
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            head = "\n".join(lines[1:i])
            body = "\n".join(lines[i + 1 :]).lstrip("\n")
            return _load(head), body
    return {}, text


def _load(head: str) -> dict[str, Any]:
    try:
        meta = yaml.safe_load(head)
    except yaml.YAMLError:
        meta = None
    if isinstance(meta, dict):
        return {str(k): v for k, v in meta.items()}
    # Not YAML (an unquoted colon in a description): read `key: value` lines as they are.
    out: dict[str, Any] = {}
    for line in head.split("\n"):
        key, sep, value = line.partition(":")
        if sep and key.strip() and not line.startswith((" ", "\t")):
            out[key.strip()] = value.strip().strip("\"'")
    return out


def render(meta: dict[str, Any], body: str) -> str:
    """A SKILL.md: `name` and `description` first, then any other frontmatter it had."""
    ordered = {"name": meta.get("name", ""), "description": meta.get("description", "")}
    ordered.update({k: v for k, v in meta.items() if k not in ordered})
    head = yaml.safe_dump(
        ordered, sort_keys=False, allow_unicode=True, default_flow_style=False, width=1_000_000
    )
    body = body.strip("\n")
    return f"---\n{head}---\n\n{body}\n" if body else f"---\n{head}---\n"


def text_of(value: Any) -> str:
    return " ".join(str(value).split()) if value is not None else ""


class SkillStore:
    def __init__(self, root: Path) -> None:
        self.root = Path(root) / "skills"
        self.meta = self.root / ".polly"

    # --- Skills ----------------------------------------------------------------------------------

    def folder(self, name: str) -> Path:
        if not valid_name(name):
            raise ValueError("not a skill name")
        return self.root / name

    def names(self) -> list[str]:
        if not self.root.is_dir():
            return []
        return sorted(
            p.name
            for p in self.root.iterdir()
            if p.is_dir() and not p.name.startswith(".") and valid_name(p.name)
            and (p / SKILL_FILE).is_file()
        )

    def exists(self, name: str) -> bool:
        return valid_name(name) and (self.root / name / SKILL_FILE).is_file()

    def read(self, name: str) -> tuple[dict[str, Any], str]:
        return split((self.folder(name) / SKILL_FILE).read_text(encoding="utf-8", errors="replace"))

    def write(self, name: str, meta: dict[str, Any], body: str, keep: bool = True) -> str:
        """Writes a SKILL.md; with `keep`, the version it replaces goes to the history first.
        Returns that history file's name, or ""."""
        path = self.folder(name) / SKILL_FILE
        kept = ""
        if keep and path.is_file():
            kept = self._keep(name, path.read_text(encoding="utf-8", errors="replace"))
        write_text(path, render({**meta, "name": name}, body))
        return kept

    def files(self, name: str) -> list[str]:
        """The files beside SKILL.md, relative to the skill's folder."""
        base = self.folder(name)
        out: list[str] = []
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and d not in _SKIP_DIRS)
            for f in sorted(filenames):
                if f.startswith("."):
                    continue
                rel = (Path(dirpath) / f).relative_to(base).as_posix()
                if rel != SKILL_FILE:
                    out.append(rel)
                if len(out) >= FILE_LIST_LIMIT:
                    return out
        return out

    def read_file(self, name: str, rel: str) -> str:
        """A file of a skill, as text. Refuses anything outside the skill's folder."""
        base = self.folder(name).resolve()
        target = (base / rel).resolve()
        if not target.is_relative_to(base) or target == base:
            raise ValueError(f"{rel!r} is not a file of this skill.")
        if not target.is_file():
            raise ValueError(f"The skill has no file {rel!r}. Its files: {', '.join(self.files(name)) or 'none'}.")
        data = target.read_bytes()
        if b"\0" in data[:4096]:
            raise ValueError(f"{rel!r} is not a text file. Its path: {target}")
        text = data.decode("utf-8", errors="replace")
        if len(text) > READ_LIMIT:
            text = text[:READ_LIMIT] + f"\n\n(cut at {READ_LIMIT} characters; the whole file is at {target})"
        return text

    def rename(self, old: str, new: str) -> None:
        self.folder(old).rename(self.folder(new))
        history = self.meta / "history"
        if (history / old).is_dir():
            (history / old).rename(history / new)

    def remove(self, name: str) -> Path:
        target = self.meta / "removed" / f"{name}-{int(time.time() * 1000)}"
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(self.folder(name)), str(target))
        return target

    # --- History ---------------------------------------------------------------------------------

    def _keep(self, name: str, text: str) -> str:
        folder = self.meta / "history" / name
        folder.mkdir(parents=True, exist_ok=True)
        kept = f"{time.time_ns()}.md"
        write_text(folder / kept, text)
        old = sorted(folder.glob("*.md"))
        for p in old[:-HISTORY_KEEP]:
            p.unlink(missing_ok=True)
        return kept

    def versions(self, name: str) -> list[str]:
        folder = self.meta / "history" / name
        return sorted(p.name for p in folder.glob("*.md")) if folder.is_dir() else []

    def restore(self, name: str, kept: str) -> None:
        """Puts a kept version back as the SKILL.md and drops it (and anything newer) from the
        history."""
        folder = self.meta / "history" / name
        path = folder / kept
        if not path.is_file():
            raise ValueError("That version is no longer kept.")
        meta, body = split(path.read_text(encoding="utf-8", errors="replace"))
        write_text(self.folder(name) / SKILL_FILE, render({**meta, "name": name}, body))
        for p in folder.glob("*.md"):
            if p.name >= kept:
                p.unlink(missing_ok=True)

    # --- Polly's records -------------------------------------------------------------------------

    def load_state(self) -> dict[str, SkillState]:
        raw = _read_json(self.meta / "state.json")
        out: dict[str, SkillState] = {}
        if isinstance(raw, dict):
            for name, value in raw.items():
                try:
                    out[name] = SkillState.model_validate(value)
                except ValueError:
                    continue
        return out

    def save_state(self, state: dict[str, SkillState]) -> None:
        write_text(
            self.meta / "state.json",
            json.dumps({k: v.wire() for k, v in sorted(state.items())}, indent=2),
        )

    def load_drafts(self) -> list[Draft]:
        raw = _read_json(self.meta / "drafts.json")
        out: list[Draft] = []
        for value in raw if isinstance(raw, list) else []:
            try:
                out.append(Draft.model_validate(value))
            except ValueError:
                continue
        return out

    def save_drafts(self, drafts: list[Draft]) -> None:
        write_text(self.meta / "drafts.json", json.dumps([d.wire() for d in drafts], indent=2))

    # --- Import ----------------------------------------------------------------------------------

    def import_folder(self, source: Path, name: str) -> None:
        """Copies a skill folder in as `name`, after checking it is a modest folder of files."""
        count, size = 0, 0
        for dirpath, dirnames, filenames in os.walk(source):
            dirnames[:] = [d for d in dirnames if d not in _SKIP_DIRS and not Path(dirpath, d).is_symlink()]
            for f in filenames:
                p = Path(dirpath) / f
                if p.is_symlink() or not p.is_file():
                    continue
                count += 1
                size += p.stat().st_size
                if count > IMPORT_FILES or size > IMPORT_BYTES:
                    raise ValueError(
                        f"That folder is too big for a skill (over {IMPORT_FILES} files or "
                        f"{IMPORT_BYTES // (1024 * 1024)} MB)."
                    )
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(dir=self.root, prefix=".import-"))
        try:
            shutil.copytree(
                source,
                tmp / name,
                symlinks=False,
                ignore=lambda d, names: [
                    n for n in names if n in _SKIP_DIRS or Path(d, n).is_symlink()
                ],
            )
            os.replace(tmp / name, self.folder(name))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None


def name_for(meta: dict[str, Any], folder: Path) -> str:
    """The name an outside skill comes in under: its own name when valid, else from its folder."""
    own = text_of(meta.get("name"))
    if valid_name(own):
        return own
    return slug_of(own) or slug_of(folder.name)
