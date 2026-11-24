"""Puts `polly-ui` into the app: the tool server for every agent, its calls let through without an
ask, what each session is told about cards, its asks listed and answered with the others."""

import os
import sys
from collections.abc import Callable
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval
from . import cards, mcp_server, routes
from .service import UiService

service: UiService | None = None


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.ui.mcp_server"],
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
    """A card needs no ask: it only shows in the agent's own chat, as data, and an ask card is
    itself a question for the user."""
    if mcp_server.SERVER_NAME not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind == "allow_once"), None) or next(
        (o for o in approval.options if o.kind.startswith("allow")), None
    )
    return allow.id if allow else None


def install(
    app: FastAPI, require_token: Callable[..., None], manager: AgentManager, token: str = ""
) -> UiService:
    global service
    svc = service = UiService(manager)

    def record_of(agent_id: str) -> AgentRecord | None:
        rt = manager.agents.get(agent_id)
        return rt.record if rt is not None else None

    app.include_router(routes.make_router(svc, require_token, record_of))
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)
    manager.preamble_parts.append(lambda _record: cards.PREAMBLE)
    manager.approval_sources.append(svc.pending)
    manager.approval_resolvers.append(svc.resolve)
    manager.removal_listeners.append(svc.forget)
    return svc
