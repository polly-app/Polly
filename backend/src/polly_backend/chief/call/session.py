"""`VoiceCall`: one voice call with one agent, from the page's Talk to End (voice-mode design).

The page's socket (`/voice`) brings mic audio and a few JSON frames; the call keeps a live session
open behind it and renews that session when the live model says it is going away or the line
drops, with the resumption handle and the call memory, without the page's socket closing.

Page to backend: audio (16 kHz PCM16), `voice.mute {mic}` (true: the mic is off), `voice.files
{ids, names}`, `voice.timing {ms}`, `voice.stop`.

Backend to page: audio (24 kHz PCM16), `voice.ready`, `voice.state`, `voice.speaker {who}`,
`voice.caption {role, text, final}`, `voice.interrupted`, `voice.instruction`, `voice.work {line,
who?, since?, detail?}`, `voice.ask {ask}`, `voice.files.sent {ids}`, `voice.call.start {at}`,
`voice.call.end {at, minutes}`, `voice.error {code, message}`.
"""

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from typing import Any, Protocol

from ..contract import Agent
from .memory import CallMemory
from .news import FILES, News, NewsQueue, Turns
from .tools import TELL, CallTools, declarations, system_instruction
from .watcher import Watcher

log = logging.getLogger("polly.voice.call")

INPUT_RATE = 16000
OUTPUT_RATE = 24000
# A renewed line that takes longer than this is shown on the page as "Reconnecting".
RECONNECT_NOTICE = 2.0
# This many failed reconnects in a row end the call.
MAX_FAILURES = 3
# A live session that ends this soon after it opened counts as a failed one.
SHORT_SESSION = 2.0
LINE_LIMIT = 500
MAX_LINES = 400


class CallLive(Protocol):
    """What a call needs from a live session (Gemini, or a stand-in). `events()` yields dicts with
    any of: `audio` (bytes), `interrupted`, `turn_complete`, `input_text`, `output_text`,
    `tool_call` (`{id, name, args}`), `go_away` (seconds left), `resume_handle` (str)."""

    async def send_audio(self, pcm: bytes) -> None: ...

    async def send_audio_end(self) -> None: ...

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None: ...

    async def send_news(self, text: str) -> None:
        """A turn from the backend that the voice answers (news)."""
        ...

    async def send_note(self, text: str) -> None:
        """Context the voice reads without answering (the call memory)."""
        ...

    def events(self) -> AsyncIterator[dict]: ...


# (system instruction, tool declarations, resumption handle or None) -> a live session.
CallConnect = Callable[[str, list[dict], str | None], AbstractAsyncContextManager[CallLive]]


def _join(parts: list[str]) -> str:
    """Transcript pieces as one line (the live model sends words and parts of words)."""
    return " ".join("".join(parts).split())


class VoiceCall:
    def __init__(
        self,
        service: Any,
        agent: Agent,
        connect: CallConnect,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
        *,
        clock: Callable[[], float] = time.monotonic,
        quiet: float = 1.2,
        tick: float = 0.1,
        reconnect_notice: float = RECONNECT_NOTICE,
        max_failures: int = MAX_FAILURES,
    ) -> None:
        self.service = service
        self.agent = agent
        self.connect = connect
        self.send_json = send_json
        self.send_bytes = send_bytes
        self.clock = clock
        self.tick = tick
        self.reconnect_notice = reconnect_notice
        self.max_failures = max_failures
        self.system = system_instruction(agent)
        self.declarations = declarations(agent)
        self.memory = CallMemory()
        self.turns = Turns(clock, quiet)
        self.queue = NewsQueue()
        self.watcher = Watcher(
            service, agent, self.memory, on_news=self.queue.put, on_change=self._mark
        )
        self.tools = CallTools(
            service,
            agent,
            self.memory,
            followed=lambda: set(self.watcher.followed),
            take_files=self._take_files,
            emit=self._emit,
        )
        self.call_id = uuid.uuid4().hex[:10]
        self.started_at = time.time()
        self.ready_at: float | None = None
        self.live: CallLive | None = None
        self.handle: str | None = None
        self.renewals = 0
        self.mic_muted = False
        self.files: list[str] = []
        self.file_names: list[str] = []
        self.lines: list[dict] = []
        self.heard: list[str] = []
        self.said: list[str] = []
        self.speaker = ""
        self.state = ""
        self.reconnecting_since: float | None = None
        self.reconnect_told = False
        self._changed = True
        self._sent_work: Any = object()
        self._sent_ask: Any = object()
        self._tool_tasks: set[asyncio.Task[None]] = set()

    # --- the call ------------------------------------------------------------------------------

    async def run(self, incoming: AsyncIterator[bytes | dict]) -> None:
        """Until the page hangs up (`incoming` ends), the line cannot be renewed, or the first
        connect fails (raised, for the socket to report)."""
        self.watcher.start()
        background = [asyncio.create_task(self.watcher.run()), asyncio.create_task(self._ticker())]
        page = asyncio.create_task(self._from_page(incoming))
        line = asyncio.create_task(self._keep_line())
        try:
            done, _ = await asyncio.wait({page, line}, return_when=asyncio.FIRST_COMPLETED)
            for task in done:
                task.result()
        finally:
            for task in (page, line, *background, *self._tool_tasks):
                task.cancel()
            for task in (page, line, *background):
                with contextlib.suppress(BaseException):
                    await task
            if self.ready_at is not None:
                await self._end()

    async def _keep_line(self) -> None:
        failures = 0
        while True:
            opened = self.clock()
            try:
                async with self.connect(self.system, self.declarations, self.handle) as live:
                    self.live = live
                    if self.ready_at is None:
                        await self._begin()
                    else:
                        self.renewals += 1
                        await live.send_note(self.memory.text())
                        await self._line_back()
                    await self._pump(live)
                if self.clock() - opened < SHORT_SESSION:
                    failures += 1
                else:
                    failures = 0
            except asyncio.CancelledError:
                raise
            except Exception as error:
                if self.ready_at is None:
                    raise
                failures += 1
                log.warning("voice line dropped (%s); renewing", str(error)[:200])
            finally:
                self.live = None
            if failures >= self.max_failures:
                await self._emit(
                    {
                        "type": "voice.error",
                        "code": "dropped",
                        "message": "The voice line dropped. Start the call again.",
                    }
                )
                return
            if self.reconnecting_since is None:
                self.reconnecting_since = self.clock()
            if failures:
                await asyncio.sleep(min(0.5 * failures, 2.0))

    async def _begin(self) -> None:
        self.ready_at = time.time()
        await self._emit(
            {
                "type": "voice.ready",
                "agentId": self.agent.id,
                "agentName": self.agent.name,
                "inputRate": INPUT_RATE,
                "outputRate": OUTPUT_RATE,
                "mode": "call",
                "callId": self.call_id,
            }
        )
        await self._emit({"type": "voice.call.start", "at": self.started_at})
        self._record("started", self.started_at)
        await self._set_state("listening")

    async def _line_back(self) -> None:
        self.reconnecting_since = None
        if self.reconnect_told:
            self.reconnect_told = False
            self._sent_work = object()
            self._changed = True

    async def _end(self) -> None:
        ended = time.time()
        await self._flush_heard()
        await self._flush_said()
        minutes = int((ended - self.started_at) // 60)
        self._record("ended", ended, minutes=minutes, lines=self.lines)
        await self._emit({"type": "voice.call.end", "at": ended, "minutes": minutes})

    # --- from the live model -------------------------------------------------------------------

    async def _pump(self, live: CallLive) -> None:
        async for event in live.events():
            if handle := event.get("resume_handle"):
                self.handle = handle
            if event.get("go_away") is not None:
                log.info("voice line going away; renewing")
                return
            if audio := event.get("audio"):
                self.turns.voice_audio()
                await self._flush_heard()
                await self._set_speaker("agent")
                await self._set_state("speaking")
                await self.send_bytes(audio)
            if event.get("interrupted"):
                self.turns.interrupted()
                await self._flush_said()
                await self._emit({"type": "voice.interrupted"})
                await self._set_state("listening")
            if text := event.get("input_text"):
                self.turns.heard()
                await self._flush_said()
                self.heard.append(text)
                await self._set_speaker("you")
                await self._emit(
                    {
                        "type": "voice.caption",
                        "role": "you",
                        "text": _join(self.heard),
                        "final": False,
                    }
                )
            if text := event.get("output_text"):
                await self._flush_heard()
                self.said.append(text)
                await self._set_speaker("agent")
                await self._emit(
                    {
                        "type": "voice.caption",
                        "role": "agent",
                        "text": _join(self.said),
                        "final": False,
                    }
                )
            if call := event.get("tool_call"):
                # Off the receive loop, so the boss can still talk while it runs.
                task = asyncio.create_task(self._tool(live, call))
                self._tool_tasks.add(task)
                task.add_done_callback(self._tool_tasks.discard)
            if event.get("turn_complete"):
                self.turns.turn_complete()
                await self._flush_heard()
                await self._flush_said()
                await self._set_state("listening")

    async def _tool(self, live: CallLive, call: dict) -> None:
        name = str(call.get("name") or "")
        self.turns.tools += 1
        try:
            result = await self.tools.handle(name, dict(call.get("args") or {}))
        except Exception as error:
            log.exception("voice tool %s failed", name)
            result = {"error": f"{name} failed: {str(error)[:200]}"}
        finally:
            self.turns.tools -= 1
        self._changed = True
        with contextlib.suppress(Exception):
            await live.send_tool_response(str(call.get("id") or ""), name, result)

    # --- from the page -------------------------------------------------------------------------

    async def _from_page(self, incoming: AsyncIterator[bytes | dict]) -> None:
        async for item in incoming:
            if isinstance(item, bytes):
                live = self.live
                if live is not None and not self.mic_muted:
                    with contextlib.suppress(Exception):
                        await live.send_audio(item)
                continue
            kind = item.get("type")
            if kind == "voice.mute":
                muted = bool(item.get("mic"))
                if muted and not self.mic_muted and self.live is not None:
                    # The mic stops: the live model should not wait for the rest of a sentence.
                    with contextlib.suppress(Exception):
                        await self.live.send_audio_end()
                self.mic_muted = muted
            elif kind == "voice.files":
                self._files(item)
            elif kind == "voice.timing":
                with contextlib.suppress(TypeError, ValueError):
                    log.info("voice call ready %d ms after Talk", int(item.get("ms")))

    def _files(self, frame: dict) -> None:
        ids = [str(i)[:80] for i in (frame.get("ids") or [])][:20]
        names = [" ".join(str(n).split())[:120] for n in (frame.get("names") or [])][: len(ids)]
        new = [n for n in names if n not in self.file_names]
        self.files, self.file_names = ids, names
        if ids and new:
            self.queue.put(
                News(
                    FILES,
                    "",
                    f"The boss attached {', '.join(new)}. Set files to true on the next {TELL} so they go with it.",
                    valid=lambda: bool(self.files),
                )
            )

    def _take_files(self) -> list[str]:
        ids = self.files
        self.files, self.file_names = [], []
        return ids

    # --- news, the work line and the reconnect notice ------------------------------------------

    def _mark(self) -> None:
        self._changed = True

    async def _ticker(self) -> None:
        while True:
            await asyncio.sleep(self.tick)
            if self._changed:
                self._changed = False
                await self._send_work()
            if (
                self.live is None
                and self.reconnecting_since is not None
                and not self.reconnect_told
                and self.clock() - self.reconnecting_since >= self.reconnect_notice
            ):
                self.reconnect_told = True
                self._sent_work = {"line": "reconnecting"}
                await self._emit({"type": "voice.work", "line": "reconnecting"})
            live = self.live
            if live is not None and len(self.queue) and self.turns.idle():
                item = self.queue.pop()
                if item is None:
                    continue
                try:
                    await live.send_news(item.wrapped())
                except Exception:  # noqa: BLE001
                    # The line is being renewed: tell it on the next one.
                    self.queue.items.insert(0, item)
                    continue
                self.turns.news_sent()
                self.memory.told(item.text)

    async def _send_work(self) -> None:
        if not self.reconnect_told:
            work = self.watcher.work()
            if work != self._sent_work:
                self._sent_work = work
                await self._emit({"type": "voice.work", **(work or {"line": None})})
        ask = self.watcher.ask()
        if ask != self._sent_ask:
            self._sent_ask = ask
            await self._emit({"type": "voice.ask", "ask": ask})

    # --- captions and the call's lines ---------------------------------------------------------

    async def _flush_heard(self) -> None:
        text = _join(self.heard)
        self.heard = []
        if text:
            self._line("you", text)
            await self._emit({"type": "voice.caption", "role": "you", "text": text, "final": True})

    async def _flush_said(self) -> None:
        text = _join(self.said)
        self.said = []
        if text:
            self._line("agent", text)
            await self._emit(
                {"type": "voice.caption", "role": "agent", "text": text, "final": True}
            )

    def _line(self, role: str, text: str) -> None:
        if len(self.lines) < MAX_LINES:
            self.lines.append({"role": role, "text": text[:LINE_LIMIT], "ts": time.time()})

    def _record(self, which: str, at: float, **extra: Any) -> None:
        record = getattr(self.service, "record_call", None)
        if record is None:
            return
        entry = {
            "id": f"call-{self.call_id}-{which}",
            "kind": "call",
            "title": which,
            "status": "done",
            "ts": at,
            **extra,
        }
        try:
            record(self.agent.id, entry)
        except Exception:
            log.exception("could not keep the call's %s entry", which)

    # --- to the page ---------------------------------------------------------------------------

    async def _emit(self, frame: dict) -> None:
        with contextlib.suppress(Exception):
            await self.send_json(frame)

    async def _set_state(self, state: str) -> None:
        if state != self.state:
            self.state = state
            await self._emit({"type": "voice.state", "state": state})

    async def _set_speaker(self, who: str) -> None:
        if who != self.speaker:
            self.speaker = who
            await self._emit({"type": "voice.speaker", "who": who})
