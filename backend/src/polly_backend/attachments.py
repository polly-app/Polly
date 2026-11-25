"""Files the user attaches in a chat: an agent's chat or a team's.

An attached file is uploaded first and kept in the chat's own folder under Polly's data, named
by a short content hash and its own name (`3f2a…__report.pdf`), so the chat can show it again.
When the message reaches an agent, the file is copied into that agent's work folder, under
`.polly/attachments/`, where its own tools can open it; the prompt says where each one is.
Pictures also go to the agent as images when its harness takes images."""

import base64
import hashlib
import mimetypes
import re
import shutil
from pathlib import Path

from pydantic import BaseModel

# One file at most this big, and at most this many on one message.
FILE_LIMIT = 50 * 1024 * 1024
MAX_FILES = 10
# Pictures the agent is shown as images (the rest it opens from its folder).
IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}
IMAGE_SHOWN = 8 * 1024 * 1024
NAME_LIMIT = 120

_ID = re.compile(r"[0-9a-f]{16}__[^/\\]{1,120}")


class FileRef(BaseModel):
    """An attached file, as a chat shows it. `id` names it in the chat's folder."""

    id: str
    name: str
    mime: str
    size: int


class BadFile(ValueError):
    """A file that cannot be attached, in words for the user."""


def clean_name(name: str) -> str:
    """A file name safe to keep: no folders, no control characters, not hidden."""
    name = Path(name.replace("\\", "/")).name
    name = re.sub(r"[\x00-\x1f/:]", "", name).strip().lstrip(".") or "file"
    if len(name) > NAME_LIMIT:
        stem, dot, ext = name.rpartition(".")
        name = (stem[: NAME_LIMIT - len(ext) - 1] + "." + ext) if dot and len(ext) < 12 else name[:NAME_LIMIT]
    return name


def mime_of(name: str, given: str = "") -> str:
    given = (given or "").split(";")[0].strip().lower()
    if given and given != "application/octet-stream":
        return given
    return mimetypes.guess_type(name)[0] or "application/octet-stream"


def ref_of(path: Path) -> FileRef:
    name = path.name.split("__", 1)[1] if "__" in path.name else path.name
    return FileRef(id=path.name, name=name, mime=mime_of(name), size=path.stat().st_size)


def size_words(size: int) -> str:
    if size < 1024:
        return f"{size} bytes"
    if size < 1024 * 1024:
        return f"{size / 1024:.0f} KB"
    return f"{size / 1024 / 1024:.1f} MB"


class Inbox:
    """The uploaded files of one kind of chat, a folder per chat (an agent's or a team's)."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def folder(self, owner: str) -> Path:
        return self.root / owner

    def save(self, owner: str, name: str, data: bytes, mime: str = "") -> FileRef:
        if not data:
            raise BadFile("That file is empty.")
        if len(data) > FILE_LIMIT:
            raise BadFile(f"A file can be at most {FILE_LIMIT // 1024 // 1024} MB.")
        name = clean_name(name)
        folder = self.folder(owner)
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f"{hashlib.sha256(data).hexdigest()[:16]}__{name}"
        if not path.exists():
            tmp = path.with_name(path.name + ".part")
            tmp.write_bytes(data)
            tmp.replace(path)
        return FileRef(id=path.name, name=name, mime=mime_of(name, mime), size=len(data))

    def path(self, owner: str, file_id: str) -> Path | None:
        """The saved file, or None for an id that is not one of this chat's files."""
        if not _ID.fullmatch(file_id) or file_id.endswith(".part"):
            return None
        path = self.folder(owner) / file_id
        return path if path.is_file() else None

    def resolve(self, owner: str, ids: list[str]) -> list[Path]:
        """The files a message names, in order. Raises BadFile for one that is not there."""
        if len(ids) > MAX_FILES:
            raise BadFile(f"Attach at most {MAX_FILES} files to one message.")
        out: list[Path] = []
        for file_id in dict.fromkeys(ids):
            path = self.path(owner, file_id)
            if path is None:
                raise BadFile("An attached file is gone. Attach it again.")
            out.append(path)
        return out

    def clear(self, owner: str) -> None:
        shutil.rmtree(self.folder(owner), ignore_errors=True)


def deliver(files: list[Path], work: Path) -> list[Path]:
    """Copies the files into `work/.polly/attachments/` under their own names and returns where
    each one is. A file already there with the same content is reused; another one with the same
    name gets a number."""
    if not files:
        return []
    polly = work / ".polly"
    folder = polly / "attachments"
    folder.mkdir(parents=True, exist_ok=True)
    ignore = polly / ".gitignore"
    if not ignore.exists():
        # Keeps the folder out of the user's repository when the agent works in one.
        ignore.write_text("*\n")
    out: list[Path] = []
    for src in files:
        name = ref_of(src).name
        stem, dot, ext = name.rpartition(".")
        if not dot:
            stem, ext = name, ""
        n = 1
        while True:
            target = folder / (name if n == 1 else f"{stem} ({n}){'.' + ext if ext else ''}")
            if not target.exists():
                shutil.copyfile(src, target)
                break
            if target.stat().st_size == src.stat().st_size and target.read_bytes() == src.read_bytes():
                break
            n += 1
        out.append(target)
    return out


def note(delivered: list[Path], shown: int = 0) -> str:
    """The lines added to the prompt for the attached files: where each is, its kind and size."""
    if not delivered:
        return ""
    lines = [f"- {p} ({mime_of(p.name)}, {size_words(p.stat().st_size)})" for p in delivered]
    head = "The user attached these files. Open them from these paths:" if len(delivered) > 1 else "The user attached this file. Open it from this path:"
    tail = "\nThe pictures among them are also shown to you as images." if shown else ""
    return "\n\n" + head + "\n" + "\n".join(lines) + tail


def images(files: list[Path]) -> list[tuple[str, str]]:
    """The pictures among the files, as (mime type, base64 data), for a harness that takes images."""
    out: list[tuple[str, str]] = []
    for path in files:
        mime = mime_of(path.name)
        if mime in IMAGE_TYPES and path.stat().st_size <= IMAGE_SHOWN:
            out.append((mime, base64.b64encode(path.read_bytes()).decode()))
    return out
