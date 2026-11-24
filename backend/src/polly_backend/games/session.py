"""The game session: a fresh ACP session of the agent for one chess game, so nothing of the game
reaches the agent's own chat and its work chat stays as it was.

It runs on the office's harness with model and effort left on Auto (neither the office's nor the
agent's own choices are applied), in an empty folder of the game's, with only the `polly-games`
tool server. Permission asks for `polly-games` pass; everything else is refused without asking
anyone. What the agent writes is dropped: the move comes through the tool."""

import contextlib
import json
import logging
from pathlib import Path
from typing import Any, Protocol

from acp import schema

from ..agents.models import Activity, Approval, ConfigOption, Message
from ..agents.session import AcpSession
from ..harnesses import Harness
from .tools import SERVER_NAME

log = logging.getLogger("polly.games")


class Session(Protocol):
    """What the service needs of a game session (tests use a fake)."""

    @property
    def fresh(self) -> bool:
        """True until the first prompt of the running harness process (it needs the intro)."""
        ...

    async def start(self) -> None: ...

    async def prompt(self, text: str) -> None: ...

    async def cancel(self) -> None: ...

    async def stop(self) -> None: ...


def allowed(title: str, raw: str) -> bool:
    """Whether a permission ask is for the game's own tool server. Pure."""
    return SERVER_NAME in f"{title} {raw}"


class _Quiet:
    """A sink that keeps nothing: the game is never written to the agent's transcript."""

    def message(self, message: Message) -> None:
        pass

    def activity(self, activity: Activity) -> None:
        pass

    def options(self, options: list[ConfigOption]) -> None:
        pass

    async def approve(self, approval: Approval) -> str | None:
        return None


class _GameAcp(AcpSession):
    """An ACP session that answers permission asks itself: `polly-games` only."""

    async def request_permission(
        self, session_id: str, tool_call: Any, options: list[Any], **kwargs: Any
    ) -> schema.RequestPermissionResponse:
        raw = getattr(tool_call, "raw_input", None)
        try:
            raw_text = json.dumps(raw, default=str) if raw is not None else ""
        except (TypeError, ValueError):
            raw_text = str(raw)
        ok = allowed(getattr(tool_call, "title", "") or "", raw_text)
        if not ok:
            log.info("game session: refused %s", getattr(tool_call, "title", "") or "a step")
        wanted = ("allow_once", "allow_always") if ok else ("reject_once", "reject_always")
        chosen = next((o for w in wanted for o in options if o.kind == w), None)
        if chosen is None:
            return schema.RequestPermissionResponse(outcome=schema.DeniedOutcome(outcome="cancelled"))
        return schema.RequestPermissionResponse(
            outcome=schema.AllowedOutcome(option_id=chosen.option_id, outcome="selected")
        )


class ChessSession:
    """One game's ACP session. Started again for the next prompt if the harness stopped."""

    def __init__(
        self,
        agent_id: str,
        harness: Harness,
        cwd: Path,
        *,
        servers: list[Any],
        env: dict[str, str | None],
    ) -> None:
        self.agent_id = agent_id
        self.harness = harness
        self.cwd = cwd
        self.servers = servers
        self.env = env
        self.acp = self._new()

    def _new(self) -> _GameAcp:
        # No `wanted` and no `choices`: model and effort stay on the harness's Auto.
        return _GameAcp(
            self.agent_id, self.harness, self.cwd, _Quiet(),
            mcp_servers=self.servers, wanted={}, env=self.env, choices={},
        )  # fmt: skip

    @property
    def fresh(self) -> bool:
        return self.acp.prompts_sent == 0

    async def start(self) -> None:
        await self.acp.start()

    async def prompt(self, text: str) -> None:
        if not self.acp.alive:
            with contextlib.suppress(Exception):
                await self.acp.stop()
            self.acp = self._new()
            await self.acp.start()
        await self.acp.prompt(text)

    async def cancel(self) -> None:
        with contextlib.suppress(Exception):
            await self.acp.cancel()

    async def stop(self) -> None:
        with contextlib.suppress(Exception):
            await self.acp.cancel()
        with contextlib.suppress(Exception):
            await self.acp.stop()
