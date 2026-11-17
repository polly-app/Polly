"""A minimal ACP client that runs the Chief on a real harness, with the Chief's MCP tool
server attached. A stand-in for Stage 1's engine: just enough to prove the tools work end to
end. Delete with the rest of this package at merge; the real engine only has to pass
`chief_mcp_server(...)` as `mcp_servers` and the Chief's instructions.
"""

import asyncio
import contextlib
import logging
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

import acp
from acp import schema

from ... import harnesses
from ..contract import ApprovalOption
from .store import Turn

log = logging.getLogger("polly.chief.acp")

# Polly's own staff tools run without asking, except letting someone go.
_ASK_FIRST = ("remove_agent",)


def _describe(tool_call: Any) -> tuple[str, str]:
    title = getattr(tool_call, "title", None) or getattr(tool_call, "name", None) or "Use a tool"
    raw = getattr(tool_call, "raw_input", None)
    detail = ""
    if isinstance(raw, dict):
        detail = ", ".join(f"{k}: {v}" for k, v in raw.items())[:400]
    elif raw:
        detail = str(raw)[:400]
    return str(title), detail


class _Client(acp.Client):
    def __init__(self, session: "AcpChiefSession") -> None:
        self.session = session

    async def session_update(self, session_id: str, update: Any, **kwargs: Any) -> None:
        turn = self.session.turn
        if turn is None:
            return
        kind = getattr(update, "session_update", "")
        if kind == "agent_message_chunk":
            text = getattr(update.content, "text", "")
            if text:
                turn.chunk(text)
        elif kind == "tool_call":
            # Text after a tool call is a new message, so long turns read as steps.
            turn.end_message()
            turn.activity(_describe(update)[0])

    async def request_permission(
        self, session_id: str, tool_call: Any, options: list[Any], **kwargs: Any
    ) -> schema.RequestPermissionResponse:
        title, detail = _describe(tool_call)
        label = f"{title} {getattr(tool_call, 'name', '') or ''} {detail}"
        ours = "polly" in label.lower()
        allow = next((o for o in options if o.kind.startswith("allow")), None)
        if ours and allow and not any(word in label for word in _ASK_FIRST):
            return schema.RequestPermissionResponse(
                outcome=schema.AllowedOutcome(option_id=allow.option_id, outcome="selected")
            )
        turn = self.session.turn
        if turn is None:
            return schema.RequestPermissionResponse(
                outcome=schema.DeniedOutcome(outcome="cancelled")
            )
        decision = await turn.ask(
            title,
            detail,
            [
                ApprovalOption(
                    id=o.option_id,
                    label=o.name,
                    kind="allow" if o.kind.startswith("allow") else "deny",
                )
                for o in options
            ],
        )
        if decision.decision == "cancelled":
            return schema.RequestPermissionResponse(
                outcome=schema.DeniedOutcome(outcome="cancelled")
            )
        return schema.RequestPermissionResponse(
            outcome=schema.AllowedOutcome(option_id=decision.decision, outcome="selected")
        )


class AcpChiefSession:
    """One long-lived ACP session. `respond` is the Chief's responder in the fake store."""

    def __init__(
        self, command: list[str], mcp_server: Callable[[], dict], cwd: Path, instructions: str
    ) -> None:
        self.command = command
        self.mcp_server = mcp_server
        self.cwd = cwd
        self.instructions = instructions
        self.turn: Turn | None = None
        self._conn: Any = None
        self._session_id: str | None = None
        self._ready: asyncio.Future[None] | None = None
        self._stop = asyncio.Event()
        self._owner: asyncio.Task[None] | None = None
        self._briefed = False

    async def _own(self) -> None:
        """Holds the agent process open (entered and exited in this one task)."""
        assert self._ready is not None
        env = {**os.environ, "PATH": harnesses.search_path()}
        try:
            self.cwd.mkdir(parents=True, exist_ok=True)
            async with acp.spawn_agent_process(
                _Client(self), self.command[0], *self.command[1:], env=env, cwd=self.cwd
            ) as (conn, _process):
                await conn.initialize(
                    protocol_version=acp.PROTOCOL_VERSION,
                    client_info=schema.Implementation(name="polly", version="0.1.0"),
                )
                mcp = self.mcp_server()
                session = await conn.new_session(
                    cwd=str(self.cwd),
                    mcp_servers=[
                        schema.McpServerStdio(
                            name=mcp["name"],
                            command=mcp["command"],
                            args=mcp["args"],
                            env=[
                                schema.EnvVariable(name=k, value=v) for k, v in mcp["env"].items()
                            ],
                        )
                    ],
                )
                self._conn, self._session_id = conn, session.session_id
                self._ready.set_result(None)
                await self._stop.wait()
        except Exception as error:
            if not self._ready.done():
                self._ready.set_exception(error)
            else:
                log.exception("chief ACP session ended")
        finally:
            self._conn = self._session_id = None

    async def _ensure(self) -> None:
        if self._conn is not None:
            return
        self._ready = asyncio.get_running_loop().create_future()
        self._stop.clear()
        self._briefed = False
        self._owner = asyncio.create_task(self._own())
        await asyncio.wait_for(asyncio.shield(self._ready), timeout=120)

    async def respond(self, turn: Turn) -> None:
        turn.activity("Getting ready")
        await self._ensure()
        text = turn.text
        if not self._briefed:
            # ACP has no system prompt, so the standing instructions lead the first message.
            text = f"{self.instructions}\n---\nThe boss says:\n{turn.text}"
            self._briefed = True
        self.turn = turn
        turn.activity("Thinking")
        try:
            await self._conn.prompt(
                session_id=self._session_id,
                prompt=[schema.TextContentBlock(type="text", text=text)],
            )
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await self._conn.cancel(session_id=self._session_id)
            raise
        except acp.RequestError as error:
            # Most often the CLI is not signed in. Say so in words the user can act on.
            raise RuntimeError(
                f"the agent CLI could not answer ({error}). If it needs signing in, run "
                f"`{self.command[0] if self.command[0] != 'npx' else 'claude'}` once in a terminal."
            ) from error
        finally:
            self.turn = None

    async def close(self) -> None:
        self._stop.set()
        if self._owner:
            with contextlib.suppress(BaseException):
                await asyncio.wait_for(self._owner, timeout=5)
