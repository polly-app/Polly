"""Puts the team feature into the FastAPI app. `main.py` calls `install` once; nothing else in
the app knows about teams.

Team agents are ordinary agents of the engine. This module gives each one the `polly-team`
tool server, lets those tools run without asking, keeps teams in `teams.json` so they outlive a
restart, and runs the team routines beside the app."""

import asyncio
import contextlib
import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from .. import harnesses
from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval
from . import router
from .engine import EngineGateway
from .gateway import AgentGateway
from .service import TeamError, TeamService
from .store import TeamStore

service: TeamService | None = None
_state: dict = {"token": ""}


def install(
    app: FastAPI,
    require_token: Callable,
    manager: AgentManager | None = None,
    hub: Any = None,
    token: str = "",
    gateway: AgentGateway | None = None,
    store: TeamStore | None = None,
) -> TeamService:
    """With a `manager`, teams run on the agent engine and are saved in its data folder. Tests
    pass their own `gateway` and `hub` instead."""
    global service
    _state["token"] = token
    if manager is not None:
        gateway = EngineGateway(manager)
        hub = manager.hub
        store = store or TeamStore(Path(manager.store.root))
    assert gateway is not None and hub is not None
    service = TeamService(
        gateway,
        hub,
        default_harness=harnesses.default_id(),
        studios=EngineStudios(),
        store=store,
    )
    svc = service
    if manager is not None:
        # An agent of a team that is gone (a team from before teams were saved) goes too. A
        # department's residents carry its id as `teamId`, and departments are saved.
        for record in manager.all():
            if (
                record.team_id is not None
                and record.department_id is None
                and record.team_id not in svc.teams
            ):
                manager.discard(record.id)
    app.include_router(router.make_router(service, require_token))
    if manager is not None:
        manager.mcp_providers.append(lambda record: _tool_servers(svc, record))
        manager.auto_approvers.append(lambda record, approval: _auto_approve(svc, record, approval))
        manager.removal_guards.append(lambda record: _keep_on_team(svc, record))

        inner = app.router.lifespan_context

        @contextlib.asynccontextmanager
        async def lifespan(scope_app: FastAPI):
            async with inner(scope_app):
                task = asyncio.create_task(svc.run_forever())
                try:
                    yield
                finally:
                    task.cancel()
                    await svc.close()

        app.router.lifespan_context = lifespan
    return service


class EngineStudios:
    """The office's studios (the departments feature), found when a team needs one: the
    departments install after the teams."""

    @staticmethod
    def _service() -> Any:
        from ..departments import wiring as departments

        return departments.service

    def studio_name(self, kind_id: str) -> str | None:
        svc = self._service()
        return svc.studio_name(kind_id) if svc else None

    def know_how(self, kind_id: str) -> str:
        svc = self._service()
        return svc.know_how(kind_id) if svc else ""

    def seat(self, kind_id: str, agent_id: str, name: str, title: str, team_id: str) -> None:
        svc = self._service()
        if svc is None:
            raise TeamError("The studios are not running.")
        try:
            svc.seat_team_member(kind_id, agent_id, name, title, team_id)
        except Exception as e:
            raise TeamError(f"{name} could not join the studio: {e}") from e


def _tool_servers(svc: TeamService, record: AgentRecord) -> list[Any]:
    if svc.team_of(record.id) is None:
        return []
    config = mcp_config(record.id, _state["token"])
    return [
        schema.McpServerStdio(
            name=config["name"],
            command=config["command"],
            args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )
    ]


def _auto_approve(svc: TeamService, record: AgentRecord, approval: Approval) -> str | None:
    """A team agent's own team tools (post in the chat, report to the Chief) run without asking."""
    if svc.team_of(record.id) is None or "polly-team" not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


def _keep_on_team(svc: TeamService, record: AgentRecord) -> str | None:
    if svc.team_of(record.id) is None:
        return None
    return "This agent is on a team. Dismiss the team instead."


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    """The MCP server entry for one agent, in the shape ACP `session/new` takes in
    `mcpServers` (a stdio server: name, command, args, env)."""
    url = base_url or os.environ.get("POLLY_BACKEND_URL", "")
    return {
        "name": "polly-team",
        "command": sys.executable,
        "args": ["-m", "polly_backend.teams.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": url},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_AGENT_ID", "value": agent_id},
        ],
    }
