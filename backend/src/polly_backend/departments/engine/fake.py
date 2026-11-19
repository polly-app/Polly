"""A stand-in engine for tests and demos (`POLLY_ENGINE_FAKE=1`): no Chrome, no HyperFrames,
no network. It writes small placeholder files, reports progress, can be cancelled, and can be
told to refuse.

Its quick check reads a layout dump from `layout.json` in the composition's folder when there
is one (the same shape `checks.layout` takes), so tests can make text overflow or contrast fail.
`refuse[stage] = Finding(...)` makes the next call at that stage ("check", "render",
"file_checks", "play", "tts") find it once."""

import asyncio
import json
import math
import struct
from pathlib import Path

from .. import fake_images
from . import checks
from .port import AudioFacts, Box, Cancelled, Finding, Layout, OnProgress, PlayResult
from .refusal import Refusal

# Seconds between progress steps of a render. Tests set 0.
DELAY = 0.05

# The smallest files that still say what they are.
MP4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"\x00\x00\x00\x08free"
WEBM = b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\xf7\x81\x01\x42\xf2\x81\x04\x42\xf3\x81\x08\x42\x82\x84webm"
PDF = b"%PDF-1.4\n% stand-in\n%%EOF\n"


def wav(seconds: float = 0.5, rate: int = 8000) -> bytes:
    """A short quiet tone as a WAV file."""
    n = int(seconds * rate)
    frames = b"".join(struct.pack("<h", int(800 * math.sin(i * 2 * math.pi * 440 / rate))) for i in range(n))
    return (
        b"RIFF" + struct.pack("<I", 36 + len(frames)) + b"WAVEfmt "
        + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
        + b"data" + struct.pack("<I", len(frames)) + frames
    )


class FakeEngine:
    name = "fake"

    def __init__(self) -> None:
        self.refuse: dict[str, Finding] = {}
        self.calls: list[str] = []
        self._cancel: set[str] = set()
        self._running: set[str] = set()

    def ready(self) -> str:
        return ""

    def _refused(self, stage: str) -> None:
        finding = self.refuse.pop(stage, None)
        if finding is not None:
            from .refusal import from_finding

            raise from_finding(finding)

    def _dump(self, folder: Path) -> dict | None:
        try:
            return json.loads((folder / "layout.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None

    async def check(self, folder: Path, entry: str) -> list[Finding]:
        self.calls.append("check")
        finding = self.refuse.pop("check", None)
        found = [finding] if finding else []
        dump = self._dump(folder)
        if dump is not None:
            found += checks.layout(dump, int(dump.get("width") or 0), int(dump.get("height") or 0))
        return found

    async def full_check(self, folder: Path) -> list[Finding]:
        self.calls.append("full_check")
        finding = self.refuse.pop("full_check", None)
        return [finding] if finding else []

    async def layout(self, folder: Path, entry: str, times: list[float]) -> Layout:
        dump = self._dump(folder) or {}
        out = Layout(int(dump.get("width") or 0), int(dump.get("height") or 0))
        for el in dump.get("elements", []):
            x, y, w, h = (el.get("box") or [0, 0, 0, 0])[:4]
            out.at.setdefault(float(el.get("at") or 0), []).append(Box(str(el.get("id")), x, y, w, h))
        return out

    async def stills(self, folder: Path, entry: str, times: list[float], out: Path) -> list[Path]:
        self.calls.append("stills")
        out.mkdir(parents=True, exist_ok=True)
        paths = []
        for t in times:
            path = out / f"at-{t:g}s.png"
            path.write_bytes(fake_images.draw(f"{folder.name}-{t}", 0, size=48))
            paths.append(path)
        return paths

    async def render(self, key: str, folder: Path, entry: str, out: Path, on_progress: OnProgress) -> None:
        self.calls.append("render:" + out.suffix.lstrip("."))
        self._refused("render")
        self._running.add(key)
        try:
            for done in (0.25, 0.5, 0.75, 1.0):
                await asyncio.sleep(DELAY)
                if key in self._cancel:
                    self._cancel.discard(key)
                    raise Cancelled()
                on_progress(done, "render")
        finally:
            self._running.discard(key)
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.suffix == ".png":
            out.write_bytes(fake_images.draw(folder.name, 0, size=64))
        else:
            out.write_bytes(WEBM if out.suffix == ".webm" else MP4)

    async def pdf(self, folder: Path, entry: str, out: Path) -> None:
        out.write_bytes(PDF)

    async def file_checks(self, file: Path) -> list[Finding]:
        self.calls.append("file_checks")
        finding = self.refuse.pop("file_checks", None)
        return [finding] if finding else []

    async def play_test(self, key: str, folder: Path, entry: str, steps: list[dict], out: Path) -> PlayResult:
        self.calls.append("play")
        result = PlayResult()
        finding = self.refuse.pop("play", None)
        if finding is not None:
            result.errors.append(finding.why)
        out.mkdir(parents=True, exist_ok=True)
        for step in steps:
            if "snap" in step:
                path = out / f"{step['snap']}.png"
                path.write_bytes(fake_images.draw(f"{folder.name}-{step['snap']}", 0, size=48))
                result.snapshots[step["snap"]] = path
        return result

    async def tts(self, text: str, voice: str, out: Path) -> None:
        self.calls.append("tts")
        self._refused("tts")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(wav(min(5.0, 0.2 + len(text) / 40)))

    async def transcribe(self, media: Path, out: Path) -> str:
        self.calls.append("transcribe")
        if not media.is_file():
            raise Refusal("captions", "there is no sound file to listen to", "make the voice-over first")
        words = "Stand-in words heard in the recording."
        if out.suffix == ".vtt":
            out.write_text(f"WEBVTT\n\n00:00.000 --> 00:01.000\n{words}\n", encoding="utf-8")
        else:
            out.write_text(f"1\n00:00:00,000 --> 00:00:01,000\n{words}\n", encoding="utf-8")
        return words

    async def analyse_audio(self, media: Path) -> AudioFacts:
        self.calls.append("audio")
        return AudioFacts(seconds=1.0, lufs=-16.0, true_peak=-2.0, beats=[0.5, 1.0], bpm=120.0)

    def cancel(self, key: str) -> bool:
        if key in self._running:
            self._cancel.add(key)
            return True
        return False
