"""A stand-in for the Gemini Live session, switched on with `POLLY_VOICE_FAKE=1`. It lets the
whole voice path run without a key: page microphone in, an instruction passed to the agent, a
short spoken reply out. It does not understand speech: after about a second of audio it "hears"
a fixed sentence (`POLLY_VOICE_FAKE_SAYS`). The "speech" it sends back is a short tone.
Delete with the rest of this package once a real key is the only way to test.
"""

import asyncio
import contextlib
import math
import os
import struct
from collections.abc import AsyncIterator

from ..contract import Agent
from ..voice import INPUT_RATE, OUTPUT_RATE, TOOL_NAME


def _tone(seconds: float = 0.5, hz: float = 440.0) -> bytes:
    n = int(OUTPUT_RATE * seconds)
    return b"".join(
        struct.pack("<h", int(9000 * math.sin(2 * math.pi * hz * i / OUTPUT_RATE)))
        for i in range(n)
    )


class FakeLive:
    def __init__(self) -> None:
        self._heard = 0
        self._spoke = False
        self._events: asyncio.Queue[dict] = asyncio.Queue()
        self.says = os.environ.get("POLLY_VOICE_FAKE_SAYS", "hire me a researcher")

    async def send_audio(self, pcm: bytes) -> None:
        self._heard += len(pcm)
        # One second of 16-bit mono audio.
        if not self._spoke and self._heard >= INPUT_RATE * 2:
            self._spoke = True
            await self._events.put({"input_text": self.says})
            await self._events.put(
                {
                    "tool_call": {
                        "id": "fake-1",
                        "name": TOOL_NAME,
                        "args": {"instruction": self.says},
                    }
                }
            )

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        reply = str(response.get("reply", ""))
        short = reply.split(". ")[0][:140] or "Done."
        if response.get("note"):
            short += " The rest is on your screen."
        await self._events.put({"audio": _tone(), "output_text": short})
        await self._events.put({"turn_complete": True})

    async def events(self) -> AsyncIterator[dict]:
        while True:
            yield await self._events.get()


@contextlib.asynccontextmanager
async def connect(agent: Agent) -> AsyncIterator[FakeLive]:
    yield FakeLive()
