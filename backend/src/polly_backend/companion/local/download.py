"""The mode's only network use: installing the runtime packages and downloading the two models,
during setup or Repair, never while the mode runs.

- **Runtime.** The app runs the backend from source with `uv run`, which keeps packages it did not
  install. If `mlx_lm`, `mlx_embeddings` or `sqlcipher3` cannot be imported, `uv sync --extra local
  --inexact` adds them to the backend's environment.
- **Space.** The missing bytes plus 2 GB must be free first.
- **Files.** One file at a time into `models/<id>/<path>.part`; the part's size is where a broken
  download resumes (HTTP Range). The hash runs over the whole part as it grows, then the file is
  renamed into place only if its SHA-256 matches the manifest.
- **Verified.** `models/<id>/.verified.json` records each checked file's size, mtime and hash, so a
  later check reads a file again only when it changed."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import importlib
import importlib.util
import json
import logging
import shutil
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

import httpx

from .manifest import Model, ModelFile

log = logging.getLogger("polly.companion.local")

RUNTIME_MODULES = ("mlx_lm", "mlx_embeddings", "sqlcipher3")
SPARE_BYTES = 2 * 1024**3
CHUNK = 1 << 20
VERIFIED = ".verified.json"
BACKEND_DIR = Path(__file__).resolve().parents[4]


class DownloadError(Exception):
    """A download that cannot go on; `code` is what the page shows a sentence for."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


# --- Runtime packages ---------------------------------------------------------------------------


def runtime_ready() -> bool:
    importlib.invalidate_caches()
    return all(importlib.util.find_spec(m) is not None for m in RUNTIME_MODULES)


def _uv() -> str | None:
    found = shutil.which("uv")
    if found:
        return found
    for p in (Path.home() / ".local/bin/uv", Path("/opt/homebrew/bin/uv"), Path("/usr/local/bin/uv")):
        if p.is_file():
            return str(p)
    return None


async def install_runtime() -> None:
    """Adds the `local` extra to the backend's environment. Raises `DownloadError`."""
    if runtime_ready():
        return
    uv = _uv()
    if uv is None or not (BACKEND_DIR / "pyproject.toml").is_file():
        raise DownloadError("runtime-install-unavailable")
    proc = await asyncio.create_subprocess_exec(
        uv, "sync", "--project", str(BACKEND_DIR), "--extra", "local", "--inexact",
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT,
    )
    out, _ = await proc.communicate()
    if proc.returncode != 0:
        log.warning("installing the local runtime failed (%s): %s", proc.returncode, out.decode(errors="replace")[-400:])
        raise DownloadError("runtime-install-failed")
    if not runtime_ready():
        raise DownloadError("runtime-install-failed", "installed but not importable")


# --- Checking files -----------------------------------------------------------------------------


def model_dir(root: Path, model: Model) -> Path:
    return root / model.id


def _target(folder: Path, f: ModelFile) -> Path:
    path = (folder / f.path).resolve()
    if not path.is_relative_to(folder.resolve()):
        raise DownloadError("bad-manifest", f.path)
    return path


def _read_marks(folder: Path) -> dict[str, list]:
    try:
        raw = json.loads((folder / VERIFIED).read_text(encoding="utf-8"))
        return raw if isinstance(raw, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_marks(folder: Path, marks: dict[str, list]) -> None:
    with contextlib.suppress(OSError):
        (folder / VERIFIED).write_text(json.dumps(marks), encoding="utf-8")


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while block := fh.read(CHUNK * 8):
            h.update(block)
    return h.hexdigest()


def verify(root: Path, model: Model, deep: bool = True) -> list[str]:
    """The model's files that are missing or wrong (empty: all good). `deep` hashes every file not
    already marked verified with its current size and mtime; otherwise only sizes are compared."""
    folder = model_dir(root, model)
    marks = _read_marks(folder)
    bad: list[str] = []
    changed = False
    for f in model.files:
        path = _target(folder, f)
        try:
            st = path.stat()
        except OSError:
            bad.append(f.path)
            continue
        if st.st_size != f.size:
            bad.append(f.path)
            continue
        if not deep:
            continue
        mark = marks.get(f.path)
        if mark == [st.st_size, st.st_mtime_ns, f.sha256]:
            continue
        if sha256_of(path) != f.sha256:
            bad.append(f.path)
            marks.pop(f.path, None)
            changed = True
            continue
        marks[f.path] = [st.st_size, st.st_mtime_ns, f.sha256]
        changed = True
    if changed:
        _write_marks(folder, marks)
    return bad


def missing_bytes(root: Path, models: list[Model]) -> int:
    total = 0
    for model in models:
        folder = model_dir(root, model)
        for f in model.files:
            path = _target(folder, f)
            if path.is_file() and path.stat().st_size == f.size:
                continue
            part = path.with_name(path.name + ".part")
            have = part.stat().st_size if part.is_file() else 0
            total += max(0, f.size - have)
    return total


# --- Downloading --------------------------------------------------------------------------------

Progress = Callable[[int, int], Awaitable[None] | None]


@dataclass
class Fetcher:
    """Streams a URL from a byte offset. Tests pass an `httpx.MockTransport`."""

    transport: httpx.AsyncBaseTransport | None = None
    timeout: float = 60.0

    @contextlib.asynccontextmanager
    async def client(self) -> AsyncIterator[httpx.AsyncClient]:
        async with httpx.AsyncClient(
            transport=self.transport,
            follow_redirects=True,
            timeout=httpx.Timeout(self.timeout, connect=20.0),
            headers={"User-Agent": "polly-local-models/1"},
        ) as client:
            yield client


async def download(
    root: Path,
    models: list[Model],
    on_progress: Progress | None = None,
    fetcher: Fetcher | None = None,
    cancel: asyncio.Event | None = None,
) -> None:
    """Downloads whatever the models are missing. Raises `DownloadError` (or `CancelledError`)."""
    fetcher = fetcher or Fetcher()
    need = missing_bytes(root, models)
    root.mkdir(parents=True, exist_ok=True)
    free = shutil.disk_usage(root).free
    if need and free < need + SPARE_BYTES:
        raise DownloadError("no-space", str(need + SPARE_BYTES - free))
    total = sum(m.bytes for m in models)
    done = total - need
    last = 0.0

    async def report(force: bool = False) -> None:
        nonlocal last
        now = time.monotonic()
        if on_progress is None or (not force and now - last < 0.25):
            return
        last = now
        result = on_progress(done, total)
        if asyncio.iscoroutine(result):
            await result

    await report(force=True)
    async with fetcher.client() as client:
        for model in models:
            folder = model_dir(root, model)
            folder.mkdir(parents=True, exist_ok=True)
            for f in model.files:
                path = _target(folder, f)
                if path.is_file() and path.stat().st_size == f.size:
                    continue
                path.parent.mkdir(parents=True, exist_ok=True)
                part = path.with_name(path.name + ".part")
                have = part.stat().st_size if part.is_file() else 0
                if have > f.size:
                    part.unlink()
                    have = 0
                hasher = hashlib.sha256()
                if have:
                    with part.open("rb") as fh:
                        while block := fh.read(CHUNK * 8):
                            hasher.update(block)
                if have < f.size:
                    headers = {"Range": f"bytes={have}-"} if have else {}
                    try:
                        async with client.stream("GET", model.url(f), headers=headers) as resp:
                            if resp.status_code == 200 and have:
                                # The server ignored the range: start the file again.
                                part.unlink(missing_ok=True)
                                done -= have
                                have = 0
                                hasher = hashlib.sha256()
                            elif resp.status_code not in (200, 206):
                                raise DownloadError("http", str(resp.status_code))
                            with part.open("ab") as out:
                                async for block in resp.aiter_bytes(CHUNK):
                                    if cancel is not None and cancel.is_set():
                                        raise asyncio.CancelledError
                                    out.write(block)
                                    hasher.update(block)
                                    have += len(block)
                                    done += len(block)
                                    if have > f.size:
                                        raise DownloadError("size-mismatch", f.path)
                                    await report()
                    except httpx.HTTPError as e:
                        raise DownloadError("network", type(e).__name__) from e
                if have != f.size:
                    raise DownloadError("size-mismatch", f.path)
                if hasher.hexdigest() != f.sha256:
                    part.unlink(missing_ok=True)
                    done -= f.size
                    raise DownloadError("hash-mismatch", f.path)
                part.replace(path)
                marks = _read_marks(folder)
                st = path.stat()
                marks[f.path] = [st.st_size, st.st_mtime_ns, f.sha256]
                _write_marks(folder, marks)
    await report(force=True)


def remove_models(root: Path) -> None:
    shutil.rmtree(root, ignore_errors=True)
