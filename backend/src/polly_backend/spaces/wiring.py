"""Puts spaces into the app: routes, the `polly-spaces` tool server for every agent, what each
session is told about spaces, its calls let through without an ask, and an agent's spaces removed
with it."""

import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval
from . import mcp_server, routes
from .models import SpaceMeta
from .service import SpaceService
from .store import SpaceStore
from .tools import preamble

service: SpaceService | None = None

# Team ids are `team-<hex>` (teams/models.py); departments' are not.
TEAM_PREFIX = "team-"


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.spaces.mcp_server"],
        "env": [
            {
                "name": "POLLY_BACKEND_URL",
                "value": base_url or os.environ.get("POLLY_BACKEND_URL", ""),
            },
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_AGENT_ID", "value": agent_id},
        ],
    }


def _tool_servers(record: AgentRecord, token: str) -> list[Any]:
    config = mcp_config(record.id, token)
    return [
        schema.McpServerStdio(
            name=config["name"],
            command=config["command"],
            args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )
    ]


def _auto_approve(record: AgentRecord, approval: Approval) -> str | None:
    """A space needs no ask: it is the agent's own page (or its team's), the user sees every
    change in the chat, and the page cannot reach anything outside its frame."""
    label = f"{approval.title} {approval.detail}"
    if mcp_server.SERVER_NAME not in label:
        return None
    allow = next((o for o in approval.options if o.kind == "allow_once"), None) or next(
        (o for o in approval.options if o.kind.startswith("allow")), None
    )
    return allow.id if allow else None


def install(
    app: FastAPI,
    require_token: Callable[..., None],
    manager: AgentManager,
    token: str = "",
    departments: Any = None,
) -> SpaceService:
    """`departments` is the department service, when there is one: a removed department's
    shared spaces go with it."""
    global service
    svc = service = SpaceService(SpaceStore(Path(manager.store.root)), manager.hub.publish)

    def record_of(agent_id: str) -> AgentRecord | None:
        rt = manager.agents.get(agent_id)
        return rt.record if rt is not None else None

    app.include_router(routes.make_router(svc, require_token, record_of))
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)
    manager.preamble_parts.append(preamble)
    manager.removal_listeners.append(svc.remove_owner)
    if departments is not None:
        departments.removal_listeners.append(svc.remove_owner)
    svc.prune(lambda meta: _owner_here(manager, meta))
    return svc


def _owner_here(manager: AgentManager, meta: SpaceMeta) -> bool:
    """Whether a space's owner (`owner_id`, not the space's id) is still in the office when the
    backend starts. A team's spaces stay while the team does (teams are saved); a department's go
    only when the department is removed. With no agents loaded at all nothing is judged gone, so a
    store that failed to load cannot take every space with it."""
    if meta.kind == "agent":
        return not manager.agents or meta.owner_id in manager.agents
    if meta.owner_id.startswith(TEAM_PREFIX):
        from ..teams import wiring as teams

        return teams.service is None or meta.owner_id in teams.service.teams
    return True
