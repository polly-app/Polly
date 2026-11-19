"""The real engine: HyperFrames (https://github.com/heygen-com/hyperframes, Apache 2.0), an
optional extra on the Mac. Polly finds the `hyperframes` program (`POLLY_HYPERFRAMES_BIN` or the
PATH) and never installs it. Every run:

- has telemetry and update checks off (`HYPERFRAMES_NO_TELEMETRY=1`, `DO_NOT_TRACK=1`,
  `HYPERFRAMES_NO_UPDATE_CHECK=1`) and gets no keys from Polly's environment;
- uses the Mac's Chrome (`HYPERFRAMES_BROWSER_PATH`), so nothing is downloaded;
- reads only the composition's folder (`--refuse-outside-files`; the studio refuses pages that
  name web addresses before any run);
- runs in its own process group, so `cancel` stops it and everything it started.

Commands used (HyperFrames 0.9.70): `check --json`, `snapshot --at ... --json`,
`render -o OUT --format mp4|webm`, `tts`, `transcribe --to srt|vtt`, `audio --json`. Element
boxes and game play-tests run in headless Chrome through `browser.mjs` with HyperFrames'
puppeteer-core."""

import asyncio
import contextlib
import json
import os
import re
import shutil
import signal
import tempfile
from collections.abc import Callable
from pathlib import Path

from . import checks, play
from .port import AudioFacts, Box, Cancelled, Finding, Layout, OnProgress, PlayResult
from .refusal import Refusal

NOT_INSTALLED = (
    "HyperFrames is not installed on this Mac, so videos, clips, rendered posters, audio and "
    "games cannot be made. Pictures still work. To add it: npm install -g hyperframes "
    "(it needs Node 22 or newer, Chrome and FFmpeg)."
)
CHROME_PATHS = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
)
CHECK_SECONDS = 120
RENDER_SECONDS = 900
TOOL_SECONDS = 300
_PROGRESS = re.compile(r"^@hf-progress\s+(\{.*\})\s*$")
# Keys and settings a child of Polly never needs.
_DROP = re.compile(r"(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)", re.IGNORECASE)


def _search_path() -> str:
    from ... import harnesses

    return harnesses.search_path()


def program() -> str | None:
    return shutil.which(os.environ.get("POLLY_HYPERFRAMES_BIN") or "hyperframes", path=_search_path())


def chrome() -> str | None:
    for path in (os.environ.get("HYPERFRAMES_BROWSER_PATH"), *CHROME_PATHS):
        if path and Path(path).is_file():
            return path
    return None


def package_dir(binary: str) -> Path | None:
    """The HyperFrames package folder behind its program (for puppeteer-core and GSAP)."""
    real = Path(binary).resolve()
    for parent in real.parents:
        if (parent / "package.json").is_file():
            try:
                if json.loads((parent / "package.json").read_text())["name"] == "hyperframes":
                    return parent
            except (OSError, ValueError, KeyError):
                pass
        if parent.name == "node_modules":
            break
    # A wrapper script (or a test stand-in): look for an install next to it.
    nearby = real.parent / "node_modules" / "hyperframes"
    return nearby if nearby.is_dir() else None


def gsap_file() -> Path | None:
    binary = program()
    pkg = package_dir(binary) if binary else None
    if pkg is None:
        return None
    found = sorted(pkg.glob("dist/vendor/npm/gsap@*/dist/gsap.min.js"))
    return found[-1] if found else None


def child_env() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not _DROP.search(k)}
    env.update(
        {
            "HYPERFRAMES_NO_TELEMETRY": "1",
            "DO_NOT_TRACK": "1",
            "HYPERFRAMES_NO_UPDATE_CHECK": "1",
            "HYPERFRAMES_SKIP_SKILLS": "1",
            "PATH": _search_path(),
        }
    )
    browser = chrome()
    if browser:
        env["HYPERFRAMES_BROWSER_PATH"] = browser
    return env


def last_json(text: str) -> dict:
    """The JSON document a `--json` run prints after its human lines."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if line.startswith("{"):
            chunk = "\n".join(lines[i:])
            end = chunk.rfind("}")
            try:
                value = json.loads(chunk[: end + 1])
            except ValueError:
                continue
            if isinstance(value, dict):
                return value
    return {}


def _tail(text: str, n: int = 3) -> str:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip() and not ln.startswith("@hf-")]
    return " ".join(lines[-n:])[:300]


class HyperFrames:
    name = "hyperframes"

    def __init__(self) -> None:
        # Running processes by run key (an item id), so `cancel` can stop them.
        self._procs: dict[str, set[asyncio.subprocess.Process]] = {}
        self._cancelled: set[str] = set()

    # --- Running ---------------------------------------------------------------------------------

    def ready(self) -> str:
        if program() is None:
            return NOT_INSTALLED
        if chrome() is None:
            return "HyperFrames needs Google Chrome on this Mac to render. Install Chrome first."
        return ""

    def _need(self) -> str:
        binary = program()
        if binary is None:
            raise Refusal("engine", "HyperFrames is not installed on this Mac", "ask the user to install it; pictures still work")
        return binary

    async def _run(
        self,
        key: str,
        argv: list[str],
        cwd: Path,
        timeout: float,
        on_line: Callable[[str], None] | None = None,
    ) -> tuple[int, str]:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            cwd=cwd,
            env=child_env(),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            start_new_session=True,
        )
        self._procs.setdefault(key, set()).add(proc)
        out: list[str] = []

        async def read() -> None:
            assert proc.stdout is not None
            async for raw in proc.stdout:
                line = raw.decode(errors="replace").rstrip("\n")
                out.append(line)
                if on_line:
                    on_line(line)

        try:
            await asyncio.wait_for(asyncio.gather(read(), proc.wait()), timeout)
        except TimeoutError:
            await self._kill(proc)
            raise Refusal("engine", f"the run took longer than {int(timeout)} s and was stopped", "make it shorter or simpler") from None
        except asyncio.CancelledError:
            await self._kill(proc)
            raise
        finally:
            procs = self._procs.get(key, set())
            procs.discard(proc)
            if not procs:
                self._procs.pop(key, None)
        if key in self._cancelled:
            self._cancelled.discard(key)
            raise Cancelled()
        return proc.returncode or 0, "\n".join(out)

    @staticmethod
    async def _kill(proc: asyncio.subprocess.Process) -> None:
        """Stops the process and everything in its group."""
        for sig in (signal.SIGTERM, signal.SIGKILL):
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(proc.pid, sig)
            try:
                await asyncio.wait_for(proc.wait(), 2)
                break
            except TimeoutError:
                continue
        # Children that outlived the leader still have its group id.
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(proc.pid, signal.SIGKILL)

    def cancel(self, key: str) -> bool:
        """Stops every run for `key` (an item id): its render and any check or stills run on
        its folder."""
        keys = [k for k in self._procs if k == key or k.endswith(":" + key)]
        procs = [p for k in keys for p in self._procs.get(k, set())]
        if not procs:
            return False
        self._cancelled.update(keys)
        for proc in procs:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(proc.pid, signal.SIGTERM)

        async def finish() -> None:
            await asyncio.sleep(2)
            for proc in procs:
                with contextlib.suppress(ProcessLookupError, PermissionError):
                    os.killpg(proc.pid, signal.SIGKILL)

        with contextlib.suppress(RuntimeError):
            asyncio.get_running_loop().create_task(finish())
        return True

    async def _browser(self, key: str, mode: str, folder: Path, entry: str, extra: dict) -> dict:
        binary = self._need()
        pkg = package_dir(binary)
        browser, node = chrome(), shutil.which("node", path=_search_path())
        if pkg is None or browser is None or node is None:
            raise Refusal("engine", "HyperFrames' browser parts (Node, Chrome, puppeteer-core) were not found", "check the HyperFrames install with hyperframes doctor")
        folder = folder.resolve()
        page = folder / entry
        with tempfile.TemporaryDirectory(prefix="polly-browser-") as tmp:
            args_file = Path(tmp) / "args.json"
            args_file.write_text(
                json.dumps(
                    {
                        "mode": mode,
                        "hyperframes": str(pkg / "package.json"),
                        "chrome": browser,
                        "root": str(folder),
                        "page": str(page),
                        **extra,
                    }
                ),
                encoding="utf-8",
            )
            _, text = await self._run(key, [node, str(play.HELPER), str(args_file)], folder, TOOL_SECONDS)
        result = last_json(text)
        if not result:
            raise Refusal("engine", f"headless Chrome gave no answer ({_tail(text)})", "try again; if it keeps failing, run hyperframes doctor")
        return result

    # --- The engine --------------------------------------------------------------------------

    def _size(self, folder: Path, entry: str) -> tuple[int, int]:
        top = checks.root((folder / entry).read_text(encoding="utf-8", errors="replace"))
        if top is not None:
            return int(checks.number(top.attrs.get("data-width")) or 1920), int(checks.number(top.attrs.get("data-height")) or 1080)
        m = re.search(r'<canvas[^>]*width="(\d+)"[^>]*height="(\d+)"', (folder / entry).read_text(errors="replace"))
        return (int(m.group(1)), int(m.group(2))) if m else (1920, 1080)

    async def check(self, folder: Path, entry: str) -> list[Finding]:
        """The quick check on save: element boxes at a few moments in headless Chrome (about a
        second), checked for text cut off, safe areas, contrast and size."""
        from .report import sample_times

        html = (folder / entry).read_text(encoding="utf-8", errors="replace")
        top = checks.root(html)
        seconds = checks.number(top.attrs.get("data-duration")) if top else None
        width, height = self._size(folder, entry)
        times = sample_times(html, seconds)
        result = await self._browser("check:" + folder.name, "layout", folder, entry, {"width": width, "height": height, "times": times})
        found = [Finding("page_error", f"the page fails: {e}", "fix the script error", element="") for e in result.get("errors", [])[:1]]
        elements = [el for rows in result.get("at", {}).values() for el in rows]
        found += checks.layout({"width": width, "height": height, "elements": elements}, width, height)
        return found

    async def full_check(self, folder: Path) -> list[Finding]:
        """HyperFrames' own gate before a render: lint, runtime errors, layout and contrast."""
        _, text = await self._run(
            "check:" + folder.name,
            [self._need(), "check", str(folder), "--json", "--no-cache", "--samples", "5", "--safe-zone", "standard", "--no-craft"],
            folder,
            CHECK_SECONDS,
        )
        report = last_json(text)
        if not report:
            raise Refusal("check", f"HyperFrames' check gave no report ({_tail(text)})", "fix the page so it loads, then save again")
        return checks.from_hyperframes(report)

    async def layout(self, folder: Path, entry: str, times: list[float]) -> Layout:
        width, height = self._size(folder, entry)
        result = await self._browser("layout:" + folder.name, "layout", folder, entry, {"width": width, "height": height, "times": times})
        out = Layout(width, height)
        for at, rows in result.get("at", {}).items():
            out.at[float(at)] = [Box(r["id"], *r["box"][:4]) for r in rows if r.get("id")]
        return out

    async def stills(self, folder: Path, entry: str, times: list[float], out: Path) -> list[Path]:
        out.mkdir(parents=True, exist_ok=True)
        if not (folder / entry).read_text(errors="replace").count("data-composition-id"):
            # A game: snapshots from a play-test that jumps to each moment.
            steps: list[dict] = []
            for t in times:
                steps += [{"seek": t}, {"snap": f"at-{t:g}s".replace(".", "-")}]
            width, height = self._size(folder, entry)
            result = await self._browser("stills:" + folder.name, "play", folder, entry, {"width": width, "height": height, "steps": steps, "out": str(out)})
            return [Path(p) for p in result.get("snapshots", {}).values()]
        code, text = await self._run(
            "stills:" + folder.name,
            [self._need(), "snapshot", str(folder), "--at", ",".join(f"{t:g}" for t in times), "--no-end", "--keep", "-o", str(out), "--json"],
            folder,
            TOOL_SECONDS,
        )
        frames = last_json(text).get("frames") or []
        paths = [Path(f["path"]) for f in frames if isinstance(f, dict) and f.get("path")]
        if code != 0 or not paths:
            raise Refusal("stills", f"no stills were made ({_tail(text)})", "save the composition with check and fix what it says")
        return paths

    async def render(self, key: str, folder: Path, entry: str, out: Path, on_progress: OnProgress) -> None:
        binary = self._need()
        if out.suffix == ".png":
            on_progress(0.1, "render")
            with tempfile.TemporaryDirectory(dir=out.parent, prefix=".poster-") as tmp:
                [still] = await self.stills(folder, entry, [0.0], Path(tmp))
                shutil.move(str(still), out)
            on_progress(1.0, "render")
            return

        def line(text: str) -> None:
            m = _PROGRESS.match(text)
            if m:
                with contextlib.suppress(ValueError, KeyError, TypeError):
                    on_progress(min(1.0, float(json.loads(m.group(1))["pct"]) / 100), "render")

        code, text = await self._run(
            key,
            [binary, "render", str(folder), "-o", str(out), "--format", out.suffix.lstrip("."), "--refuse-outside-files"],
            folder,
            RENDER_SECONDS,
            on_line=line,
        )
        if code != 0 or not out.is_file():
            raise Refusal("render", f"HyperFrames could not render it ({_tail(text)})", "fix what the message says, check again, then render")

    async def pdf(self, folder: Path, entry: str, out: Path) -> None:
        browser = chrome()
        if browser is None:
            raise Refusal("pdf", "Chrome is not on this Mac", "ask for a png instead")
        width, height = self._size(folder, entry)
        _, text = await self._run(
            "pdf:" + folder.name,
            [browser, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--window-size={width},{height}", f"--print-to-pdf={out}", (folder / entry).resolve().as_uri()],
            folder,
            TOOL_SECONDS,
        )
        if not out.is_file():
            raise Refusal("pdf", f"Chrome made no pdf ({_tail(text)})", "render the png only")

    async def file_checks(self, file: Path) -> list[Finding]:
        ffmpeg = shutil.which("ffmpeg", path=_search_path())
        if ffmpeg is None:
            return [Finding("no_ffmpeg", "FFmpeg is not on this Mac, so the file was not checked", severity="warning")]
        with tempfile.TemporaryDirectory(prefix="polly-checks-") as tmp:
            stats = Path(tmp) / "luma.txt"
            _, text = await self._run(
                "file:" + file.name,
                [ffmpeg, "-hide_banner", "-nostats", "-i", str(file), "-map", "0:v:0", "-vf",
                 f"freezedetect=n=0.003:d={checks.FREEZE_SECONDS},signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file={stats}",
                 "-f", "null", "-"],
                file.parent,
                TOOL_SECONDS,
            )
            luma = [float(v) for v in re.findall(r"YAVG=([\d.]+)", stats.read_text() if stats.is_file() else "")]
        fps_match = re.search(r"([\d.]+) fps", text)
        fps = float(fps_match.group(1)) if fps_match else 30.0
        sound = await self.analyse_audio(file)
        return checks.file_findings(checks.freezes(text), checks.flash_times(luma, fps), sound.lufs, expects_sound=False)

    async def play_test(self, key: str, folder: Path, entry: str, steps: list[dict], out: Path) -> PlayResult:
        width, height = self._size(folder, entry)
        result = await self._browser(key, "play", folder, entry, {"width": width, "height": height, "steps": steps, "out": str(out)})
        return PlayResult(
            snapshots={k: Path(v) for k, v in (result.get("snapshots") or {}).items()},
            errors=[str(e) for e in result.get("errors") or []],
            seconds=float(result.get("seconds") or 0),
        )

    async def tts(self, text: str, voice: str, out: Path) -> None:
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="polly-tts-") as tmp:
            words = Path(tmp) / "words.txt"
            words.write_text(text, encoding="utf-8")
            code, log = await self._run(
                "tts:" + out.name,
                [self._need(), "tts", "--text-file", str(words), "-o", str(out), "-v", voice, "--json"],
                out.parent,
                TOOL_SECONDS,
            )
        if code != 0 or not out.is_file():
            raise Refusal("voice-over", f"no speech was made ({_tail(log)})", "HyperFrames' local voice needs Kokoro: pip install kokoro-onnx soundfile")

    async def transcribe(self, media: Path, out: Path) -> str:
        code, log = await self._run(
            "captions:" + media.name,
            [self._need(), "transcribe", str(media), "--to", out.suffix.lstrip("."), "-o", str(out), "--no-runtime-install"],
            out.parent,
            TOOL_SECONDS,
        )
        if code != 0 or not out.is_file():
            raise Refusal("captions", f"nothing was transcribed ({_tail(log)})", "captions need whisper-cpp on this Mac: brew install whisper-cpp")
        lines = out.read_text(encoding="utf-8", errors="replace").splitlines()
        return " ".join(ln for ln in lines if ln.strip() and "-->" not in ln and not ln.strip().isdigit() and ln.strip() != "WEBVTT")

    async def analyse_audio(self, media: Path) -> AudioFacts:
        code, text = await self._run(
            "audio:" + media.name,
            [self._need(), "audio", str(media), "--json", "--only", "loudness,beats,bpm"],
            media.parent,
            TOOL_SECONDS,
        )
        items = last_json(text).get("items") or []
        if code != 0 or not items:
            return AudioFacts(seconds=0.0)
        item = items[0]
        loud = item.get("loudness") or {}
        lufs = loud.get("lufsIntegrated")
        beats = (item.get("beats") or {}).get("times") or []
        return AudioFacts(
            seconds=float(item.get("duration") or 0),
            lufs=float(lufs) if isinstance(lufs, int | float) and lufs > -70 else None,
            true_peak=loud.get("truePeakDb"),
            beats=[float(b) for b in beats if isinstance(b, int | float)],
            bpm=(item.get("bpm") or {}).get("value"),
        )
