"""A stand-in for the Gemini Live session, switched on with `POLLY_VOICE_FAKE=1`. It lets the
whole voice path run without a key: page microphone in, an instruction passed to the agent, a
short spoken reply out. It does not understand speech: after about a second of audio it "hears"
a fixed sentence (`POLLY_VOICE_FAKE_SAYS`). The "speech" it sends back is a short tone.

Meeting mode (a `LivePlan` with manual turns, spec meeting-agent-voice): it hears the sentence
when the page ends the turn (`send_activity(False)`) after some audio, says a short line first
("On it."), calls `tell_agent`, then speaks the wrap-up as a tone sent in real time (about 2.5 s),
so a new turn (`send_activity(True)`) while it speaks cuts it off with `interrupted`, as Gemini's
START_OF_ACTIVITY_INTERRUPTS does.

Delete with the rest of this package once a real key is the only way to test.
"""

import asyncio
import contextlib
import math
import os
import struct
from collections.abc import AsyncIterator

from .contract import Agent
from .voice import INPUT_RATE, OUTPUT_RATE, TOOL_NAME, LivePlan

# Speech is sent in pieces this long, each one when it would start playing.
CHUNK_S = 0.1


def _tone(seconds: float = 0.5, hz: float = 440.0) -> bytes:
    n = int(OUTPUT_RATE * seconds)
    return b"".join(
        struct.pack("<h", int(9000 * math.sin(2 * math.pi * hz * i / OUTPUT_RATE)))
        for i in range(n)
    )


class FakeLive:
    def __init__(self, plan: LivePlan | None = None) -> None:
        self.plan = plan
        self.manual = bool(plan and plan.manual_turns)
        self._heard = 0
        self._spoke = False
        self._events: asyncio.Queue[dict] = asyncio.Queue()
        self.says = os.environ.get("POLLY_VOICE_FAKE_SAYS", "hire me a researcher")
        # Meeting mode: the room updates it was sent, and the speech now going out.
        self.context: list[str] = []
        self._speaking: asyncio.Task[None] | None = None

    async def send_audio(self, pcm: bytes) -> None:
        self._heard += len(pcm)
        # One second of 16-bit mono audio (the boss's voice: no turns from the page).
        if not self.manual and not self._spoke and self._heard >= INPUT_RATE * 2:
            self._spoke = True
            await self._hear()

    async def _hear(self) -> None:
        await self._events.put({"input_text": self.says})
        if self.manual:
            await self._events.put({"audio": _tone(0.4, 520), "output_text": "On it."})
        await self._events.put(
            {"tool_call": {"id": f"fake-{self._heard}", "name": TOOL_NAME, "args": {"instruction": self.says}}}
        )

    async def send_activity(self, on: bool) -> None:
        if on:
            self._heard = 0
            if self._speaking and not self._speaking.done():
                self._speaking.cancel()
                await self._events.put({"interrupted": True})
        elif self._heard >= INPUT_RATE // 2:
            # A quarter of a second or more of audio in the turn: it heard something.
            await self._hear()

    async def send_context(self, text: str) -> None:
        self.context.append(text)

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        reply = str(response.get("reply", "") or response.get("error", ""))
        short = reply.split(". ")[0][:140] or "Done."
        if response.get("note"):
            short += " The rest is on your screen." if not self.manual else " The rest is in the chat."
        if not self.manual:
            await self._events.put({"audio": _tone(), "output_text": short})
            await self._events.put({"turn_complete": True})
            return
        self._speaking = asyncio.create_task(self._speak(short))

    async def _speak(self, text: str, seconds: float = 2.5) -> None:
        tone = _tone(seconds, 440.0)
        step = int(OUTPUT_RATE * CHUNK_S) * 2
        await self._events.put({"output_text": text})
        for i in range(0, len(tone), step):
            await self._events.put({"audio": tone[i : i + step]})
            await asyncio.sleep(CHUNK_S)
        await self._events.put({"turn_complete": True})

    async def events(self) -> AsyncIterator[dict]:
        while True:
            yield await self._events.get()


@contextlib.asynccontextmanager
async def connect(agent: Agent, plan: LivePlan | None = None) -> AsyncIterator[FakeLive]:
    live = FakeLive(plan)
    try:
        yield live
    finally:
        if live._speaking:
            live._speaking.cancel()


# --- Voice mode (`call/`) -----------------------------------------------------------------------


class FakeCallLive:
    """The stand-in for a voice call's live session. After about two seconds of audio it "hears"
    `POLLY_VOICE_FAKE_SAYS`, says a few words and passes it on with `tell_agent`. It answers each
    news turn with one short line (the news's first sentence) and a tone. With
    `POLLY_VOICE_FAKE_GOAWAY=<seconds>` it says it is going away after that long, so a renewed line
    can be seen."""

    def __init__(self, handle: str | None) -> None:
        self.handle = handle
        self._heard = 0
        self._spoke = False
        self._events: asyncio.Queue[dict] = asyncio.Queue()
        self.says = os.environ.get("POLLY_VOICE_FAKE_SAYS", "hire me a researcher")
        self.notes: list[str] = []
        self.news: list[str] = []
        self.audio_ended = 0
        self._timer: asyncio.Task[None] | None = None
        going = os.environ.get("POLLY_VOICE_FAKE_GOAWAY")
        if going:
            self._timer = asyncio.get_running_loop().create_task(self._go_away(float(going)))

    async def _go_away(self, after: float) -> None:
        await asyncio.sleep(after)
        await self._events.put({"resume_handle": f"fake-handle-{after}"})
        await self._events.put({"go_away": 1.0})

    async def send_audio(self, pcm: bytes) -> None:
        self._heard += len(pcm)
        if not self._spoke and self._heard >= INPUT_RATE * 2 * 2:
            self._spoke = True
            await self._events.put({"input_text": self.says})
            await self._events.put({"output_text": "Passing that on.", "audio": _tone(0.4, 520)})
            await self._events.put(
                {"tool_call": {"id": "fake-tell", "name": TOOL_NAME, "args": {"instruction": self.says}}}
            )

    async def send_audio_end(self) -> None:
        self.audio_ended += 1

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        await self._events.put({"turn_complete": True})

    async def send_news(self, text: str) -> None:
        self.news.append(text)
        inner = text.removeprefix("<news>").removesuffix("</news>")
        first = inner.split(". ")[0][:140]
        await self._events.put({"output_text": first + ".", "audio": _tone(0.6, 440)})
        await self._events.put({"turn_complete": True})

    async def send_note(self, text: str) -> None:
        self.notes.append(text)

    async def events(self) -> AsyncIterator[dict]:
        while True:
            event = await self._events.get()
            yield event
            if "go_away" in event:
                return


@contextlib.asynccontextmanager
async def call_connect(system: str, declarations: list[dict], handle: str | None) -> AsyncIterator[FakeCallLive]:
    live = FakeCallLive(handle)
    try:
        yield live
    finally:
        if live._timer:
            live._timer.cancel()
