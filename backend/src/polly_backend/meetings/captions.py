"""Speech to text for meeting captions (spec meeting-notes, spike choice B).

The host's page hears each present person's LiveKit mic, cuts it into spoken segments and sends
each here (`POST /meetings/{id}/hear`, 16 kHz 16-bit mono PCM). This turns a segment into words
with one Gemini call on the key or project of the voice's Settings, and keeps nothing: the words go
back to the page, which sends them through the office room (where "Stop my captions" and pacing are
checked) and writes the line it gets back with `POST /meetings/{id}/captions`.

`POLLY_CAPTIONS_FAKE=1`, or the voice's stand-in (`POLLY_VOICE_FAKE=1`), swaps Gemini for a fixed
script so tests and the end-to-end run need no key."""

import asyncio
import io
import logging
import os
import wave
from dataclasses import dataclass, field
from typing import Protocol

from ..chief import settings_store

log = logging.getLogger("polly.meetings")

RATE = 16_000
# A segment is at most 15 s of speech (480 KB of PCM).
MAX_SECONDS = 15
MIN_SECONDS = 0.3
MODEL = os.environ.get("POLLY_CAPTIONS_MODEL", "gemini-3.5-flash-lite")
TIMEOUT = 20.0

PROMPT = (
    "Transcribe the speech in this audio clip from a work meeting, word for word, in the language "
    "spoken. Reply with the words only: no speaker names, no quotes, no notes about the audio. If "
    "there is no clear speech, reply with nothing."
)

# What the stand-in "hears": a short meeting, one line per segment, in turn per speaker.
FAKE_SCRIPT = (
    "Let's start with where the launch stands.",
    "The beta numbers look good: retention is up four points.",
    "I think we should move the launch to the twelfth.",
    "Agreed, we decided to launch on the twelfth.",
    "I will send the budget by Friday.",
    "I can own the design review next week.",
    "We still need someone to check the pricing page.",
    "I will update the pricing page by Wednesday.",
)


class TranscribeError(Exception):
    """A segment that could not be turned into words, with a sentence for the host."""


class Transcriber(Protocol):
    ready: bool
    why: str

    async def transcribe(self, pcm: bytes, speaker: str) -> str: ...


def wav(pcm: bytes, rate: int = RATE) -> bytes:
    """16-bit mono PCM as a WAV file."""
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return out.getvalue()


def seconds(pcm: bytes, rate: int = RATE) -> float:
    return len(pcm) / 2 / rate


@dataclass
class FakeTranscriber:
    """The stand-in: each speaker's segments read the script in turn."""

    ready: bool = True
    why: str = ""
    turns: dict[str, int] = field(default_factory=dict)
    # How many segments and bytes it heard (the end-to-end run reads these).
    heard: int = 0
    bytes: int = 0

    async def transcribe(self, pcm: bytes, speaker: str) -> str:
        self.heard += 1
        self.bytes += len(pcm)
        n = self.turns.get(speaker, len(self.turns) * 2)
        self.turns[speaker] = n + 1
        await asyncio.sleep(0.05)
        return FAKE_SCRIPT[n % len(FAKE_SCRIPT)]


class GeminiTranscriber:
    """One `generateContent` call per segment, on the voice's key or Cloud project."""

    def __init__(self) -> None:
        self._client = None
        self._for: tuple[str, str] | None = None

    @property
    def ready(self) -> bool:
        return settings_store.voice_settings().ready

    @property
    def why(self) -> str:
        return "" if self.ready else "Captions need a Gemini key in Settings, Voice."

    def _get_client(self):
        from google import genai

        settings = settings_store.voice_settings()
        key, _ = settings_store.api_key()
        wanted = (settings.provider, key if settings.provider != "vertex" else f"{settings.project}/{settings.location}")
        if self._client is None or self._for != wanted:
            if settings.provider == "vertex":
                self._client = genai.Client(enterprise=True, project=settings.project, location=settings.location)
            else:
                self._client = genai.Client(api_key=key)
            self._for = wanted
        return self._client

    async def transcribe(self, pcm: bytes, speaker: str) -> str:
        from google.genai import types

        if not self.ready:
            raise TranscribeError(self.why)
        try:
            client = self._get_client()
        except Exception as e:
            log.warning("captions: no speech client: %s", type(e).__name__)
            raise TranscribeError(f"Captions aren't working: the speech service couldn't be reached ({type(e).__name__}). Notes will be empty.") from e
        try:
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=MODEL,
                    contents=[types.Part.from_bytes(data=wav(pcm), mime_type="audio/wav"), PROMPT],
                    config=types.GenerateContentConfig(temperature=0),
                ),
                TIMEOUT,
            )
        except TimeoutError as e:
            raise TranscribeError("The speech service took too long.") from e
        except Exception as e:
            code = getattr(e, "code", None)
            log.warning("captions: transcription failed: %s %s %s", type(e).__name__, code, str(e)[:200])
            if code in (401, 403):
                raise TranscribeError(f"Captions aren't working: Google refused the request ({code}) for {MODEL}. Notes will be empty.") from e
            if code == 404:
                raise TranscribeError(f"Captions aren't working: {MODEL} isn't available to this key or project (404). Notes will be empty.") from e
            raise TranscribeError(f"The speech service refused the clip ({type(e).__name__}).") from e
        return (response.text or "").strip()


def make_transcriber() -> Transcriber:
    _, source = settings_store.api_key()
    if os.environ.get("POLLY_CAPTIONS_FAKE") == "1" or source == "fake":
        return FakeTranscriber()
    return GeminiTranscriber()
