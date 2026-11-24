"""The meeting session: a fresh ACP session of the host's agent for one meeting only, so the
agent's own chat and past turns never reach the room and its main chat stays as it was.

It runs on the office's harness with the office's model and effort (never the agent's own mode),
in an empty folder of the meeting's, with the `polly-meeting` tools and a limited `polly-apps`
(only the attached apps). No other area's tool servers are added: no spaces, teams, departments,
memory, computer or vault tools.

Asks are answered one at a time, in order. Permission asks are judged here (`judge`): the meeting's
own tools pass, reads pass inside what the host attached, and anything that changes something is
refused without asking anyone, unless the host allowed changes for this meeting: then the host is
asked, as outside meetings."""

import asyncio
import contextlib
import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from acp import schema

from ..agents.models import Activity, Approval, ConfigOption, Message
from ..agents.session import AcpSession, AgentError
from ..harnesses import Harness

log = logging.getLogger("polly.meetings")

MEETING_SERVER = "polly-meeting"
APPS_SERVER = "polly-apps"
# Tool kinds that only look.
READ_KINDS = {"read", "search", "think"}

Verdict = Literal["allow", "refuse", "ask"]


@dataclass(frozen=True)
class PermissionAsk:
    kind: str
    title: str
    # Files the step names (its locations, or paths in its input).
    paths: tuple[str, ...]
    # The step's input as text (for matching the tool server's name).
    raw: str = ""


def _inside(path: str, roots: list[Path]) -> bool:
    try:
        p = Path(path).expanduser().resolve()
    except (OSError, RuntimeError):
        return False
    return any(p == r or r in p.parents for r in roots)


def judge(ask: PermissionAsk, roots: list[Path], allow_changes: bool) -> Verdict:
    """What to do with one permission ask in a meeting. Pure."""
    label = f"{ask.title} {ask.raw}"
    if MEETING_SERVER in label or APPS_SERVER in label:
        # The meeting's own tools; the apps gate does its own checks (reads only, attached apps).
        return "allow"
    if ask.kind in READ_KINDS:
        if all(_inside(p, roots) for p in ask.paths):
            return "allow"
        return "refuse"
    return "ask" if allow_changes else "refuse"


def _paths(tool_call: Any, known: Activity | None) -> tuple[str, ...]:
    out: list[str] = [loc.path for loc in (getattr(tool_call, "locations", None) or []) if getattr(loc, "path", None)]
    raw = getattr(tool_call, "raw_input", None)
    if isinstance(raw, dict):
        for key in ("path", "file_path", "filePath", "notebook_path", "directory"):
            value = raw.get(key)
            if isinstance(value, str) and value:
                out.append(value)
    if not out and known is not None:
        out += known.files
    return tuple(dict.fromkeys(out))


class _MeetingAcp(AcpSession):
    """An ACP session whose permission asks are judged by the meeting first."""

    def __init__(self, *args: Any, judge_ask: Callable[[PermissionAsk], Verdict], **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.judge_ask = judge_ask

    async def request_permission(
        self, session_id: str, tool_call: Any, options: list[Any], **kwargs: Any
    ) -> schema.RequestPermissionResponse:
        known = self._tools.get(getattr(tool_call, "tool_call_id", "") or "")
        kind = getattr(tool_call, "kind", None) or (known.tool if known else "") or ""
        raw = getattr(tool_call, "raw_input", None)
        try:
            raw_text = json.dumps(raw, default=str) if raw is not None else ""
        except (TypeError, ValueError):
            raw_text = str(raw)
        ask = PermissionAsk(
            kind=str(kind),
            title=tool_call.title or (known.title if known else ""),
            paths=_paths(tool_call, known),
            raw=raw_text,
        )
        verdict = self.judge_ask(ask)
        if verdict == "ask":
            return await super().request_permission(session_id, tool_call, options, **kwargs)
        wanted = ("allow_once", "allow_always") if verdict == "allow" else ("reject_once", "reject_always")
        chosen = next((o for w in wanted for o in options if o.kind == w), None)
        if chosen is None:
            return schema.RequestPermissionResponse(outcome=schema.DeniedOutcome(outcome="cancelled"))
        return schema.RequestPermissionResponse(outcome=schema.AllowedOutcome(option_id=chosen.option_id, outcome="selected"))


class _Sink:
    """Collects one turn's answer; tool steps move the state words."""

    def __init__(self, owner: "MeetingSession") -> None:
        self.owner = owner
        self.parts: dict[str, str] = {}

    def message(self, message: Message) -> None:
        if message.role == "agent":
            self.parts[message.id] = message.text

    def activity(self, activity: Activity) -> None:
        if activity.kind == "tool" and activity.status == "running" and activity.tool in ("read", "search"):
            self.owner.words("Reading")
        elif activity.kind == "thought":
            self.owner.words("Thinking")

    def options(self, options: list[ConfigOption]) -> None:
        pass

    async def approve(self, approval: Approval) -> str | None:
        return await self.owner.approve(approval)

    def answer(self) -> str:
        return "\n\n".join(t.strip() for t in self.parts.values() if t.strip())


@dataclass
class Turn:
    ask_id: str
    prompt: Callable[[], str]
    # (mime type, base64) images after the text: a screen's still (meeting-notes).
    images: list[tuple[str, str]] | None = None
    # The state words while it runs ("Writing the notes"), instead of "Thinking".
    words: str = ""


class MeetingSession:
    """One meeting's session. `ask` queues a turn; `stop` ends it all."""

    def __init__(
        self,
        meeting_id: str,
        agent_id: str,
        harness: Harness,
        cwd: Path,
        *,
        servers: list[Any],
        env: dict[str, str | None],
        choices: dict[str, str],
        roots: Callable[[], list[Path]],
        allow_changes: Callable[[], bool],
        approve: Callable[[Approval], Awaitable[str | None]],
        words: Callable[[str, bool], None],
        answered: Callable[[str, str, bool], None],
        on_stop: Callable[[], None] = lambda: None,
    ) -> None:
        self.meeting_id = meeting_id
        self.agent_id = agent_id
        self.roots = roots
        self.allow_changes = allow_changes
        self._approve = approve
        self._words = words
        self._answered = answered
        self._on_stop = on_stop
        self.sink = _Sink(self)
        self.acp = _MeetingAcp(
            agent_id,
            harness,
            cwd,
            self.sink,
            mcp_servers=servers,
            wanted={},
            env=env,
            choices=choices,
            judge_ask=self._judge,
        )
        self.queue: asyncio.Queue[Turn] = asyncio.Queue()
        self.busy = False
        self.started = False
        self.stopped = False
        self._worker: asyncio.Task[None] | None = None
        self._starting: asyncio.Task[None] | None = None
        self.start_error = ""

    # --- What the session reports -----------------------------------------------------------

    def words(self, text: str, busy: bool = True) -> None:
        if not self.stopped:
            self._words(text, busy)

    def _judge(self, ask: PermissionAsk) -> Verdict:
        verdict = judge(ask, self.roots(), self.allow_changes())
        if verdict == "refuse":
            log.info("meeting %s: refused %s %s", self.meeting_id, ask.kind or "a step", ask.title)
        return verdict

    async def approve(self, approval: Approval) -> str | None:
        self.words("Waiting for the host")
        try:
            return await self._approve(approval)
        finally:
            self.words("Thinking")

    # --- Life -------------------------------------------------------------------------------

    def start(self) -> None:
        """Starts the session in the background, then the worker that answers asks in turn."""
        if self._starting is None:
            self._starting = asyncio.create_task(self._start())
            self._starting.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)

    async def _start(self) -> None:
        self.words("Getting ready")
        try:
            await self.acp.start()
        except AgentError as e:
            log.warning("meeting %s: the session did not start: %s", self.meeting_id, e)
            self.words("Could not start", False)
            self.start_error = str(e)
            return
        self.started = True
        self._worker = asyncio.create_task(self._work())
        if self.queue.empty():
            self.words("Ready", False)

    @property
    def can_image(self) -> bool:
        """Whether the harness takes images in a prompt (known once the session started)."""
        return self.started and self.acp.can_image

    def waiting(self) -> int:
        """Asks ahead of a new one: the running one and those in line."""
        return self.queue.qsize() + (1 if self.busy else 0)

    def ask(self, turn: Turn) -> int:
        """Queues an ask; returns its place in line (0: it starts now)."""
        place = self.waiting()
        self.queue.put_nowait(turn)
        return place

    async def _work(self) -> None:
        while not self.stopped:
            turn = await self.queue.get()
            self.busy = True
            self.sink.parts = {}
            first = self.acp.prompts_sent == 0
            self.words(turn.words or ("Reading the brief" if first else "Thinking"))
            ok = True
            try:
                await self.acp.prompt(turn.prompt(), turn.images)
                text = self.sink.answer() or "(No answer.)"
            except asyncio.CancelledError:
                raise
            except AgentError as e:
                ok = False
                text = f"I could not answer that: {e}"
            except Exception as e:
                log.exception("meeting %s: a turn failed", self.meeting_id)
                ok = False
                text = f"Something went wrong while answering: {e}"
            self.busy = False
            if not self.stopped:
                self._answered(turn.ask_id, text, ok)
                if self.queue.empty():
                    self.words("Ready", False)
                if not self.acp.alive:
                    # The harness stopped: start it again for the next ask.
                    with contextlib.suppress(Exception):
                        await self.acp.stop()
                    self.acp = _MeetingAcp(
                        self.agent_id, self.acp.harness, self.acp.cwd, self.sink,
                        mcp_servers=self.acp.mcp_servers, wanted={}, env=self.acp.extra_env,
                        choices=self.acp.choices, judge_ask=self._judge,
                    )  # fmt: skip
                    try:
                        await self.acp.start()
                    except AgentError:
                        self.words("Could not start", False)
                        return

    async def stop(self) -> None:
        if self.stopped:
            return
        self.stopped = True
        for task in (self._worker, self._starting):
            if task is not None and not task.done():
                task.cancel()
        with contextlib.suppress(Exception):
            await self.acp.cancel()
        with contextlib.suppress(Exception):
            await self.acp.stop()
        self._on_stop()
