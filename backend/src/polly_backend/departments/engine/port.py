"""What the studio needs from an engine, and the plain records it answers with.

Every call either returns its result or raises `Refusal` (one line the agent can act on). An
engine never decides where files go: the studio hands it folders and paths inside the
department's folder, already checked."""

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Protocol

Stage = Literal["check", "stills", "render", "file_checks"]
# (done 0..1, stage)
OnProgress = Callable[[float, Stage], None]


class Cancelled(Exception):
    """A run was stopped by `cancel`."""


@dataclass(frozen=True)
class Finding:
    """One thing a check found. `error` blocks a render; `warning` is told, not blocking."""

    code: str
    why: str
    hint: str = ""
    severity: Literal["error", "warning"] = "error"
    # The composition element, without "#", when known.
    element: str = ""
    # Seconds into the composition, when known.
    at: float | None = None


@dataclass(frozen=True)
class Box:
    id: str
    x: float
    y: float
    w: float
    h: float


@dataclass
class Layout:
    """Where each element with an id is at some moments: {seconds: [Box, ...]}, in pixels of
    the composition."""

    width: int = 0
    height: int = 0
    at: dict[float, list[Box]] = field(default_factory=dict)


@dataclass(frozen=True)
class AudioFacts:
    seconds: float
    # Integrated loudness in LUFS, None when the file has no sound.
    lufs: float | None = None
    true_peak: float | None = None
    beats: list[float] = field(default_factory=list)
    bpm: float | None = None


@dataclass
class PlayResult:
    # Snapshot name -> path of the picture.
    snapshots: dict[str, Path] = field(default_factory=dict)
    # Errors the page printed or threw, in order.
    errors: list[str] = field(default_factory=list)
    # Seconds the play-test took.
    seconds: float = 0.0


class Engine(Protocol):
    name: str

    def ready(self) -> str:
        """"" when the engine can run on this Mac, else plain words saying why not."""
        ...

    async def check(self, folder: Path, entry: str) -> list[Finding]:
        """The engine's own checks on the saved composition (runtime errors, text cut off,
        safe areas, contrast)."""
        ...

    async def full_check(self, folder: Path) -> list[Finding]:
        """The engine's whole gate before a render (lint, runtime, layout, contrast)."""
        ...

    async def layout(self, folder: Path, entry: str, times: list[float]) -> Layout:
        """Element boxes at the given moments, for the render report."""
        ...

    async def stills(self, folder: Path, entry: str, times: list[float], out: Path) -> list[Path]:
        """One PNG per moment, written into `out`."""
        ...

    async def render(
        self, key: str, folder: Path, entry: str, out: Path, on_progress: OnProgress
    ) -> None:
        """Renders the composition to `out` (its suffix picks mp4, webm or png). `key` names the
        run for `cancel`."""
        ...

    async def pdf(self, folder: Path, entry: str, out: Path) -> None: ...

    async def file_checks(self, file: Path) -> list[Finding]:
        """Checks on a rendered file: frozen frames, flashing, loudness."""
        ...

    async def play_test(
        self, key: str, folder: Path, entry: str, steps: list[dict], out: Path
    ) -> PlayResult: ...

    async def tts(self, text: str, voice: str, out: Path) -> None: ...

    async def transcribe(self, media: Path, out: Path) -> str:
        """Writes captions (`out`'s suffix: srt or vtt) and returns the words heard."""
        ...

    async def analyse_audio(self, media: Path) -> AudioFacts: ...

    def cancel(self, key: str) -> bool:
        """Stops the run named `key` and every process it started. True when one was running."""
        ...
