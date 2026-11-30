"""The voice interpreter: a live voice layer that sits between the user and one agent.

The page opens `/voice?token=&agentId=` and streams microphone audio (16 kHz mono PCM16,
binary frames). The backend holds the Gemini Live session, so the API key never reaches the
page, and streams speech back (24 kHz mono PCM16, binary frames) with JSON frames for state
and transcripts.

Gemini does not answer the user itself. It has one tool, `tell_agent`: the backend posts the
instruction to the agent as a normal chat message, waits for the agent's turn to end, and hands
back a cut-down reply. Gemini then speaks one or two sentences. Long output is never read
aloud: it is already in the chat on screen.

Meeting mode (spec meeting-agent-voice): `/voice?token=&mode=meeting&meetingId=` is the voice of
the host's agent in a meeting. Only the host's office page opens it, and feeds it whoever holds
the agent floor (their LiveKit track, or the host's own microphone). The floor marks the turns:
the page sends `voice.activity {on}` when it is taken and let go (Gemini's own voice detection is
off), and `voice.context {talker}` so the voice knows who is talking. `tell_agent` hands the work
to the agent's meeting session (`MeetingService.ask`), not its main chat. Each finished line is
sent back as `voice.line {role, text}` for the meeting chat and kept in the meeting's record.
"""

import asyncio
import contextlib
import functools
import json
import logging
import os
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Protocol

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, status

from . import settings_store
from .contract import Agent
from .service import AgentService

if TYPE_CHECKING:
    from ..meetings.models import MeetingRecord
    from ..meetings.service import MeetingService

log = logging.getLogger("polly.voice")

# Opening the live session (Interpreter._open_live): tries, and the bound on each.
OPEN_TRIES = 3
OPEN_TIMEOUT = 20.0


def _retryable() -> tuple[type[BaseException], ...]:
    out: list[type[BaseException]] = [TimeoutError, OSError, ConnectionError]
    with contextlib.suppress(ImportError):
        from websockets.exceptions import InvalidHandshake, WebSocketException

        out += [InvalidHandshake, WebSocketException]
    return tuple(out)


_RETRYABLE = _retryable()

INPUT_RATE = 16000
OUTPUT_RATE = 24000
# How much of an agent's reply the voice model gets to summarise.
REPLY_LIMIT = 900
# How long `tell_agent` waits for the agent before saying it is still working.
TURN_TIMEOUT = 90.0

TOOL_NAME = "tell_agent"


def system_instruction(agent: Agent) -> str:
    who = "the Chief of Staff" if agent.role == "chief" else f"{agent.name}, one of the agents"
    return (
        f"You are the voice interpreter between the boss and {who} in Polly, a virtual office "
        "of AI agents. You are not the agent and you do not do the work.\n"
        f"- When the boss says something meant for the agent, call {TOOL_NAME} once with the "
        "instruction, worded faithfully and completely. Do not answer it yourself.\n"
        "- When the tool returns, say a short spoken version of the reply: one or two plain "
        "sentences. Never read out long text, lists, code, links or file contents. If there is "
        "more, say it is on the screen.\n"
        "- If the tool says the agent needs an answer or approval, say so in one sentence.\n"
        "- Small talk and 'can you hear me' you answer yourself, briefly.\n"
        "- Speak the language the boss speaks."
    )


def tool_declaration(description: str = "Pass the boss's instruction to the agent and get the agent's reply.") -> dict:
    return {
        "name": TOOL_NAME,
        "description": description,
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "instruction": {
                    "type": "STRING",
                    "description": "What the boss wants, as a complete instruction.",
                }
            },
            "required": ["instruction"],
        },
    }


# --- Meeting mode ----------------------------------------------------------------------------


@dataclass
class LivePlan:
    """How to open a live session other than the boss's: its instruction, its one tool, and
    whether the page marks the turns (`manual_turns`: Gemini's voice detection is off)."""

    instruction: str
    tool: dict
    manual_turns: bool = False


def meeting_instruction(agent_name: str, record: "MeetingRecord") -> str:
    """What the meeting voice is told: the rules, the brief, who is here and the screens."""
    from ..meetings import preamble

    attached = ", ".join(a.label for a in record.attachments) or "nothing"
    return (
        f"You are the voice of {agent_name}, the AI agent at the head of the table in a meeting in "
        "Polly, a virtual office. People in the meeting hold a key and talk to you, one at a time. "
        f"You do not do the work yourself: {agent_name} does, in the meeting.\n"
        "- Everything you say is heard by everyone in the meeting, and written into the meeting "
        "chat. Speak to the whole room, briefly, by name when it helps.\n"
        f"- Use only what the host attached for this meeting ({attached}), the brief below and what "
        "people say here. Never bring in anything else of the host's.\n"
        f"- For real work (a board on a screen, numbers, a plan, notes, looking something up in what "
        f"was attached), first say one short line of what is happening, like \"Putting a timeline "
        f"on screen 2\", then call {TOOL_NAME} once with the request worded faithfully and "
        "completely, naming who asked. When it returns, give a one- or two-sentence wrap-up. Never "
        "read out long text, lists, numbers tables, code or links: they are in the chat or on the "
        "screens; say where.\n"
        "- Questions about the meeting itself (who is here, what a screen shows) you answer from the "
        "room updates you are sent. Small talk you answer briefly.\n"
        "- Speak the language the person speaks.\n\n"
        f"The brief, set by the host:\n{preamble.brief_text(record)}\n\n{preamble.room_text(record)}"
    )


def room_update(record: "MeetingRecord", talker: str) -> str:
    """The room as it stands, sent when the floor changes hands."""
    from ..meetings import preamble

    lead = f"{talker} is talking to you now." if talker else "Nobody is talking to you now."
    return f"Room update (not a question). {lead}\n{preamble.room_text(record)}"


def meeting_tool(agent_name: str) -> dict:
    return tool_declaration(
        f"Pass the request to {agent_name}, who does the work in the meeting (answers in the chat, "
        "boards on the screens, the notes) and get a short version of the reply."
    )


async def tell_meeting(
    meetings: "MeetingService",
    subscribe: Callable[[], tuple["asyncio.Queue[dict]", Callable[[], None]]],
    meeting_id: str,
    talker: tuple[str, str],
    instruction: str,
    timeout: float = TURN_TIMEOUT,
) -> dict:
    """Asks the meeting's agent in the talker's name and waits for its answer."""
    from ..meetings.service import MeetingError

    queue, unsubscribe = subscribe()
    try:
        try:
            ask = meetings.ask(meeting_id, talker[0], talker[1] or "Someone", instruction)
        except MeetingError as error:
            return {"error": str(error)}
        state, text = "working", ""
        try:
            async with asyncio.timeout(timeout):
                while True:
                    event = await queue.get()
                    if event.get("type") == "meeting.agent.answer" and event.get("askId") == ask["askId"]:
                        state, text = "done", str(event.get("text") or "")
                        break
        except TimeoutError:
            pass
        reply, cut = shorten(text)
        result: dict[str, Any] = {"reply": reply, "state": state}
        if state == "working":
            result["note"] = "The agent is still working. Its answer will appear in the meeting chat."
        elif cut:
            result["note"] = "The answer is long. The full text is in the meeting chat; do not read it."
        return result
    finally:
        unsubscribe()


def shorten(reply: str, limit: int = REPLY_LIMIT) -> tuple[str, bool]:
    """The start of a reply, cut at a word, and whether anything was cut."""
    text = " ".join(reply.split())
    if len(text) <= limit:
        return text, False
    return text[:limit].rsplit(" ", 1)[0] + " ...", True


async def tell_agent(
    service: AgentService, agent_id: str, instruction: str, timeout: float = TURN_TIMEOUT
) -> dict:
    """Sends one instruction and waits for the agent's turn to end. Returns what the voice
    model needs to speak about it."""
    queue, unsubscribe = service.subscribe()
    try:
        await service.send_message(agent_id, instruction)
        parts: list[str] = []
        state = "working"
        started = False
        try:
            async with asyncio.timeout(timeout):
                while True:
                    event = await queue.get()
                    kind = event.get("type")
                    if kind == "agent.message" and event.get("agentId") == agent_id:
                        if event.get("role") == "agent":
                            # The engine sends the new text as `delta`.
                            parts.append(event.get("delta") or "")
                            if event.get("done"):
                                parts.append("\n")
                    elif kind == "agent.updated" and event["agent"]["id"] == agent_id:
                        state = event["agent"]["state"]
                        if state == "working":
                            started = True
                        elif started or parts:
                            break
                    elif kind == "agent.removed" and event.get("agentId") == agent_id:
                        state = "offline"
                        break
        except TimeoutError:
            state = "working"
        reply, cut = shorten("".join(parts))
        result: dict[str, Any] = {"reply": reply, "state": state}
        if cut:
            result["note"] = "The reply is long. The full text is on the screen; do not read it."
        if state == "needs_you":
            result["note"] = "The agent is waiting for the boss's answer or approval on screen."
        elif state == "working":
            result["note"] = "The agent is still working. The reply will appear on the screen."
        elif state == "stuck":
            result["note"] = "The agent ran into a problem. Details are on the screen."
        return result
    finally:
        unsubscribe()


class LiveSession(Protocol):
    """What the interpreter needs from a live voice session (Gemini, or a stand-in in tests).

    A session may also have `send_image(data, mime)` and `send_activity(start)`; the interpreter
    calls them only for a tool result that carries an image and for the companion's manual
    activity, so a stand-in without them still serves the Chief."""

    async def send_audio(self, pcm: bytes) -> None: ...

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        """A non-blocking tool's response is sent with `scheduling="WHEN_IDLE"` as well."""
        ...

    def events(self) -> AsyncIterator[dict]:
        """Dicts with any of: `audio` (bytes), `interrupted`, `turn_complete`, `input_text`,
        `output_text`, `tool_call` (`{id, name, args}`)."""
        ...


class MeetingLive(LiveSession, Protocol):
    """Meeting mode also marks turns and passes the room's updates."""

    async def send_activity(self, on: bool) -> None: ...

    async def send_context(self, text: str) -> None: ...


LiveConnect = Callable[..., AbstractAsyncContextManager[LiveSession]]
# What `LiveInterpreter` opens: given the system instruction and the tool declarations.
LiveOpen = Callable[[str, list[dict]], AbstractAsyncContextManager[LiveSession]]
ToolHandler = Callable[[dict], Awaitable[dict]]


@dataclass(frozen=True)
class LiveTool:
    """One tool the model may call. A handler returns the response dict. If the dict holds
    `image` (bytes, with optional `image_mime`) the image goes into the session as realtime input
    first, then the rest is the tool result, so the model has seen the picture when it reads it."""

    declaration: dict
    handler: ToolHandler
    # Declared NON_BLOCKING: the model keeps talking while the handler runs, and the result is
    # scheduled for when it is idle.
    non_blocking: bool = False


class LiveInterpreter:
    """One live voice conversation: session events out to the page, tool calls to handlers.

    The Chief runs it for one page connection (`run`). The companion keeps one session across
    many key presses and drives `pump` itself (`companion/live.py`). `prefix` names the JSON
    frames (`voice.state`, `companion.live.state`)."""

    def __init__(
        self,
        tools: dict[str, LiveTool],
        system: str,
        connect: LiveOpen,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
        prefix: str = "voice",
        on_event: Callable[[dict], None] | None = None,
        on_tool: Callable[[str, bool], None] | None = None,
    ) -> None:
        self.tools = tools
        self.system = system
        self.connect = connect
        self.send_json = send_json
        self.send_bytes = send_bytes
        self.prefix = prefix
        # Told of every session event before it is handled, and of each tool call starting
        # (`True`) and ending (`False`).
        self.on_event = on_event
        self.on_tool = on_tool
        self._state = ""

    def declarations(self) -> list[dict]:
        return [
            {**t.declaration, "behavior": "NON_BLOCKING"} if t.non_blocking else t.declaration
            for t in self.tools.values()
        ]

    def open(self) -> AbstractAsyncContextManager[LiveSession]:
        return self.connect(self.system, self.declarations())

    async def emit(self, kind: str, **fields: Any) -> None:
        await self.send_json({"type": f"{self.prefix}.{kind}", **fields})

    async def set_state(self, state: str) -> None:
        if state != self._state:
            self._state = state
            await self.emit("state", state=state)

    async def _handle_tool(self, live: LiveSession, call: dict) -> None:
        name = call.get("name", "")
        tool = self.tools.get(name)
        if tool is None:
            await live.send_tool_response(call["id"], name, {"error": "unknown tool"})
            return
        if self.on_tool:
            self.on_tool(name, True)
        try:
            result = dict(await tool.handler(dict(call.get("args") or {})))
        except Exception as error:  # noqa: BLE001
            result = {"error": f"{name} failed: {str(error)[:200]}"}
        finally:
            if self.on_tool:
                self.on_tool(name, False)
        if image := result.pop("image", None):
            await live.send_image(image, result.pop("image_mime", "image/jpeg"))  # type: ignore[attr-defined]
        # A result may ask to be taken in silently (the companion's lesson narrates itself).
        scheduling = result.pop("scheduling", None)
        if scheduling not in ("SILENT", "WHEN_IDLE", "INTERRUPT"):
            scheduling = "WHEN_IDLE" if tool.non_blocking else None
        if scheduling:
            await live.send_tool_response(call["id"], name, result, scheduling=scheduling)  # type: ignore[call-arg]
        else:
            await live.send_tool_response(call["id"], name, result)

    async def pump(self, live: LiveSession) -> None:
        """Reads the session's events until it ends."""
        tools: set[asyncio.Task[None]] = set()
        try:
            async for event in live.events():
                if self.on_event:
                    self.on_event(event)
                if audio := event.get("audio"):
                    await self.set_state("speaking")
                    await self.send_bytes(audio)
                if event.get("interrupted"):
                    await self.emit("interrupted")
                    await self.set_state("listening")
                if text := event.get("input_text"):
                    await self.emit("transcript", role="user", text=text)
                if text := event.get("output_text"):
                    await self.emit("transcript", role="voice", text=text)
                if call := event.get("tool_call"):
                    # Off the receive loop, so the user can still interrupt while it works.
                    task = asyncio.create_task(self._handle_tool(live, call))
                    tools.add(task)
                    task.add_done_callback(tools.discard)
                if event.get("turn_complete"):
                    await self.set_state("listening")
        finally:
            for task in tools:
                task.cancel()

    async def run(self, incoming: AsyncIterator[bytes], ready: dict | None = None) -> None:
        """Until the page hangs up (`incoming` ends) or the live session ends."""
        async with self.open() as live:
            if ready is not None:
                await self.emit("ready", **ready)
            await self.set_state("listening")

            async def to_live() -> None:
                async for pcm in incoming:
                    await live.send_audio(pcm)

            up = asyncio.create_task(to_live())
            down = asyncio.create_task(self.pump(live))
            try:
                done, _ = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in (up, down):
                    task.cancel()
                    with contextlib.suppress(BaseException):
                        await task


class Interpreter:
    """Runs one voice conversation: page audio in, speech out, instructions to the agent."""

    def __init__(
        self,
        service: AgentService,
        agent: Agent,
        connect: LiveConnect,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
    ) -> None:
        self.service = service
        self.agent = agent
        self.connect = connect
        self.send_json = send_json
        self.send_bytes = send_bytes
        self._state = ""

    async def _set_state(self, state: str) -> None:
        if state != self._state:
            self._state = state
            await self.send_json({"type": "voice.state", "state": state})

    # Hooks for meeting mode; the boss's voice does nothing extra.
    async def _tell(self, instruction: str) -> dict:
        return await tell_agent(self.service, self.agent.id, instruction)

    async def _frame(self, live: LiveSession, frame: dict) -> None:
        return None

    async def _heard(self, text: str) -> None:
        return None

    async def _said(self, text: str) -> None:
        return None

    async def _turn_over(self) -> None:
        return None

    async def _handle_tool(self, live: LiveSession, call: dict) -> None:
        if call.get("name") != TOOL_NAME:
            await live.send_tool_response(
                call["id"], call.get("name", ""), {"error": "unknown tool"}
            )
            return
        instruction = str((call.get("args") or {}).get("instruction", "")).strip()
        if not instruction:
            await live.send_tool_response(call["id"], TOOL_NAME, {"error": "empty instruction"})
            return
        await self._turn_over()
        await self._set_state("thinking")
        await self.send_json({"type": "voice.instruction", "text": instruction})
        try:
            result = await self._tell(instruction)
        except Exception as error:  # noqa: BLE001
            result = {"error": f"could not reach the agent: {error}"}
        await live.send_tool_response(call["id"], TOOL_NAME, result)

    async def _from_live(self, live: LiveSession) -> None:
        tools: set[asyncio.Task[None]] = set()
        try:
            async for event in live.events():
                if audio := event.get("audio"):
                    await self._set_state("speaking")
                    await self.send_bytes(audio)
                if event.get("interrupted"):
                    await self._turn_over()
                    await self.send_json({"type": "voice.interrupted"})
                    await self._set_state("listening")
                if text := event.get("input_text"):
                    await self.send_json({"type": "voice.transcript", "role": "user", "text": text})
                    await self._heard(text)
                if text := event.get("output_text"):
                    await self.send_json(
                        {"type": "voice.transcript", "role": "voice", "text": text}
                    )
                    await self._said(text)
                if call := event.get("tool_call"):
                    # Off the receive loop, so the user can still interrupt while the agent works.
                    task = asyncio.create_task(self._handle_tool(live, call))
                    tools.add(task)
                    task.add_done_callback(tools.discard)
                if event.get("turn_complete"):
                    await self._turn_over()
                    await self._set_state("listening")
        finally:
            for task in tools:
                task.cancel()

    mode = "boss"

    async def _open_live(self, stack: contextlib.AsyncExitStack) -> Any:
        """Opens the live session, trying again on a network failure (a handshake that timed out,
        a dropped connection): three tries, 0.5 s then 1.5 s apart, each bounded so the setup
        reply can never hang. The page hears `connecting` on a retry. A refusal (a bad key, no
        access to the model) is not retried."""
        for attempt in range(OPEN_TRIES):
            # The page shows "connecting" from the start; a retry says so again.
            if attempt:
                await self._set_state("connecting")
            try:
                async with asyncio.timeout(OPEN_TIMEOUT):
                    return await stack.enter_async_context(self.connect(self.agent))
            except _RETRYABLE as e:
                if attempt == OPEN_TRIES - 1:
                    raise
                log.warning("voice: opening the live session failed (%s: %s), trying again", type(e).__name__, e)
                await asyncio.sleep(0.5 * 3**attempt)
        raise RuntimeError("unreachable")

    async def run(self, incoming: AsyncIterator[bytes | dict]) -> None:
        """Until the page hangs up (`incoming` ends) or the live session ends. `incoming` gives
        audio (bytes) and the page's JSON frames (dicts)."""
        async with contextlib.AsyncExitStack() as stack:
            live = await self._open_live(stack)
            await self.send_json(
                {
                    "type": "voice.ready",
                    "agentId": self.agent.id,
                    "agentName": self.agent.name,
                    "inputRate": INPUT_RATE,
                    "outputRate": OUTPUT_RATE,
                    "mode": self.mode,
                }
            )
            await self._set_state("listening")

            async def to_live() -> None:
                async for item in incoming:
                    if isinstance(item, bytes):
                        await live.send_audio(item)
                    else:
                        await self._frame(live, item)

            up = asyncio.create_task(to_live())
            down = asyncio.create_task(self._from_live(live))
            try:
                done, _ = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in (up, down):
                    task.cancel()
                    with contextlib.suppress(BaseException):
                        await task


class MeetingInterpreter(Interpreter):
    """The meeting agent's voice: asks go to its meeting session, in the talker's name, and each
    finished line goes back to the page (`voice.line`) and into the meeting's record."""

    mode = "meeting"

    def __init__(
        self,
        service: AgentService,
        agent: Agent,
        connect: LiveConnect,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
        meetings: "MeetingService",
        meeting_id: str,
    ) -> None:
        super().__init__(service, agent, connect, send_json, send_bytes)
        self.meetings = meetings
        self.meeting_id = meeting_id
        # Who is talking (the floor's holder, then the last one), and the lines being heard and said.
        self.talker: tuple[str, str] = ("", "")
        self._heard_text: list[str] = []
        self._said_text: list[str] = []

    async def _tell(self, instruction: str) -> dict:
        return await tell_meeting(self.meetings, self.service.subscribe, self.meeting_id, self.talker, instruction)

    async def _frame(self, live: LiveSession, frame: dict) -> None:
        kind = frame.get("type")
        meeting_live: MeetingLive = live  # type: ignore[assignment]
        if kind == "voice.context":
            who = frame.get("talker")
            if isinstance(who, dict) and isinstance(who.get("id"), str):
                self.talker = (who["id"][:40], str(who.get("name") or "")[:24])
                try:
                    record = self.meetings.get(self.meeting_id)
                except Exception:  # noqa: BLE001
                    return
                await meeting_live.send_context(room_update(record, self.talker[1]))
        elif kind == "voice.activity":
            if frame.get("on"):
                # A new turn: what was being said is over.
                await self._turn_over()
            await meeting_live.send_activity(bool(frame.get("on")))

    async def _heard(self, text: str) -> None:
        # The voice starts to answer only after the person's turn: say what they said first.
        if self._said_text:
            await self._flush_said()
        self._heard_text.append(text)

    async def _said(self, text: str) -> None:
        await self._flush_heard()
        self._said_text.append(text)

    async def _turn_over(self) -> None:
        await self._flush_heard()
        await self._flush_said()

    async def _flush_heard(self) -> None:
        text = _join(self._heard_text)
        self._heard_text = []
        if text:
            await self._line("user", text, self.talker)

    async def _flush_said(self) -> None:
        text = _join(self._said_text)
        self._said_text = []
        if text:
            await self._line("voice", text, (self.agent.id, self.agent.name))

    async def _line(self, role: str, text: str, who: tuple[str, str]) -> None:
        await self.send_json({"type": "voice.line", "role": role, "text": text, "from": who[0], "name": who[1]})
        with contextlib.suppress(Exception):
            self.meetings.voice_line(self.meeting_id, who[0], who[1], text)


def _join(parts: list[str]) -> str:
    """Transcript pieces as one line (Gemini sends words and parts of words)."""
    return " ".join("".join(parts).split())


# --- Gemini Live ------------------------------------------------------------------------------


class _GeminiSession:
    def __init__(self, session: Any) -> None:
        self._session = session

    async def send_image(self, data: bytes, mime: str) -> None:
        from google.genai import types

        await self._session.send_realtime_input(video=types.Blob(data=data, mime_type=mime))

    async def send_text(self, text: str) -> None:
        """Context for the model (the companion's read at key-down), as realtime text input."""
        await self._session.send_realtime_input(text=text)

    async def send_audio(self, pcm: bytes) -> None:
        from google.genai import types

        await self._session.send_realtime_input(
            audio=types.Blob(data=pcm, mime_type=f"audio/pcm;rate={INPUT_RATE}")
        )

    async def send_tool_response(
        self, call_id: str, name: str, response: dict, scheduling: str | None = None
    ) -> None:
        from google.genai import types

        extra = {"scheduling": scheduling} if scheduling else {}
        await self._session.send_tool_response(
            function_responses=[
                types.FunctionResponse(id=call_id, name=name, response=response, **extra)
            ]
        )

    async def send_activity(self, on: bool) -> None:
        """Manual activity: the meeting floor's turns, the companion's key-down and key-up."""
        from google.genai import types

        if on:
            await self._session.send_realtime_input(activity_start=types.ActivityStart())
        else:
            await self._session.send_realtime_input(activity_end=types.ActivityEnd())

    async def send_context(self, text: str) -> None:
        from google.genai import types

        await self._session.send_client_content(
            turns=types.Content(role="user", parts=[types.Part(text=text)]), turn_complete=False
        )

    # Voice mode (`call/`): news the voice answers, a note it only reads, the mic stopping.

    async def send_news(self, text: str) -> None:
        from google.genai import types

        await self._session.send_client_content(
            turns=types.Content(role="user", parts=[types.Part(text=text)]), turn_complete=True
        )

    async def send_note(self, text: str) -> None:
        await self.send_context(text)

    async def send_audio_end(self) -> None:
        await self._session.send_realtime_input(audio_stream_end=True)

    async def events(self) -> AsyncIterator[dict]:
        # `receive()` ends after each model turn; keep going until the socket closes.
        while True:
            got_any = False
            async for message in self._session.receive():
                got_any = True
                event: dict[str, Any] = {}
                content = message.server_content
                if content is not None:
                    if content.model_turn:
                        chunks = [
                            p.inline_data.data
                            for p in content.model_turn.parts or []
                            if p.inline_data and p.inline_data.data
                        ]
                        if chunks:
                            event["audio"] = b"".join(chunks)
                    if content.interrupted:
                        event["interrupted"] = True
                    if content.turn_complete:
                        event["turn_complete"] = True
                    if content.input_transcription and content.input_transcription.text:
                        event["input_text"] = content.input_transcription.text
                    if content.output_transcription and content.output_transcription.text:
                        event["output_text"] = content.output_transcription.text
                if message.session_resumption_update is not None:
                    update = message.session_resumption_update
                    if update.resumable and update.new_handle:
                        event["resume_handle"] = update.new_handle
                if message.go_away is not None:
                    left = message.go_away.time_left
                    event["go_away"] = left.total_seconds() if hasattr(left, "total_seconds") else (left or 0)
                if event:
                    yield event
                if message.tool_call:
                    for call in message.tool_call.function_calls or []:
                        yield {
                            "tool_call": {
                                "id": call.id,
                                "name": call.name,
                                "args": dict(call.args or {}),
                            }
                        }
            if not got_any:
                return


@contextlib.asynccontextmanager
async def gemini_session(
    system: str,
    declarations: list[dict],
    manual_activity: bool = False,
    *,
    lasting: bool = False,
    resume_handle: str | None = None,
    end_sensitivity: str | None = None,
    silence_ms: int | None = None,
    voice_name: str | None = None,
) -> AsyncIterator[LiveSession]:
    """One Gemini Live session. `manual_activity` turns automatic voice detection off: the caller
    sends activity start and end itself (the meeting floor's turns, the companion's key-down and
    key-up), and a new turn while the voice speaks cuts it off.

    `lasting` (a voice call, `call/`): context window compression on, and session resumption, from
    `resume_handle` when renewing a line. `end_sensitivity` ("high" or "low") and `silence_ms` tune
    when automatic voice detection decides the boss stopped talking. `voice_name` overrides the
    voice in Settings (a call speaks in a voice that matches the agent's character)."""
    from google import genai
    from google.genai import types

    key, _ = settings_store.api_key()
    settings = settings_store.voice_settings()
    if settings.provider == "vertex":
        # Google Cloud: no key. The SDK signs in with Application Default Credentials.
        client = genai.Client(
            enterprise=True, project=settings.project, location=settings.location
        )
    else:
        client = genai.Client(api_key=key)
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=system,
        tools=[{"function_declarations": declarations}],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name or settings.voiceName)
            )
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    if manual_activity:
        config.realtime_input_config = types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(disabled=True),
            activity_handling=types.ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
        )
    elif end_sensitivity or silence_ms:
        detection = types.AutomaticActivityDetection()
        if end_sensitivity:
            detection.end_of_speech_sensitivity = (
                types.EndSensitivity.END_SENSITIVITY_HIGH
                if end_sensitivity == "high"
                else types.EndSensitivity.END_SENSITIVITY_LOW
            )
        if silence_ms:
            detection.silence_duration_ms = silence_ms
        config.realtime_input_config = types.RealtimeInputConfig(automatic_activity_detection=detection)
    if lasting:
        config.context_window_compression = types.ContextWindowCompressionConfig(
            sliding_window=types.SlidingWindow()
        )
        config.session_resumption = types.SessionResumptionConfig(handle=resume_handle)
    async with client.aio.live.connect(model=settings.model, config=config) as session:
        yield _GeminiSession(session)


@contextlib.asynccontextmanager
async def gemini_connect(
    agent: Agent, plan: LivePlan | None = None, voice_name: str | None = None
) -> AsyncIterator[LiveSession]:
    """The Chief's voice, or a meeting's (`plan`), in `voice_name` when given."""
    async with gemini_session(
        plan.instruction if plan else system_instruction(agent),
        [plan.tool if plan else tool_declaration()],
        manual_activity=bool(plan and plan.manual_turns),
        voice_name=voice_name,
    ) as live:
        yield live


def turn_settings() -> tuple[str | None, int | None]:
    """End-of-speech settings for a voice call, from the environment (`POLLY_VOICE_EOS_SENSITIVITY`
    "high" or "low", `POLLY_VOICE_SILENCE_MS`). See `DEFAULT_END_SENSITIVITY`."""
    chosen = (os.environ.get("POLLY_VOICE_EOS_SENSITIVITY") or DEFAULT_END_SENSITIVITY or "").lower()
    sensitivity = chosen if chosen in ("high", "low") else None
    try:
        silence = int(os.environ.get("POLLY_VOICE_SILENCE_MS") or 0) or None
    except ValueError:
        silence = None
    return sensitivity, silence


# On Google Cloud the live model's own default is "low" (it decides the boss stopped talking less
# often). Probe on 2026-11-26 (`scripts/voice_probe.py`, gemini-3.8-live on Vertex): end of speech
# to hand-off 1.6 to 2.6 s on the default, 1.3 s on "high"; small talk answered in 1.9 s and 1.3 s.
DEFAULT_END_SENSITIVITY: str | None = "high"


def call_connect(
    system: str, declarations: list[dict], handle: str | None, voice_name: str | None = None
) -> contextlib.AbstractAsyncContextManager[Any]:
    """The live session of a voice call (`call.VoiceCall`), in `voice_name` when given."""
    sensitivity, silence = turn_settings()
    return gemini_session(
        system,
        declarations,
        lasting=True,
        resume_handle=handle,
        end_sensitivity=sensitivity,
        silence_ms=silence,
        voice_name=voice_name,
    )


# --- the socket -------------------------------------------------------------------------------


def mount(
    app: FastAPI,
    service: AgentService,
    token: str,
    connect: LiveConnect | None = None,
    call_connect_with: Any = None,
) -> None:
    """`/voice`. A call with the boss (`?agentId=`) runs as a `call.VoiceCall` on
    `call_connect_with` (default: Gemini, or the stand-in with `POLLY_VOICE_FAKE=1`); a meeting's
    voice (`?mode=meeting`) runs as a `MeetingInterpreter` on `connect`."""

    @app.websocket("/voice")
    async def voice_socket(
        ws: WebSocket, agentId: str = "", mode: str = "", meetingId: str = "", voice: str = ""
    ) -> None:
        supplied = ws.query_params.get("token", "")
        if not secrets.compare_digest(supplied, token):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()

        async def refuse(code: str, message: str) -> None:
            await ws.send_json({"type": "voice.error", "code": code, "message": message})
            await ws.close()

        meetings = None
        plan: LivePlan | None = None
        if mode == "meeting":
            # The host's agent in this meeting, while its meeting session runs.
            from ..meetings import wiring as meetings_wiring

            meetings = meetings_wiring.service
            record = None
            if meetings is not None:
                with contextlib.suppress(Exception):
                    record = meetings.get(meetingId)
            if meetings is None or record is None or record.ended_at is not None:
                return await refuse("no_meeting", "No such meeting.")
            if not record.agent_id or meetingId not in meetings.live:
                return await refuse("no_agent", "No agent is in this meeting.")
            agentId = record.agent_id
        agent = service.get_agent(agentId)
        if agent is None:
            return await refuse("no_agent", "No such agent.")
        if meetings is not None:
            record = meetings.get(meetingId)
            plan = LivePlan(meeting_instruction(agent.name, record), meeting_tool(agent.name), manual_turns=True)
        live_connect = connect
        # `POLLY_VOICE_FAKE=1` is also read here, so tests can switch the stand-in on per test.
        if live_connect is None and os.environ.get("POLLY_VOICE_FAKE") == "1":
            from . import fake_live

            live_connect = fake_live.connect
        if live_connect is None:
            if not settings_store.voice_settings().ready:
                await ws.send_json(
                    {
                        "type": "voice.error",
                        "code": "no_key",
                        "message": settings_store.not_ready_message(),
                    }
                )
                await ws.close()
                return
            live_connect = gemini_connect

        async def incoming() -> AsyncIterator[bytes | dict]:
            while True:
                message = await ws.receive()
                if message["type"] == "websocket.disconnect":
                    return
                if data := message.get("bytes"):
                    yield data
                elif text := message.get("text"):
                    if '"voice.stop"' in text:
                        return
                    with contextlib.suppress(ValueError):
                        frame = json.loads(text)
                        if isinstance(frame, dict) and len(text) <= 4096:
                            yield frame

        if meetings is None:
            from .call import VoiceCall
            from .call.voices import voice_for

            opener = call_connect_with
            if opener is None and os.environ.get("POLLY_VOICE_FAKE") == "1":
                from . import fake_live

                opener = fake_live.call_connect
            if opener is None:
                # A woman's voice for an agent that shows as a woman, a man's for a man.
                spoken = voice_for(agent.id, voice)
                opener = functools.partial(call_connect, voice_name=spoken)
                log.info("voice call with %s in %s", agent.name, spoken or "the Settings voice")
            call = VoiceCall(service, agent, opener, ws.send_json, ws.send_bytes)
            try:
                await call.run(incoming())
            except WebSocketDisconnect:
                pass
            except Exception as error:
                log.exception("voice call failed")
                with contextlib.suppress(Exception):
                    await ws.send_json({"type": "voice.error", "code": "failed", "message": str(error)[:300]})
            finally:
                with contextlib.suppress(Exception):
                    await ws.close()
            return

        interpreter: Interpreter
        if meetings is not None and plan is not None:
            bound = live_connect
            if bound is gemini_connect:
                from .call.voices import voice_for

                # The agent at the table speaks in a voice that matches its character too.
                bound = functools.partial(gemini_connect, voice_name=voice_for(agent.id, voice))

            @contextlib.asynccontextmanager
            async def with_plan(a: Agent) -> AsyncIterator[LiveSession]:
                async with bound(a, plan) as live:
                    yield live

            interpreter = MeetingInterpreter(service, agent, with_plan, ws.send_json, ws.send_bytes, meetings, meetingId)
        else:
            interpreter = Interpreter(service, agent, live_connect, ws.send_json, ws.send_bytes)
        try:
            await interpreter.run(incoming())
        except WebSocketDisconnect:
            pass
        except Exception as error:
            log.exception("voice session failed")
            with contextlib.suppress(Exception):
                await ws.send_json(
                    {"type": "voice.error", "code": "failed", "message": str(error)[:300]}
                )
        finally:
            with contextlib.suppress(Exception):
                await ws.close()
