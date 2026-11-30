"""The companion's Live conversation (design D16, Requirement 2.1).

One Gemini Live session per conversation, on the Chief's `LiveInterpreter`:

- It connects on the first key-down. Automatic voice detection is off; the key-down sends
  activity start and the key-up sends activity end, so releasing the key ends the user's turn and
  not the session.
- It stays open while the key is held, while Polly is replying and while any tool call runs (a
  brain run is a tool call), then closes `idle_seconds` (20) after the last of those.
- Gemini Live is only the voice: it hears the user and speaks. Everything with content goes to
  Polly's brain on the user's harness through `ask_brain` (non-blocking: Polly keeps talking while
  it runs and its result is scheduled for when she is idle). The screen's text and the user's marks
  go to the brain, never into the voice session.
- A tool result with `image` bytes sends the picture into the session first, then the result.
- The transcript holds the user's words, Polly's words and step rows. Never audio, never images,
  never a tool result or an accessibility dump.

`Lifecycle` is the pure state machine; `CompanionLive` drives it with timers and a session."""

import asyncio
import contextlib
import inspect
import json
import logging
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from pathlib import Path
from typing import Any

from ..chief import settings_store
from ..chief.voice import LiveInterpreter, LiveSession, LiveTool, gemini_session
from .registry import ToolSpec

log = logging.getLogger("polly.companion.live")

PREFIX = "companion.live"
# Tools the model keeps talking through (D16): `ask_brain` runs the brain, for seconds to minutes.
# The others (closing a lesson, a guide's next step) answer at once.
NON_BLOCKING = frozenset({"ask_brain"})
# The lesson window's narration: one step's line, said word for word.
NARRATE_LIMIT = 700
NARRATE_NOTE = (
    "Read the next line aloud exactly as written, in your own voice, at a calm teaching pace. Say "
    "nothing before or after it, and call no tools:\n"
)
# How long a connect may take. Polly never retries in silence past this (Requirement 2.7).
CONNECT_TIMEOUT = 10.0
LINE_LIMIT = 2000
# How long the read at key-down may take. Past this Polly goes on without it (review-3, minor 6).
KEYDOWN_READ_SECONDS = 0.4
# A hold shorter than this much audio is a tap, not a question. Gemini Live refuses a manual
# activity with no audio in it ("No audio present in the turn", close 1007) and drops the session,
# so a tap is padded with silence, its reply is muted, and the page is told it heard nothing.
MIN_TURN_BYTES = 16000 * 2 * 3 // 10  # 0.3 s of 16 kHz PCM16
SILENCE = bytes(16000 * 2 // 5)  # 0.2 s
SYSTEM_PROMPT = (
    "You are Polly's voice. Polly is a small companion in the notch of the user's Mac; the user "
    "holds a key to talk and lets go when they are done. You only carry words: Polly's brain does "
    "all the thinking, looking, drawing and doing.\n"
    "- For anything with content (a question, an explanation, something on their screen, a task on "
    "the Mac, work for their office such as reporting a bug or getting someone on it), call "
    "ask_brain at once with what the user wants, close to their own words. Before it, say two to "
    "four words, like \"Let me look.\" or \"One sec, drawing it.\" Then wait.\n"
    "- Answer only greetings, thanks and small talk yourself, in one short sentence.\n"
    "- When ask_brain returns, say its answer as written, in a natural voice. When it says a "
    "lesson is on screen, say nothing: the lesson window asks you for each line itself.\n"
    "- When a message asks you to read a line aloud exactly, read just that line, word for word.\n"
    "- \"Close it\" or \"stop showing that\": explain_close or guide_clear. While Polly is guiding "
    "the user on screen, pass anything they say about it (next, done, go back, I can't find it, "
    "say that again, or a new request) to guide_next with their words, and say nothing yourself: "
    "the brain is still with them.\n"
    "- Never answer a question about the world, the screen or the Mac yourself, and never make up "
    "what the brain found.\n"
    "- Speak the language the user speaks."
)


class LiveUnavailable(Exception):
    """The session cannot start, in words the user can act on."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


class Lifecycle:
    """`closed` (no session), `open` (key held, Polly replying or a tool running) or `lingering`
    (nothing going on; the idle timer runs). Pure: no clock, no tasks."""

    def __init__(self) -> None:
        self.connected = False
        self.holding = False
        self.replying = False
        self.running = 0

    @property
    def state(self) -> str:
        if not self.connected:
            return "closed"
        return "open" if self.holding or self.replying or self.running else "lingering"

    def opened(self) -> None:
        self.connected = True

    def closed(self) -> None:
        self.connected = self.holding = self.replying = False
        self.running = 0

    def key_down(self) -> None:
        self.holding = True

    def key_up(self) -> None:
        # The user's turn is over; Polly's reply to it is due.
        if self.holding:
            self.holding = False
            self.replying = True

    def speaking(self) -> None:
        self.replying = True

    def turn_complete(self) -> None:
        self.replying = False

    def tool(self, started: bool) -> None:
        self.running = max(0, self.running + (1 if started else -1))

    def cancelled(self) -> None:
        self.replying = False


class Transcript:
    """The conversation as text lines in `companion/transcripts/`. Only these roles are ever
    written, so audio, images, tool results and screen dumps have no way in."""

    ROLES = ("user", "polly", "step")

    def __init__(self, folder: Path) -> None:
        self.path = folder / f"{time.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:6]}.jsonl"
        self._role = ""
        self._text = ""

    def add(self, role: str, text: str) -> None:
        if role not in self.ROLES or not text:
            return
        if role == self._role and role != "step":
            # Speech arrives in fragments; one turn is one line.
            self._text += text
            return
        self.flush()
        self._role, self._text = role, text

    def flush(self) -> None:
        text, role = self._text.strip(), self._role
        self._role = self._text = ""
        if not text:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps({"role": role, "text": text[:LINE_LIMIT]}, ensure_ascii=False)
        with self.path.open("a", encoding="utf-8", newline="\n") as f:
            f.write(line + "\n")


def _upper_types(schema: Any) -> Any:
    """Gemini names JSON schema types in capitals."""
    if isinstance(schema, dict):
        return {
            k: (v.upper() if k == "type" and isinstance(v, str) else _upper_types(v))
            for k, v in schema.items()
        }
    if isinstance(schema, list):
        return [_upper_types(v) for v in schema]
    return schema


def live_tools(specs: list[ToolSpec]) -> dict[str, LiveTool]:
    """The registry's `target == "live"` tools as `LiveTool`s."""

    def wrap(spec: ToolSpec) -> Callable[[dict], Awaitable[dict]]:
        async def handler(args: dict) -> dict:
            result = spec.handler(args)
            if inspect.isawaitable(result):
                result = await result
            return result if isinstance(result, dict) else {"result": result}

        return handler

    return {
        s.name: LiveTool(
            {
                "name": s.name,
                "description": s.description,
                "parameters": _upper_types(s.schema),
            },
            wrap(s),
            non_blocking=s.name in NON_BLOCKING,
        )
        for s in specs
        if s.target == "live"
    }


def describe_error(error: BaseException) -> tuple[str, str]:
    """A plain line for a failed connect or a dropped session."""
    if isinstance(error, LiveUnavailable):
        return error.code, error.message
    if isinstance(error, OSError | TimeoutError) or "onnect" in type(error).__name__:
        return "no_network", "Polly cannot reach Google. Check your internet connection."
    return "failed", f"Polly's voice stopped: {str(error)[:200] or type(error).__name__}"


@contextlib.asynccontextmanager
async def gemini_open(system: str, declarations: list[dict]) -> AsyncIterator[LiveSession]:
    """The real session: needs a key (or a Google Cloud sign-in), with manual activity."""
    if not settings_store.voice_settings().ready:
        raise LiveUnavailable("no_key", settings_store.not_ready_message())
    async with gemini_session(system, declarations, manual_activity=True) as live:
        yield live


LiveOpen = Callable[[str, list[dict]], AbstractAsyncContextManager[LiveSession]]


class CompanionLive:
    """One conversation, from the first key-down until the idle timer or the page closes it."""

    def __init__(
        self,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
        open_session: LiveOpen,
        tools: dict[str, LiveTool],
        idle_seconds: float = 20.0,
        reply_seconds: float = 45.0,
        transcripts: Path | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        system: str = SYSTEM_PROMPT,
        min_turn_bytes: int = MIN_TURN_BYTES,
    ) -> None:
        self.min_turn_bytes = min_turn_bytes
        self.lifecycle = Lifecycle()
        self.idle_seconds = idle_seconds
        # How long Polly may stay silent after a key-up (no audio, no text, no tool running).
        self.reply_seconds = reply_seconds
        self.transcript = Transcript(transcripts) if transcripts is not None else None
        self._sleep = sleep
        self._send_json = send_json
        self._send_bytes = send_bytes
        self._live: LiveSession | None = None
        self._session_task: asyncio.Task[None] | None = None
        self._timer: asyncio.Task[None] | None = None
        self._watchdog: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()
        # After Esc, Polly's speech is dropped until the next key-down.
        self._muted = False
        self._read: asyncio.Task[None] | None = None
        # Audio bytes sent in the hold that is on (a tap sends too little, see MIN_TURN_BYTES).
        self._heard = 0
        # The user's words of this turn (speech to text) and their marks, for the brain.
        self._words: list[str] = []
        self._ink = False
        # The lesson window's narration: the step being said, and audio of an older reply being
        # dropped until that reply ends (the user moved to another step, or muted the speaker).
        self._narrating: tuple[str, int] | None = None
        self._dropping = False
        # Called by Esc, to cancel a brain run (M6 sets it).
        self.on_cancel: Callable[[], Awaitable[None] | None] | None = None
        self.interpreter = LiveInterpreter(
            tools,
            system,
            open_session,
            self._json,
            self._bytes,
            prefix=PREFIX,
            on_event=self._on_event,
            on_tool=self._on_tool,
        )

    # --- what goes to the page ---------------------------------------------------------------

    async def _json(self, message: dict) -> None:
        if (self._muted or self._dropping) and message.get("type") == f"{PREFIX}.transcript":
            return
        # The interpreter says "listening" whenever the model's turn ends (that is when a Chief call
        # listens again). Here the key decides when Polly listens: after a reply she is idle, or
        # still working while a background tool (the brain, an explainer) runs.
        if (
            message.get("type") == f"{PREFIX}.state"
            and message.get("state") == "listening"
            and not self.lifecycle.holding
        ):
            message = {**message, "state": "working" if self.lifecycle.running else "idle"}
        if message.get("type") == f"{PREFIX}.transcript" and message.get("role") == "user":
            self._words.append(str(message.get("text") or ""))
        if self.transcript and message.get("type") == f"{PREFIX}.transcript":
            self.transcript.add(
                "user" if message.get("role") == "user" else "polly", message["text"]
            )
        await self._send_json(message)

    async def _bytes(self, data: bytes) -> None:
        if not self._muted and not self._dropping:
            await self._send_bytes(data)

    async def error(self, code: str, message: str) -> None:
        log.warning("companion live: %s: %s", code, message)
        await self._send_json({"type": f"{PREFIX}.error", "code": code, "message": message})

    async def step(self, text: str) -> None:
        """A step row (the brain's progress): shown in the notch and kept in the transcript."""
        if self.transcript:
            self.transcript.add("step", text)
        await self._send_json({"type": f"{PREFIX}.step", "text": text})

    # --- session events -----------------------------------------------------------------------

    def _on_event(self, event: dict) -> None:
        # Any sign of life from the model starts the silence count again.
        if self._watchdog is not None:
            self._watchdog.cancel()
            self._watchdog = None
        if event.get("audio") and not self._muted:
            self.lifecycle.speaking()
        if self._dropping and (event.get("interrupted") or event.get("turn_complete")):
            # The older reply ended: what comes next is the line asked for.
            self._dropping = False
        elif event.get("turn_complete") and self._narrating is not None:
            lesson_id, n = self._narrating
            self._narrating = None
            asyncio.ensure_future(self._send_json({"type": f"{PREFIX}.narrated", "id": lesson_id, "n": n}))
        if event.get("turn_complete"):
            self.lifecycle.turn_complete()
            if self.transcript:
                self.transcript.flush()
        self._sync()

    def _on_tool(self, name: str, started: bool) -> None:
        self.lifecycle.tool(started)
        self._sync()

    # --- the idle timer -----------------------------------------------------------------------

    def _sync(self) -> None:
        """The timer runs exactly while the conversation is lingering."""
        lingering = self.lifecycle.state == "lingering"
        if lingering and self._timer is None:
            self._timer = asyncio.create_task(self._linger())
        elif not lingering and self._timer is not None:
            self._timer.cancel()
            self._timer = None
        life = self.lifecycle
        waiting = life.connected and life.replying and not life.holding and not life.running
        if waiting and self._watchdog is None:
            self._watchdog = asyncio.create_task(self._silence())
        elif not waiting and self._watchdog is not None:
            self._watchdog.cancel()
            self._watchdog = None

    async def _silence(self) -> None:
        """The model never answered: say so and close, so the session does not stay open."""
        await self._sleep(self.reply_seconds)
        self._watchdog = None
        await self.error("no_answer", "Polly did not answer. Try again.")
        await self.close("no_answer")

    async def _linger(self) -> None:
        await self._sleep(self.idle_seconds)
        self._timer = None
        log.info("companion live: closed after %ss idle", self.idle_seconds)
        await self.close("idle")

    # --- the session --------------------------------------------------------------------------

    @property
    def state(self) -> str:
        return self.lifecycle.state

    async def _run_session(self, ready: asyncio.Future[None]) -> None:
        try:
            async with self.interpreter.open() as live:
                self._live = live
                self.lifecycle.opened()
                ready.set_result(None)
                await self.interpreter.pump(live)
        except Exception as error:  # noqa: BLE001
            if not ready.done():
                ready.set_exception(error)
            else:
                await self.error(*describe_error(error))
        finally:
            was_open = self._live is not None
            self._live = None
            self.lifecycle.closed()
            self._sync()
            if was_open:
                await self._send_json({"type": f"{PREFIX}.closed"})

    async def _connect(self) -> bool:
        async with self._lock:
            if self._live is not None:
                return True
            ready: asyncio.Future[None] = asyncio.get_running_loop().create_future()
            self._session_task = asyncio.create_task(self._run_session(ready))
            try:
                async with asyncio.timeout(CONNECT_TIMEOUT):
                    await ready
            except BaseException as error:
                self._session_task.cancel()
                if isinstance(error, asyncio.CancelledError):
                    raise
                await self.error(*describe_error(error))
                return False
            return True

    async def close(self, reason: str = "closed") -> None:
        if self._timer is not None and self._timer is not asyncio.current_task():
            self._timer.cancel()
        self._timer = None
        if self._watchdog is not None and self._watchdog is not asyncio.current_task():
            self._watchdog.cancel()
        self._watchdog = None
        task, self._session_task = self._session_task, None
        if task is not None and task is not asyncio.current_task():
            task.cancel()
            with contextlib.suppress(BaseException):
                await task
        self.lifecycle.closed()
        if self.transcript:
            self.transcript.flush()

    # --- from the page ------------------------------------------------------------------------

    async def key_down(self) -> None:
        if not await self._connect():
            return
        # A real user turn starts a new task: the stop, the limits and the taint start over. Only
        # here, never from a tool the model calls (a screen's text could ask for that).
        from . import computer as computer_mod

        computer_mod.computer.begin_task()
        self._muted = False
        self._heard = 0
        self._words = []
        self._ink = False
        self.lifecycle.key_down()
        self._sync()
        await self._activity(True)
        await self.interpreter.set_state("listening")
        self._read = asyncio.create_task(self._read_at_key_down())

    async def _read_at_key_down(self) -> None:
        """One capped `snapshot` from the app, kept for the brain's next ask (as untrusted text).
        It never goes into the voice session. No app, a slow app (over `KEYDOWN_READ_SECONDS`), or
        an empty or refused read: go on without it. The app applies the caps, the deny list,
        secure fields and private windows. Nothing is saved."""
        from . import brain, context, native, wiring
        from . import computer as computer_mod

        svc = wiring.service
        if svc is None or not svc.is_on or native.bridge is None:
            return
        try:
            async with asyncio.timeout(KEYDOWN_READ_SECONDS):
                ctx = await context.read_context(native.run_op, svc.settings, image="never")
                if ctx.empty:
                    context.forget()
                    return
                context.remember(ctx.text)
                if computer_mod.looks_injected(ctx.text):
                    computer_mod.computer.tainted = True
                if brain.current is not None:
                    brain.current.context = context.last_text
        except Exception:  # noqa: BLE001  (a timeout too)
            log.info("companion live: no read at key-down")

    async def audio(self, pcm: bytes) -> None:
        """Microphone audio. Dropped unless the key is held."""
        if self._read is not None:
            await asyncio.shield(self._read)  # takes at most `KEYDOWN_READ_SECONDS`
            self._read = None
        if self._live is not None and self.lifecycle.holding:
            self._heard += len(pcm)
            await self._live.send_audio(pcm)

    async def key_up(self, ink: bool = False) -> None:
        if self._live is None or not self.lifecycle.holding:
            return
        # The screen text read at key-down belongs inside this turn: wait for it (it is capped).
        if self._read is not None:
            with contextlib.suppress(BaseException):
                await asyncio.shield(self._read)
            self._read = None
        if self._heard < self.min_turn_bytes:
            await self._tap()
            return
        self.lifecycle.key_up()
        self._sync()
        # The marks are for the brain: its `look` shows the screen with them painted in.
        self._ink = ink
        await self._activity(False)

    def turn_words(self) -> str:
        """What the user said in this turn (speech to text), for the brain."""
        return " ".join(w.strip() for w in self._words if w.strip())

    def inked(self) -> bool:
        """The user drew on the screen during this turn."""
        return self._ink

    async def narrate(self, lesson_id: str, n: int, text: str) -> bool:
        """The lesson window asks Polly to say one step's line, word for word. A reply she is
        still giving stops being heard first. When the line is said the page gets
        `narrated {id, n}` (it moves on once her audio has played). False when no session could
        open (the page says nothing and lets the user go on by hand)."""
        line = " ".join(str(text).split())[:NARRATE_LIMIT]
        if not line or self.lifecycle.holding:
            return False
        if not await self._connect():
            return False
        send = getattr(self._live, "send_news", None)
        if send is None:
            return False
        if self.lifecycle.replying:
            self._dropping = True
        self._muted = False
        self._narrating = (lesson_id[:40], n)
        self.lifecycle.speaking()
        self._sync()
        await send(NARRATE_NOTE + line)
        return True

    async def hush(self) -> None:
        """The lesson's speaker was turned off: Polly stops being heard now. Nothing else stops
        (the brain's run, a guide); the next narrated line is heard again."""
        if self.lifecycle.replying:
            self._dropping = True
        self._narrating = None
        await self._send_json({"type": f"{PREFIX}.hushed"})

    async def _tap(self) -> None:
        """The keys were let go before Polly heard anything: close the activity with a little
        silence (an empty one would end the session) and say so, with no reply."""
        self._muted = True
        self.lifecycle.holding = False
        with contextlib.suppress(Exception):
            await self._live.send_audio(SILENCE)
        await self._activity(False)
        await self._send_json(
            {
                "type": f"{PREFIX}.error",
                "code": "no-audio",
                "message": "Polly didn't hear anything. Hold Control + Fn while you talk.",
            }
        )
        self._sync()

    async def cancel(self) -> None:
        """Esc: stop speaking and stop what is running. The session stays."""
        self._muted = True
        self.lifecycle.cancelled()
        if self.lifecycle.holding and self._live is not None:
            self.lifecycle.holding = False
            await self._activity(False)
        await self._send_json({"type": f"{PREFIX}.interrupted"})
        if self.on_cancel is not None:
            result = self.on_cancel()
            if inspect.isawaitable(result):
                await result
        self._sync()

    async def _activity(self, start: bool) -> None:
        send = getattr(self._live, "send_activity", None)
        if send is not None:
            await send(start)
