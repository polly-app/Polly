"""One ACP connection to one agent process.

Polly is the ACP *client* here: it spawns the harness command, calls `initialize`,
`session/new` and `session/prompt`, and receives the agent's `session/update` notifications
and `session/request_permission` requests. This file turns those into Polly's own items
(`Message`, `Activity`, `Approval`) and hands them to a `SessionSink`; it knows nothing about
routes, events or storage.
"""

import asyncio
import json
import os
from collections import deque
from pathlib import Path
from typing import Any, Protocol

import acp
from acp import schema

from .. import __version__
from ..harnesses import Harness, search_path
from .models import Activity, ActivityStatus, Approval, ApprovalOption, Message, new_id

DETAIL_LIMIT = 4000
START_TIMEOUT = 90.0


class SessionSink(Protocol):
    """Where a session reports what the agent does."""

    def message(self, message: Message) -> None: ...

    def activity(self, activity: Activity) -> None: ...

    async def approve(self, approval: Approval) -> str | None:
        """Waits for the user. Returns the chosen option id, or None when cancelled."""
        ...


class AgentError(Exception):
    """A failure with a line the user can read."""


_STATUS: dict[str, ActivityStatus] = {
    "pending": "pending",
    "in_progress": "running",
    "completed": "done",
    "failed": "failed",
}
# Tool kinds that change files: their locations are files the agent made or changed.
_WRITING_KINDS = {"edit", "delete", "move"}


def _text_of(content: Any) -> str:
    return getattr(content, "text", "") or ""


def _clip(text: str) -> str:
    return text if len(text) <= DETAIL_LIMIT else text[:DETAIL_LIMIT] + "\n…"


class AcpSession:
    """Start it, `prompt` it any number of times, `stop` it. Not safe for two prompts at once:
    the manager runs one turn at a time per agent."""

    def __init__(
        self, agent_id: str, harness: Harness, cwd: Path, sink: SessionSink, mcp_servers: list[Any] | None = None
    ) -> None:
        self.mcp_servers = mcp_servers or []
        self.agent_id = agent_id
        self.harness = harness
        self.cwd = cwd
        self.sink = sink
        self._conn: Any = None
        self._proc: asyncio.subprocess.Process | None = None
        self._session_id: str | None = None
        self._runner: asyncio.Task[None] | None = None
        self._stop = asyncio.Event()
        self._stderr: deque[str] = deque(maxlen=12)
        # The items being built from streamed chunks.
        self._message: Message | None = None
        self._thought: Activity | None = None
        self._tools: dict[str, Activity] = {}
        self._turn = 0
        self.prompts_sent = 0

    # --- Lifetime -----------------------------------------------------------------------------

    @property
    def alive(self) -> bool:
        return self._proc is not None and self._proc.returncode is None and self._session_id is not None

    async def start(self) -> None:
        ready: asyncio.Future[None] = asyncio.get_running_loop().create_future()
        self._runner = asyncio.create_task(self._run(ready))
        try:
            await asyncio.wait_for(asyncio.shield(ready), START_TIMEOUT)
        except TimeoutError:
            await self.stop()
            raise AgentError(f"{self.harness.name} took too long to start.") from None
        except BaseException:
            await self.stop()
            raise

    async def _run(self, ready: asyncio.Future[None]) -> None:
        """Owns the process for its whole life, so the transport is opened and closed in one task."""
        command, *args = self.harness.command
        env = {**os.environ, "PATH": search_path()}
        stderr_task: asyncio.Task[None] | None = None
        try:
            async with acp.spawn_agent_process(self, command, *args, env=env, cwd=self.cwd) as (conn, proc):
                self._conn, self._proc = conn, proc
                if proc.stderr is not None:
                    stderr_task = asyncio.create_task(self._read_stderr(proc.stderr))
                await conn.initialize(
                    protocol_version=acp.PROTOCOL_VERSION,
                    # No fs or terminal capability: the agent uses its own tools, and asks
                    # permission through `session/request_permission`.
                    client_capabilities=schema.ClientCapabilities(),
                    client_info=schema.Implementation(name="polly", title="Polly", version=__version__),
                )
                created = await conn.new_session(cwd=str(self.cwd), mcp_servers=list(self.mcp_servers))
                self._session_id = created.session_id
                if not ready.done():
                    ready.set_result(None)
                exited = asyncio.create_task(proc.wait())
                stopped = asyncio.create_task(self._stop.wait())
                await asyncio.wait({exited, stopped}, return_when=asyncio.FIRST_COMPLETED)
                exited.cancel()
                stopped.cancel()
        except FileNotFoundError:
            self._fail(ready, AgentError(f"Could not run `{command}`. Is {self.harness.name} installed?"))
        except Exception as e:  # noqa: BLE001
            self._fail(ready, self.explain(e))
        finally:
            self._session_id = None
            if stderr_task:
                stderr_task.cancel()

    def _fail(self, ready: asyncio.Future[None], error: Exception) -> None:
        if not ready.done():
            ready.set_exception(error)

    async def _read_stderr(self, stream: asyncio.StreamReader) -> None:
        # Drained so the pipe never fills; the tail explains a crash.
        while line := await stream.readline():
            self._stderr.append(line.decode("utf-8", "replace").rstrip())

    async def stop(self) -> None:
        self._stop.set()
        if self._runner:
            try:
                await asyncio.wait_for(self._runner, 6)
            except (TimeoutError, asyncio.CancelledError, Exception):  # noqa: BLE001
                self._runner.cancel()
        if self._proc and self._proc.returncode is None:
            self._proc.kill()

    def explain(self, error: Exception) -> AgentError:
        """Turns an agent failure into a line the user can act on."""
        if isinstance(error, AgentError):
            return error
        text = str(error) or type(error).__name__
        low = text.lower()
        if "auth" in low or "login" in low or "sign in" in low or "api key" in low:
            return AgentError(
                f"{self.harness.name} is not signed in. Run `{self.harness.requires}` in a terminal, "
                "sign in, then send the message again."
            )
        tail = self._stderr[-1] if self._stderr else ""
        return AgentError(f"{self.harness.name} failed: {text}" + (f" ({tail})" if tail and tail not in text else ""))

    # --- Turns --------------------------------------------------------------------------------

    async def prompt(self, text: str) -> str:
        """Runs one turn to the end. Returns ACP's stop reason (`end_turn`, `cancelled`, ...)."""
        if not self.alive or self._proc is None:
            raise AgentError(f"{self.harness.name} is not running.")
        self._turn += 1
        self.prompts_sent += 1
        call = asyncio.create_task(
            self._conn.prompt(session_id=self._session_id, prompt=[schema.TextContentBlock(type="text", text=text)])
        )
        exited = asyncio.create_task(self._proc.wait())
        try:
            await asyncio.wait({call, exited}, return_when=asyncio.FIRST_COMPLETED)
            if not call.done():
                call.cancel()
                raise AgentError(f"{self.harness.name} stopped unexpectedly.")
            return call.result().stop_reason
        except AgentError:
            raise
        except asyncio.CancelledError:
            call.cancel()
            raise
        except Exception as e:
            raise self.explain(e) from e
        finally:
            exited.cancel()
            self.finish_turn()

    async def cancel(self) -> None:
        if self.alive:
            await self._conn.cancel(session_id=self._session_id)

    def finish_turn(self) -> None:
        """Closes whatever was still streaming when the turn ended."""
        self._close_message()
        self._close_thought()
        for activity in self._tools.values():
            if activity.status in ("pending", "running"):
                activity.status = "failed"
                self.sink.activity(activity)
        self._tools.clear()

    # --- ACP client side: what the agent tells us ---------------------------------------------

    def on_connect(self, conn: Any) -> None:
        pass

    async def session_update(self, session_id: str, update: Any, **kwargs: Any) -> None:
        if isinstance(update, schema.AgentMessageChunk):
            self._close_thought()
            if self._message is None:
                self._message = Message(id=new_id("msg"), role="agent", text="", streaming=True)
            self._message.text += _text_of(update.content)
            self.sink.message(self._message)
        elif isinstance(update, schema.AgentThoughtChunk):
            self._close_message()
            if self._thought is None:
                self._thought = Activity(id=new_id("act"), kind="thought", title="Thinking")
            self._thought.detail = _clip(self._thought.detail + _text_of(update.content))
            self.sink.activity(self._thought)
        elif isinstance(update, (schema.ToolCallStart, schema.ToolCallProgress)):
            self._close_message()
            self._close_thought()
            self.sink.activity(self._tool(update))
        elif isinstance(update, schema.AgentPlanUpdate):
            entries = update.entries
            marks = {"completed": "[x]", "in_progress": "[~]", "pending": "[ ]"}
            done = bool(entries) and all(e.status == "completed" for e in entries)
            self.sink.activity(
                Activity(
                    id=f"plan-{self.agent_id}-{self._turn}",
                    kind="plan",
                    title="Plan",
                    status="done" if done else "running",
                    detail="\n".join(f"{marks.get(e.status, '[ ]')} {e.content}" for e in entries),
                )
            )
        # Everything else (commands, modes, usage) is not shown.

    def _tool(self, update: Any) -> Activity:
        activity = self._tools.get(update.tool_call_id)
        if activity is None:
            activity = Activity(id=f"tool-{update.tool_call_id}", kind="tool", title=update.title or "Working")
            self._tools[update.tool_call_id] = activity
        if update.title:
            activity.title = update.title
        if update.status:
            activity.status = _STATUS.get(update.status, activity.status)
        elif isinstance(update, schema.ToolCallStart):
            activity.status = "pending"
        files = list(activity.files)
        writes = (update.kind or "") in _WRITING_KINDS
        texts: list[str] = []
        for item in update.content or []:
            if isinstance(item, schema.FileEditToolCallContent):
                files.append(item.path)
            elif isinstance(item, schema.ContentToolCallContent):
                texts.append(_text_of(item.content))
        if writes:
            files += [loc.path for loc in update.locations or []]
        activity.files = list(dict.fromkeys(files))
        if texts:
            activity.detail = _clip("\n".join(t for t in texts if t))
        return activity

    def _close_message(self) -> None:
        if self._message is not None:
            self._message.streaming = False
            self.sink.message(self._message)
            self._message = None

    def _close_thought(self) -> None:
        if self._thought is not None:
            self._thought.status = "done"
            self.sink.activity(self._thought)
            self._thought = None

    async def request_permission(
        self, session_id: str, tool_call: Any, options: list[Any], **kwargs: Any
    ) -> schema.RequestPermissionResponse:
        self._close_message()
        self._close_thought()
        detail = ""
        if tool_call.raw_input is not None:
            try:
                detail = json.dumps(tool_call.raw_input, indent=2, default=str)
            except (TypeError, ValueError):
                detail = str(tool_call.raw_input)
        approval = Approval(
            id=new_id("apr"),
            agent_id=self.agent_id,
            title=tool_call.title or "The agent asks for permission",
            detail=_clip(detail),
            options=[ApprovalOption(id=o.option_id, label=o.name, kind=o.kind) for o in options],
        )
        chosen = await self.sink.approve(approval)
        if chosen is None:
            return schema.RequestPermissionResponse(outcome=schema.DeniedOutcome(outcome="cancelled"))
        return schema.RequestPermissionResponse(outcome=schema.AllowedOutcome(option_id=chosen, outcome="selected"))

    # The agent may send extension calls; they are not errors.
    async def ext_method(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        return {}

    async def ext_notification(self, method: str, params: dict[str, Any]) -> None:
        return None
