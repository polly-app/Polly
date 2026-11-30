"""A scripted stand-in for the companion's Gemini Live session (`POLLY_COMPANION_FAKE=1`, or
`POLLY_VOICE_FAKE=1`). No key, no network.

Each time the user lets go of the key (activity end) the next turn of the script plays. A turn is
a list of session events (`input_text`, `output_text`, `audio`, `tool_call`). The session then:

- waits for the result of a blocking tool call before it goes on;
- does not wait for a non-blocking one (`ask_brain`, `act`): it says a short line, ends its turn,
  and speaks again when the result arrives, like Gemini with `scheduling="WHEN_IDLE"`;
- ends a turn with `turn_complete`.

`log` records what the session was sent, in order, so a test can check that an image came before
its tool result."""

import asyncio
import contextlib
import math
import struct
from collections.abc import AsyncIterator

OUTPUT_RATE = 24000

DEFAULT_SCRIPT: list[list[dict]] = [
    [
        {"input_text": "what time is it"},
        {"output_text": "I cannot see a clock, but it is a good time to take a break."},
    ]
]


def tone(seconds: float = 0.2, hz: float = 440.0) -> bytes:
    n = int(OUTPUT_RATE * seconds)
    return b"".join(
        struct.pack("<h", int(9000 * math.sin(2 * math.pi * hz * i / OUTPUT_RATE)))
        for i in range(n)
    )


class ScriptedLive:
    def __init__(self, script: list[list[dict]] | None = None, declarations=()) -> None:
        self.script = script or DEFAULT_SCRIPT
        self.non_blocking = {d["name"] for d in declarations if d.get("behavior") == "NON_BLOCKING"}
        self.turn = 0
        self.log: list[tuple] = []
        self.audio: list[bytes] = []
        self.responses: list[tuple[str, str, dict, str | None]] = []
        self._events: asyncio.Queue[dict] = asyncio.Queue()
        self._pending: dict[str, asyncio.Future[dict]] = {}
        self._tasks: set[asyncio.Task] = set()

    # --- what the interpreter sends -----------------------------------------------------------

    async def send_audio(self, pcm: bytes) -> None:
        self.audio.append(pcm)

    async def send_image(self, data: bytes, mime: str) -> None:
        self.log.append(("image", mime, len(data)))

    async def send_text(self, text: str) -> None:
        self.log.append(("text", text))

    async def send_activity(self, start: bool) -> None:
        self.log.append(("activity", "start" if start else "end"))
        if not start:
            events = self.script[min(self.turn, len(self.script) - 1)]
            self.turn += 1
            task = asyncio.create_task(self._play(events))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)

    async def send_tool_response(
        self, call_id: str, name: str, response: dict, scheduling: str | None = None
    ) -> None:
        self.log.append(("response", name, scheduling))
        self.responses.append((call_id, name, response, scheduling))
        if future := self._pending.get(call_id):
            future.set_result({**response, "_silent": True} if scheduling == "SILENT" else response)

    async def send_news(self, text: str) -> None:
        """A turn from the app (the lesson's narration): the scripted voice reads the line out."""
        self.log.append(("news", text))
        line = text.rsplit("\n", 1)[-1]
        task = asyncio.create_task(self._read(line))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _read(self, line: str) -> None:
        await self._say(line)
        await self._events.put({"turn_complete": True})

    async def events(self) -> AsyncIterator[dict]:
        while True:
            yield await self._events.get()

    # --- the script ---------------------------------------------------------------------------

    async def _say(self, text: str) -> None:
        await self._events.put({"audio": tone(), "output_text": text})

    async def _play(self, events: list[dict]) -> None:
        for event in events:
            if "tool_call" not in event:
                if "output_text" in event and "audio" not in event:
                    event = {**event, "audio": tone()}
                await self._events.put(event)
                continue
            call = event["tool_call"]
            future = self._pending[call["id"]] = asyncio.get_running_loop().create_future()
            await self._events.put(event)
            if call["name"] in self.non_blocking:
                await self._say("On it.")
                await self._events.put({"turn_complete": True})
                # The result comes back later; Polly speaks again then.
                task = asyncio.create_task(self._after(future))
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)
                return
            await self._after(future)
            return
        await self._events.put({"turn_complete": True})

    async def _after(self, future: asyncio.Future[dict]) -> None:
        response = await future
        if response.get("_silent"):
            return
        line = str(response.get("reply") or response.get("error") or "Done.")
        await self._say(line.split(". ")[0][:140])
        await self._events.put({"turn_complete": True})


@contextlib.asynccontextmanager
async def _connect(script, declarations, holder: list | None) -> AsyncIterator[ScriptedLive]:
    live = ScriptedLive(script, declarations)
    if holder is not None:
        holder.append(live)
    yield live


def opener(script: list[list[dict]] | None = None, holder: list | None = None):
    """A `LiveOpen` that hands out `ScriptedLive` sessions (each connect is a new one, kept in
    `holder` when a test wants to look at it)."""

    def open_session(_system: str, declarations: list[dict]):
        return _connect(script, declarations, holder)

    return open_session
