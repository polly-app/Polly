"""Pictures used by designs, in the department's folder:

    design-assets/<sha256>.<ext>     png, jpg, webp, gif or svg

Content-addressed: the same picture is stored once and its name says what is in it, so a name
can be shared by every design and version of the studio. The type comes from the file's first
bytes, never from its name. SVG files lose scripts, event handlers, `foreignObject` and links to
anything outside the file. At most 20 MB each. A name that is not exactly `<sha256>.<ext>` is
refused, so no path can leave the folder."""

import hashlib
import os
import re
import struct
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path

from ..errors import KitError
from ..store import inside
from .ops import ASSET

FOLDER = "design-assets"
LIMIT = 20 * 1024 * 1024
TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "gif": "image/gif", "svg": "image/svg+xml"}
TOO_BIG = "That picture is larger than 20 MB. Use a smaller one."
NOT_A_PICTURE = "That file is not a PNG, JPEG, WebP, GIF or SVG picture."
NO_SUCH = "There is no such picture in this studio."


def kind_of(data: bytes) -> str | None:
    """The picture type from the first bytes, or None."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    head = data[:4096].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    if head.startswith((b"<svg", b"<?xml", b"<!--", b"<!doctype svg")) and b"<svg" in head:
        return "svg"
    return None


def _svg_size(text: str) -> tuple[int, int]:
    root = re.search(r"<svg\b[^>]*>", text, re.IGNORECASE | re.DOTALL)
    tag = root.group(0) if root else ""

    def length(name: str) -> float | None:
        m = re.search(rf'\b{name}\s*=\s*["\']\s*([0-9.]+)\s*(px)?\s*["\']', tag)
        return float(m.group(1)) if m else None

    w, h = length("width"), length("height")
    if w and h:
        return round(w), round(h)
    box = re.search(r'\bviewBox\s*=\s*["\']([^"\']+)["\']', tag)
    if box:
        parts = [p for p in re.split(r"[\s,]+", box.group(1).strip()) if p]
        if len(parts) == 4:
            try:
                return round(float(parts[2])), round(float(parts[3]))
            except ValueError:
                pass
    return 0, 0


def size_of(data: bytes, kind: str) -> tuple[int, int]:
    """Width and height in pixels, (0, 0) when they cannot be read."""
    try:
        if kind == "png":
            return struct.unpack(">II", data[16:24])
        if kind == "gif":
            return struct.unpack("<HH", data[6:10])
        if kind == "webp":
            chunk = data[12:16]
            if chunk == b"VP8X":
                w = int.from_bytes(data[24:27], "little") + 1
                h = int.from_bytes(data[27:30], "little") + 1
                return w, h
            if chunk == b"VP8L":
                b = data[21:25]
                w = 1 + (((b[1] & 0x3F) << 8) | b[0])
                h = 1 + (((b[3] & 0x0F) << 10) | (b[2] << 2) | ((b[1] & 0xC0) >> 6))
                return w, h
            if chunk == b"VP8 ":
                w, h = struct.unpack("<HH", data[26:30])
                return w & 0x3FFF, h & 0x3FFF
            return 0, 0
        if kind == "jpg":
            i = 2
            while i + 9 < len(data):
                if data[i] != 0xFF:
                    i += 1
                    continue
                marker = data[i + 1]
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                    i += 2
                    continue
                (length,) = struct.unpack(">H", data[i + 2 : i + 4])
                if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                    h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                    return w, h
                i += 2 + length
            return 0, 0
        if kind == "svg":
            return _svg_size(data.decode("utf-8", errors="replace"))
    except (struct.error, IndexError):
        pass
    return 0, 0


_BLOCKED = r"(script|foreignObject|iframe|object|embed|audio|video)"
_DROP_BLOCKS = re.compile(rf"<{_BLOCKED}\b[^>]*?(?<!/)>.*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_DROP_OPEN = re.compile(rf"</?{_BLOCKED}\b[^>]*>", re.IGNORECASE)
_HANDLERS = re.compile(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", re.IGNORECASE)
_LINKS = re.compile(r"\s+(?:xlink:)?href\s*=\s*(\"[^\"]*\"|'[^']*')", re.IGNORECASE)
_OUTSIDE_URL = re.compile(r"url\(\s*(?!['\"]?\s*#)[^)]*\)", re.IGNORECASE)
_IMPORTS = re.compile(r"@import[^;]*;?", re.IGNORECASE)


def clean_svg(text: str) -> str:
    """SVG markup without scripts, event handlers, foreignObject, or links outside the file
    (in-file `#id` links and embedded `data:image/` pictures stay)."""
    text = _DROP_BLOCKS.sub("", text)
    text = _DROP_OPEN.sub("", text)
    text = _HANDLERS.sub("", text)

    def link(m: re.Match) -> str:
        value = m.group(1)[1:-1].strip()
        return m.group(0) if value.startswith("#") or value.lower().startswith("data:image/") else ""

    text = _LINKS.sub(link, text)
    text = _IMPORTS.sub("", text)
    return _OUTSIDE_URL.sub("none", text)


def folder(dept_folder: Path) -> Path:
    path = dept_folder / FOLDER
    path.mkdir(parents=True, exist_ok=True)
    return path


def path_of(dept_folder: Path, asset: str) -> Path | None:
    """The asset's file, or None when the name is not an asset name or the file is not there."""
    if not isinstance(asset, str) or not ASSET.match(asset):
        return None
    found = inside(dept_folder / FOLDER, asset)
    return found if found is not None and found.is_file() else None


def save(dept_folder: Path, data: bytes) -> dict:
    """Stores a picture: `{asset, width, height, type}`. Raises `KitError` with a plain reason."""
    if len(data) > LIMIT:
        raise KitError(TOO_BIG)
    kind = kind_of(data)
    if kind is None:
        raise KitError(NOT_A_PICTURE)
    if kind == "svg":
        data = clean_svg(data.decode("utf-8", errors="replace")).encode("utf-8")
    width, height = size_of(data, kind)
    name = f"{hashlib.sha256(data).hexdigest()}.{kind}"
    target = folder(dept_folder) / name
    if not target.is_file():
        fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".asset", suffix=".tmp")
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(data)
            os.replace(tmp, target)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
    return {"asset": name, "width": int(width), "height": int(height), "type": TYPES[kind]}


async def save_stream(dept_folder: Path, chunks: AsyncIterator[bytes]) -> dict:
    """`save` for an upload, stopping as soon as it passes the limit."""
    parts: list[bytes] = []
    size = 0
    async for chunk in chunks:
        size += len(chunk)
        if size > LIMIT:
            raise KitError(TOO_BIG)
        parts.append(chunk)
    return save(dept_folder, b"".join(parts))


def from_file(dept_folder: Path, path: Path) -> dict:
    """Copies a picture from the department's folder (already checked to be inside it)."""
    if not path.is_file():
        raise KitError("There is no file there.")
    if path.stat().st_size > LIMIT:
        raise KitError(TOO_BIG)
    return save(dept_folder, path.read_bytes())
