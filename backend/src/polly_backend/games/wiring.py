"""Puts games into the app: the routes, the game sessions and their `polly-games` tool server.

Like meetings, this adds nothing to every agent's session (`manager.mcp_providers`): the
`polly-games` tool goes only to a game session, which gets no other area's tools. The games end
when the app stops (the app's lifespan is wrapped here, so `main.py` needs one install line)."""

import contextlib
import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from .. import harness_setup
from ..agents.manager import AgentManager, preamble_of
from ..agents.models import AgentRecord
from . import routes
from .service import GameService, Hooks
from .session import ChessSession
from .tools import SERVER_NAME

service: GameService | None = None


def mcp_config(game_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.games.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": base_url or os.environ.get("POLLY_BACKEND_URL", "")},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_GAME_ID", "value": game_id},
        ],
    }


def _stdio(config: dict) -> Any:
    return schema.McpServerStdio(
        name=config["name"],
        command=config["command"],
        args=config["args"],
        env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
    )


def auto_env(plan: harness_setup.Run) -> dict[str, str | None]:
    """The office's environment (its sign-in) without its model and effort: both stay Auto."""
    h = plan.harness
    drop = {h.model_env, h.effort.env if h.effort else ""} - {""}
    return {k: v for k, v in plan.env.items() if k not in drop}


def install(app: FastAPI, require_token: Callable[..., None], manager: AgentManager, token: str = "") -> GameService:
    global service

    def record_of(agent_id: str) -> AgentRecord | None:
        rt = manager.agents.get(agent_id)
        return rt.record if rt is not None else None

    def make_session(game_id: str, agent: AgentRecord, cwd: Path) -> ChessSession:
        plan = harness_setup.run()
        return ChessSession(
            agent.id, plan.harness, cwd, servers=[_stdio(mcp_config(game_id, token))], env=auto_env(plan)
        )

    def problem() -> str:
        setup = harness_setup.setup()
        return "" if setup.ready else setup.problem

    hooks = Hooks(
        agent=record_of,
        staff=manager.all,
        who=preamble_of,
        session=make_session,
        data_root=Path(manager.store.root),
        problem=problem,
    )
    svc = service = GameService(hooks)
    app.include_router(routes.make_router(svc, require_token))

    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(a: FastAPI):
        async with inner(a) as state:
            try:
                yield state
            finally:
                # Leave no game session behind.
                await svc.shutdown()

    app.router.lifespan_context = lifespan
    return svc
