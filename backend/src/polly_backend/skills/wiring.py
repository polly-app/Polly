"""Puts skills into the app: routes, the `polly-skills` tool server for every agent (its calls let
through without the harness's own ask: reading is harmless and a new skill is asked on its card),
what each session is told, skill asks listed and answered with the others, and an agent's
skills and drafts dropped when it leaves."""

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
from .service import SkillService
from .store import SkillStore

service: SkillService | None = None


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.skills.mcp_server"],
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
    if mcp_server.SERVER_NAME not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind == "allow_once"), None) or next(
        (o for o in approval.options if o.kind.startswith("allow")), None
    )
    return allow.id if allow else None


def install(
    app: FastAPI, require_token: Callable[..., None], manager: AgentManager, token: str = ""
) -> SkillService:
    global service
    svc = service = SkillService(SkillStore(Path(manager.store.root)), manager)

    def is_staff(agent_id: str) -> bool:
        rt = manager.agents.get(agent_id)
        return rt is not None and rt.record.kind == "staff"

    app.include_router(routes.make_router(svc, require_token, is_staff))
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)
    manager.preamble_parts.append(svc.digest)
    manager.approval_sources.append(svc.pending)
    manager.approval_resolvers.append(svc.resolve)
    manager.removal_listeners.append(svc.forget_agent)
    return svc
