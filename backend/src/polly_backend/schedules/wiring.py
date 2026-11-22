"""Puts schedules into the FastAPI app. `main.py` calls `install` once; nothing else in the app
knows about this package.

It adds the routes, gives every agent the `polly-schedules` tool server (its own schedules only),
runs the scheduler beside the app's lifespan, and removes an agent's schedules when the engine
announces `agent.removed`, whatever removed it.

For other areas (the marketplace hiring a template), the entry points are on the returned
`ScheduleService`: `add(agent_id, NewSchedule(..., source="template"))` and
`remove_for_agent(agent_id)`."""

import asyncio
import contextlib
import logging
import os
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval
from . import mcp_server, routes
from .service import ScheduleService
from .store import ScheduleStore

log = logging.getLogger("polly.schedules")

service: ScheduleService | None = None


class EngineStaff:
    """The schedules' view of the agent engine (`service.Staff`)."""

    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager

    def exists(self, agent_id: str) -> bool:
        return agent_id in self.manager.agents

    def name(self, agent_id: str) -> str:
        rt = self.manager.agents.get(agent_id)
        return rt.record.name if rt else "The agent"

    def busy(self, agent_id: str) -> bool:
        rt = self.manager.agents.get(agent_id)
        # A turn running, or messages queued for one.
        return rt is not None and (rt.turn is not None or rt.lock.locked())

    def cannot_run(self, agent_id: str) -> str | None:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            return "The agent it was for is gone."
        record = rt.record
        state, detail = self.manager._resting_state(record.harness)
        if state == "offline":
            return f"{detail} Install it, or choose another harness in {record.name}'s setup."
        if record.folder and not Path(record.folder).is_dir():
            return (
                f"The folder {record.folder} is gone. Choose another one in {record.name}'s setup."
            )
        return None

    def send(self, agent_id: str, text: str) -> Awaitable[None]:
        return self.manager.prompt(agent_id, text)

    def failure(self, agent_id: str) -> str | None:
        rt = self.manager.agents.get(agent_id)
        if rt is None or rt.record.state != "stuck":
            return None
        return rt.record.state_detail or f"{rt.record.name} could not answer."


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    """The tool server entry for one agent, in the shape ACP `session/new` takes in `mcpServers`.
    The agent id is fixed here, by the backend: a call can only reach the caller's own schedules."""
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.schedules.mcp_server"],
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
    """Reading its own schedules needs no ask. Adding, changing and removing one go through the
    harness's usual permission ask, so the user sees each standing change."""
    label = f"{approval.title} {approval.detail}"
    if mcp_server.SERVER_NAME not in label or "list_schedules" not in label:
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


async def _follow_removals(manager: AgentManager, svc: ScheduleService) -> None:
    queue = manager.hub.subscribe()
    try:
        while True:
            event = await queue.get()
            if event.get("type") == "agent.removed":
                agent_id = event.get("agentId") or event.get("id")
                if isinstance(agent_id, str):
                    svc.remove_for_agent(agent_id)
    finally:
        manager.hub.unsubscribe(queue)


def install(
    app: FastAPI,
    require_token: Callable[..., None],
    manager: AgentManager,
    token: str = "",
) -> ScheduleService:
    global service
    svc = service = ScheduleService(
        ScheduleStore(Path(manager.store.root)), EngineStaff(manager), manager.hub.publish
    )
    # Agents that did not come back after a restart take their schedules with them.
    svc.prune()
    app.include_router(routes.make_router(svc, require_token))
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)

    # Run alongside the app's own lifespan, without `main.py` having to know.
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(scope_app: FastAPI):
        async with inner(scope_app):
            tasks = [
                asyncio.create_task(_follow_removals(manager, svc)),
                asyncio.create_task(svc.run_forever()),
            ]
            try:
                yield
            finally:
                for task in tasks:
                    task.cancel()
                await svc.close()

    app.router.lifespan_context = lifespan
    return svc
