"""Headless Chrome for designs: PNG pictures at 1x, 2x or 3x, PDF, measuring boxes, and laying
out an agent's HTML for `design_from_html`. It is the Mac's own Chrome, found the way the media
engine finds it (`HYPERFRAMES_BROWSER_PATH`, then the usual app folders); nothing is downloaded.

Every run gets a fresh profile in a temp folder, no network (all hosts resolve to nothing and a
dead proxy catches the rest), and a page that may load only the files written next to it (its CSP
lets in nothing else). Runs are short command-line runs (`--screenshot`, `--print-to-pdf`,
`--dump-dom`), at most two at a time, each in its own process group so a timeout stops it whole.

`POLLY_ENGINE_FAKE=1` picks the stand-in: plain PNG and PDF files of the right size, and boxes
from `layout.py`, so tests and practice runs need no Chrome."""

import asyncio
import contextlib
import html
import json
import os
import re
import shutil
import signal
import struct
import tempfile
import zlib
from pathlib import Path

from ..errors import KitError

MISSING = (
    "Google Chrome is not on this Mac, so designs cannot be pictured, measured or exported as "
    "PNG or PDF (JSON and HTML exports still work). Install Google Chrome, then try again."
)
FAILED = "Chrome could not draw this design. Try again; if it keeps failing, restart Polly."
TIMEOUT = 60
# At most two runs at a time (one gate per event loop).
_gates: dict[int, asyncio.Semaphore] = {}
_OUT = re.compile(r'<pre id="polly-out">(.*?)</pre>', re.DOTALL)


def use_fake() -> bool:
    return os.environ.get("POLLY_ENGINE_FAKE") == "1"


def find() -> str | None:
    """The Mac's Chrome, or None."""
    from ..engine.hyperframes import chrome

    return chrome()


def ready() -> str:
    """"" when pictures can be made, else plain words why not."""
    return "" if use_fake() or find() else MISSING


def _gate() -> asyncio.Semaphore:
    loop = id(asyncio.get_running_loop())
    if loop not in _gates:
        _gates.clear()
        _gates[loop] = asyncio.Semaphore(2)
    return _gates[loop]


def _flags(profile: Path) -> list[str]:
    return [
        "--headless",
        "--disable-gpu",
        "--hide-scrollbars",
        "--mute-audio",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-sync",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-default-apps",
        "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication",
        "--metrics-recording-only",
        "--proxy-server=http://127.0.0.1:9",
        "--proxy-bypass-list=<-loopback>",
        "--host-resolver-rules=MAP * ~NOTFOUND",
        f"--user-data-dir={profile}",
    ]


def _env() -> dict[str, str]:
    keep = ("PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "USER")
    return {k: v for k, v in os.environ.items() if k in keep}


async def _run(folder: Path, args: list[str]) -> str:
    """Runs Chrome on `folder/page.html` with `args`; its standard output."""
    binary = find()
    if binary is None:
        raise KitError(MISSING)
    profile = folder / ".profile"
    page = (folder / "page.html").resolve().as_uri()
    async with _gate():
        proc = await asyncio.create_subprocess_exec(
            binary,
            *_flags(profile),
            *args,
            page,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            stdin=asyncio.subprocess.DEVNULL,
            cwd=folder,
            env=_env(),
            start_new_session=True,
        )
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), TIMEOUT)
        except (TimeoutError, asyncio.CancelledError):
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(proc.pid, signal.SIGKILL)
            with contextlib.suppress(Exception):
                await proc.wait()
            raise KitError(FAILED) from None
        finally:
            shutil.rmtree(profile, ignore_errors=True)
    return out.decode("utf-8", errors="replace")


def _workspace(page: str, assets: dict[str, Path]) -> Path:
    folder = Path(tempfile.mkdtemp(prefix="polly-design-"))
    (folder / "page.html").write_text(page, encoding="utf-8")
    if assets:
        (folder / "assets").mkdir()
        for name, path in assets.items():
            with contextlib.suppress(OSError):
                shutil.copyfile(path, folder / "assets" / name)
    return folder


# --- What callers use ----------------------------------------------------------------------------


async def png(page: str, width: float, height: float, scale: int, assets: dict[str, Path], background: str = "") -> bytes:
    """A PNG of `page` at `width` x `height` CSS pixels, `scale` times as many real pixels.
    `assets` are copied next to the page as `assets/<name>`."""
    w, h = max(1, int(-(-width // 1))), max(1, int(-(-height // 1)))
    if use_fake():
        return fake_png(w * scale, h * scale, background or "#ffffff")
    folder = _workspace(page, assets)
    try:
        out = folder / "out.png"
        await _run(
            folder,
            [
                f"--window-size={w},{h}",
                f"--force-device-scale-factor={scale}",
                "--default-background-color=00000000",
                f"--screenshot={out}",
            ],
        )
        if not out.is_file():
            raise KitError(FAILED)
        return out.read_bytes()
    finally:
        shutil.rmtree(folder, ignore_errors=True)


async def pdf(page: str, sizes: list[tuple[float, float]], assets: dict[str, Path]) -> bytes:
    """A PDF of `page`, whose pages are `sizes` (CSS pixels)."""
    if use_fake():
        return fake_pdf(sizes)
    folder = _workspace(page, assets)
    try:
        out = folder / "out.pdf"
        await _run(folder, ["--no-pdf-header-footer", "--virtual-time-budget=2000", f"--print-to-pdf={out}"])
        if not out.is_file():
            raise KitError(FAILED)
        return out.read_bytes()
    finally:
        shutil.rmtree(folder, ignore_errors=True)


async def dump(page: str, assets: dict[str, Path], width: float = 1440, height: float = 1024) -> object:
    """Runs `page` (which writes JSON into `#polly-out`) and answers that JSON."""
    folder = _workspace(page, assets)
    try:
        w, h = max(1, int(-(-width // 1))), max(1, int(-(-height // 1)))
        text = await _run(folder, [f"--window-size={w},{h}", "--virtual-time-budget=2000", "--dump-dom"])
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    found = _OUT.search(text)
    if not found:
        raise KitError(FAILED)
    try:
        return json.loads(html.unescape(found.group(1)))
    except ValueError:
        raise KitError(FAILED) from None


# --- The stand-in --------------------------------------------------------------------------------


def _rgb(hexed: str) -> tuple[int, int, int]:
    h = hexed.lstrip("#")
    if len(h) == 3:
        h = "".join(c + c for c in h)
    try:
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    except (ValueError, IndexError):
        return 255, 255, 255


def fake_png(width: int, height: int, colour: str = "#ffffff") -> bytes:
    """A PNG of one colour, `width` x `height`."""
    width, height = max(1, min(width, 8192)), max(1, min(height, 8192))
    row = b"\x00" + bytes(_rgb(colour)) * width
    raw = zlib.compress(row * height, 9)

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)

    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", raw) + chunk(b"IEND", b"")


def fake_pdf(sizes: list[tuple[float, float]]) -> bytes:
    """A PDF with empty pages of the given sizes (pixels, as 0.75 pt each)."""
    sizes = sizes or [(1, 1)]
    objects = ["<< /Type /Catalog /Pages 2 0 R >>"]
    kids = " ".join(f"{3 + i} 0 R" for i in range(len(sizes)))
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(sizes)} >>")
    for w, h in sizes:
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w * 0.75:.2f} {h * 0.75:.2f}] >>")
    out = b"%PDF-1.4\n"
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets).encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return out
