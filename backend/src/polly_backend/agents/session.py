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
from .models import (
    Activity,
    ActivityStatus,
    Approval,
    ApprovalOption,
    ConfigChoice,
    ConfigOption,
    Message,
    new_id,
)

DETAIL_LIMIT = 4000
START_TIMEOUT = 90.0
# A harness with session modes but no "mode" config option gets this one, set through `session/set_mode`.
MODE_OPTION = "__mode"


class SessionSink(Protocol):
    """Where a session reports what the agent does."""

    def message(self, message: Message) -> None: ...

    def activity(self, activity: Activity) -> None: ...

    async def approve(self, approval: Approval) -> str | None:
        """Waits for the user. Returns the chosen option id, or None when cancelled."""
        ...

    def options(self, options: list[ConfigOption]) -> None:
        """The session's settings changed (read at start, set by the user, or changed by the agent)."""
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


# What a step is called when the harness gives it no title of its own.
_KIND_TITLE = {
    "read": "Read a file",
    "edit": "Edited a file",
    "delete": "Deleted a file",
    "move": "Moved a file",
    "search": "Searched",
    "execute": "Ran a command",
    "think": "Thought it through",
    "fetch": "Looked something up",
    "switch_mode": "Switched mode",
}


def _text_of(content: Any) -> str:
    """The words of an ACP content block: text as it is, a linked resource as a Markdown link, an
    embedded text resource as its text. Images and audio say nothing in a chat line."""
    text = getattr(content, "text", None)
    if isinstance(text, str):
        return text
    uri = getattr(content, "uri", None)
    if isinstance(uri, str) and uri:
        name = getattr(content, "title", None) or getattr(content, "name", None) or uri
        return f"[{name}]({uri})"
    inner = getattr(content, "resource", None)
    if inner is not None:
        return getattr(inner, "text", "") or ""
    return ""


def _unfence(text: str) -> str:
    """A tool's output without the Markdown code fence some adapters wrap it in (the chat shows
    step details as plain text)."""
    lines = text.strip().splitlines()
    if len(lines) >= 2 and lines[0].startswith("```") and lines[-1].strip() == "```":
        return "\n".join(lines[1:-1])
    return text


def _raw_text(raw: Any) -> str:
    """A tool's raw output when it sent no content: a string, or the usual fields of an object."""
    if raw is None:
        return ""
    if isinstance(raw, str):
        return raw
    if isinstance(raw, dict):
        for key in ("output", "stdout", "aggregated_output", "formatted_output", "result", "content", "error", "stderr"):
            value = raw.get(key)
            if isinstance(value, str) and value.strip():
                return value
        return ""
    if isinstance(raw, list):
        return "\n".join(t for t in (_raw_text(x) for x in raw) if t)
    return ""


def _command_of(raw: Any) -> str:
    """The command a shell step ran, from its raw input, when the harness says."""
    if not isinstance(raw, dict):
        return ""
    command = raw.get("command") or raw.get("cmd")
    if isinstance(command, list):
        command = " ".join(str(c) for c in command)
    return command.strip() if isinstance(command, str) else ""


def _lines(text: str | None) -> int:
    return len(text.splitlines()) if text else 0


def _clip(text: str) -> str:
    return text if len(text) <= DETAIL_LIMIT else text[:DETAIL_LIMIT] + "\n…"


def _read_options(config_options: Any, modes: Any) -> list[ConfigOption]:
    """ACP's session config options as Polly's, plus the session modes as one more option when
    the harness offers modes but no mode option of its own."""
    out: list[ConfigOption] = []
    for raw in config_options or []:
        if getattr(raw, "type", "select") == "boolean":
            out.append(
                ConfigOption(
                    id=raw.id, name=raw.name, description=raw.description or "", category=raw.category or "", kind="boolean", value=bool(raw.current_value)
                )
            )
            continue
        choices: list[ConfigChoice] = []
        for item in raw.options or []:
            if hasattr(item, "group"):
                choices += [ConfigChoice(value=o.value, name=o.name, description=o.description or "", group=item.name) for o in item.options]
            else:
                choices.append(ConfigChoice(value=item.value, name=item.name, description=item.description or ""))
        out.append(
            ConfigOption(id=raw.id, name=raw.name, description=raw.description or "", category=raw.category or "", value=str(raw.current_value), choices=choices)
        )
    if modes is not None and modes.available_modes and not any(o.category == "mode" for o in out):
        out.append(
            ConfigOption(
                id=MODE_OPTION,
                name="Mode",
                category="mode",
                value=modes.current_mode_id,
                choices=[ConfigChoice(value=m.id, name=m.name, description=m.description or "") for m in modes.available_modes],
            )
        )
    return out


class AcpSession:
    """Start it, `prompt` it any number of times, `stop` it. Not safe for two prompts at once:
    the manager runs one turn at a time per agent."""

    def __init__(
        self,
        agent_id: str,
        harness: Harness,
        cwd: Path,
        sink: SessionSink,
        mcp_servers: list[Any] | None = None,
        wanted: dict[str, str | bool] | None = None,
        env: dict[str, str | None] | None = None,
        choices: dict[str, str] | None = None,
        stamp: str = "",
    ) -> None:
        self.mcp_servers = mcp_servers or []
        # The user's saved choices for this agent, by option id, applied once the session exists.
        self.wanted = dict(wanted or {})
        # The office's choices by setting category (`model`, `thought_level`); they win over the
        # agent's own for those categories. See `harness_setup.run`.
        self.choices = dict(choices or {})
        # Extra environment for the harness; None removes a variable.
        self.extra_env = dict(env or {})
        # The office setup this session started under (`harness_setup.Run.stamp`).
        self.stamp = stamp
        # The answer style the agent was last told (`answers.stamp`), "" before its first prompt.
        self.answer_stamp = ""
        # The session's settings as the harness reports them.
        self.options: list[ConfigOption] = []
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
        self._commands: dict[str, str] = {}
        self._turn = 0
        self.prompts_sent = 0
        # Whether the agent takes images in a prompt (from its initialize answer).
        self.can_image = False
        # Messages and steps this turn, so a turn that ends with nothing to show can say so.
        self.turn_output = 0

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
        for name, value in self.extra_env.items():
            if value is None:
                env.pop(name, None)
            else:
                env[name] = value
        stderr_task: asyncio.Task[None] | None = None
        try:
            async with acp.spawn_agent_process(self, command, *args, env=env, cwd=self.cwd) as (conn, proc):
                self._conn, self._proc = conn, proc
                if proc.stderr is not None:
                    stderr_task = asyncio.create_task(self._read_stderr(proc.stderr))
                init = await conn.initialize(
                    protocol_version=acp.PROTOCOL_VERSION,
                    # No fs or terminal capability: the agent uses its own tools, and asks
                    # permission through `session/request_permission`.
                    client_capabilities=schema.ClientCapabilities(),
                    client_info=schema.Implementation(name="polly", title="Polly", version=__version__),
                )
                # What the agent takes in a prompt besides text (meeting-notes: a screen's still).
                caps = getattr(getattr(init, "agent_capabilities", None), "prompt_capabilities", None)
                self.can_image = bool(getattr(caps, "image", False))
                created = await conn.new_session(cwd=str(self.cwd), mcp_servers=list(self.mcp_servers))
                self._session_id = created.session_id
                self.options = _read_options(created.config_options, created.modes)
                await self._apply_wanted()
                self._report_options()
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

    # --- Settings: model, reasoning level, mode -----------------------------------------------

    async def _apply_wanted(self) -> None:
        """Puts back the user's choices: the agent's own, then the office's model and effort. A
        choice the harness no longer offers is skipped."""
        # Model and effort are the office's (one setup for every agent), whatever it chose.
        owned = {"model", "thought_level"}
        for option_id, value in self.wanted.items():
            option = next((o for o in self.options if o.id == option_id), None)
            if option is None or option.value == value or option.category in owned:
                continue
            if option.kind == "select" and not any(c.value == value for c in option.choices):
                continue
            try:
                await self._set(option, value)
            except Exception:  # noqa: BLE001, S112 - an option the agent refuses is left as it is
                continue
        for category, value in self.choices.items():
            option = next((o for o in self.options if o.category == category and o.kind == "select"), None)
            if option is None or option.value == value:
                continue
            if option.kind == "select" and not any(c.value == value for c in option.choices):
                continue
            try:
                await self._set(option, value)
            except Exception:  # noqa: BLE001, S112 - an option the agent refuses is left as it is
                continue

    async def set_option(self, option_id: str, value: str | bool) -> list[ConfigOption]:
        """Changes one setting in the running session. Raises `AgentError` with a readable line."""
        if not self.alive:
            raise AgentError(f"{self.harness.name} is not running.")
        option = next((o for o in self.options if o.id == option_id), None)
        if option is None:
            raise AgentError(f"{self.harness.name} has no setting {option_id!r}.")
        if option.kind == "select" and not any(c.value == value for c in option.choices):
            raise AgentError(f"{option.name} cannot be {value!r}.")
        try:
            await self._set(option, value)
        except Exception as e:
            raise self.explain(e) from e
        self.wanted[option_id] = value
        self._report_options()
        return self.options

    async def _set(self, option: ConfigOption, value: str | bool) -> None:
        if option.id == MODE_OPTION:
            await self._conn.set_session_mode(session_id=self._session_id, mode_id=str(value))
            option.value = str(value)
            return
        answer = await self._conn.set_config_option(config_id=option.id, session_id=self._session_id, value=value)
        fresh = getattr(answer, "config_options", None)
        if fresh:
            mode = next((o for o in self.options if o.id == MODE_OPTION), None)
            self.options = _read_options(fresh, None) + ([mode] if mode else [])
        else:
            option.value = value

    def _report_options(self) -> None:
        report = getattr(self.sink, "options", None)
        if report is not None:
            report(list(self.options))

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

    async def prompt(self, text: str, images: list[tuple[str, str]] | None = None) -> str:
        """Runs one turn to the end. Returns ACP's stop reason (`end_turn`, `cancelled`, ...).
        `images` are (mime type, base64 data), sent after the text when the agent takes images."""
        if not self.alive or self._proc is None:
            raise AgentError(f"{self.harness.name} is not running.")
        self._turn += 1
        self.prompts_sent += 1
        self.turn_output = 0
        call = asyncio.create_task(
            self._conn.prompt(
                session_id=self._session_id,
                prompt=[
                    schema.TextContentBlock(type="text", text=text),
                    *(schema.ImageContentBlock(type="image", mime_type=m, data=d) for m, d in images or []),
                ],
            )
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
        self._commands.clear()

    # --- ACP client side: what the agent tells us ---------------------------------------------

    def on_connect(self, conn: Any) -> None:
        pass

    async def session_update(self, session_id: str, update: Any, **kwargs: Any) -> None:
        if isinstance(update, schema.AgentMessageChunk):
            piece = _text_of(update.content)
            if not piece:
                return
            self._close_thought()
            if self._message is None:
                self._message = Message(id=new_id("msg"), role="agent", text="", streaming=True)
            self._message.text += piece
            self.turn_output += 1
            self.sink.message(self._message)
        elif isinstance(update, schema.AgentThoughtChunk):
            if not _text_of(update.content):
                return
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
        elif isinstance(update, schema.ConfigOptionUpdate):
            mode = next((o for o in self.options if o.id == MODE_OPTION), None)
            self.options = _read_options(update.config_options, None) + ([mode] if mode else [])
            self._report_options()
        elif isinstance(update, schema.CurrentModeUpdate):
            mode = next((o for o in self.options if o.id == MODE_OPTION), None)
            if mode is not None:
                mode.value = update.current_mode_id
                self._report_options()
        # Everything else (commands, usage) is not shown.

    def _tool(self, update: Any) -> Activity:
        activity = self._tools.get(update.tool_call_id)
        kind = update.kind or (activity.tool if activity else "") or ""
        # The title the harness gives, else the tool's own name (OpenCode 2), else its kind.
        named = update.title or getattr(update, "name", None) or ""
        if activity is None:
            activity = Activity(
                id=f"tool-{update.tool_call_id}",
                kind="tool",
                title=named or _KIND_TITLE.get(kind, "Working"),
                tool=kind,
            )
            self._tools[update.tool_call_id] = activity
        if named:
            activity.title = named
        elif activity.title in ("Working", *_KIND_TITLE.values()) and kind in _KIND_TITLE:
            activity.title = _KIND_TITLE[kind]
        activity.tool = kind
        if update.status:
            activity.status = _STATUS.get(update.status, activity.status)
        elif isinstance(update, schema.ToolCallStart):
            activity.status = "pending"
        files = list(activity.files)
        writes = kind in _WRITING_KINDS
        texts: list[str] = []
        for item in update.content or []:
            if isinstance(item, schema.FileEditToolCallContent):
                files.append(item.path)
                added, removed = _lines(item.new_text), _lines(item.old_text)
                texts.append(f"{item.path}: +{added} −{removed} lines" if item.old_text else f"{item.path}: new, {added} lines")
            elif isinstance(item, schema.ContentToolCallContent):
                texts.append(_unfence(_text_of(item.content)))
        if writes:
            files += [loc.path for loc in update.locations or []]
        activity.files = list(dict.fromkeys(files))
        texts = [t for t in texts if t]
        if not texts:
            out = _raw_text(getattr(update, "raw_output", None))
            if out:
                texts.append(out)
        # A shell step leads with its command; the raw input comes with the start only.
        command = _command_of(getattr(update, "raw_input", None)) if kind == "execute" else ""
        if command:
            self._commands[update.tool_call_id] = command
        command = self._commands.get(update.tool_call_id, "")
        if texts:
            activity.detail = _clip("\n".join([f"$ {command}", *texts] if command else texts))
        elif command and not activity.detail:
            activity.detail = f"$ {command}"
        self.turn_output += 1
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
