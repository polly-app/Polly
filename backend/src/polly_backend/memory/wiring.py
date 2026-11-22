"""Puts memory into the app: routes, the `polly-memory` tool server for every agent, the digest at
the start of each session, an office log of hires, and an agent's memory removed with it."""

import asyncio
import contextlib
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
from .models import OFFICE
from .service import MemoryService
from .store import MemoryStore

service: MemoryService | None = None


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.memory.mcp_server"],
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
    """An agent's own memory needs no ask: it is Polly's notebook for the agent, and the user
    sees and edits every entry on the profile page."""
    label = f"{approval.title} {approval.detail}"
    if mcp_server.SERVER_NAME not in label:
        return None
    allow = next((o for o in approval.options if o.kind == "allow_once"), None) or next(
        (o for o in approval.options if o.kind.startswith("allow")), None
    )
    return allow.id if allow else None


async def _office_log(manager: AgentManager, svc: MemoryService) -> None:
    """Writes hires and departures to the office log, so every agent knows who is in the office."""
    queue = manager.hub.subscribe()
    names: dict[str, str] = {r.id: r.name for r in manager.all()}
    try:
        while True:
            event = await queue.get()
            kind = event.get("type")
            if kind == "agent.created":
                agent = event.get("agent") or {}
                who = agent.get("name", "Someone")
                title = agent.get("title") or ""
                names[agent.get("id", "")] = who
                svc.journal(
                    OFFICE,
                    f"{who}{', the ' + title + ',' if title else ''} joined the office.",
                    by="",
                    quiet=True,
                )
            elif kind == "agent.removed":
                agent_id = event.get("agentId") or event.get("id") or ""
                svc.journal(
                    OFFICE, f"{names.pop(agent_id, 'An agent')} left the office.", by="", quiet=True
                )
    finally:
        manager.hub.unsubscribe(queue)


def install(
    app: FastAPI, require_token: Callable[..., None], manager: AgentManager, token: str = ""
) -> MemoryService:
    global service
    svc = service = MemoryService(MemoryStore(Path(manager.store.root)), manager.hub.publish)
    app.include_router(
        routes.make_router(svc, require_token, lambda agent_id: agent_id in manager.agents)
    )
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)
    manager.preamble_parts.append(svc.digest)
    manager.removal_listeners.append(lambda agent_id: svc.store.forget(agent_id))

    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(scope_app: FastAPI):
        async with inner(scope_app):
            task = asyncio.create_task(_office_log(manager, svc))
            try:
                yield
            finally:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await task

    app.router.lifespan_context = lifespan
    return svc
