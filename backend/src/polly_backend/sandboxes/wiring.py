"""Puts agent computers into the FastAPI app. `main.py` calls `install` once; nothing else in
the app knows about sandboxes.

The service hears about a removed agent on the engine's event hub (`agent.removed`), whatever
removed it (the API, a dismissed team), and deletes that agent's computer. At startup it deletes
this install's sandboxes whose agent is gone. At shutdown it deletes nothing: computers are left
to auto-stop."""

import asyncio
import contextlib
import logging
import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval, Decide
from ..agents.store import default_data_dir
from ..config import Settings
from . import mcp_server, preamble, routes, stream
from . import settings as computer_settings
from .service import ComputerService
from .settings import Providers, SandboxSettings
from .store import ComputerStore
from .vault import KeychainValues, MemoryValues, Vault

log = logging.getLogger("polly.computers")

service: ComputerService | None = None


def _notify(manager: AgentManager, agent_id: str, text: str) -> None:
    """A short note to the agent, as a message it answers (it carries on with its work)."""
    if agent_id in manager.agents:
        manager.prompt(agent_id, text)


def _needs_you(manager: AgentManager, agent_id: str, on: bool) -> None:
    rt = manager.agents.get(agent_id)
    if rt is None:
        return
    if on or rt.waiting:
        manager.set_state(rt, "needs_you")
    elif rt.record.state == "needs_you":
        manager.set_state(rt, "working" if rt.turn is not None else "idle")


def _name(manager: AgentManager, agent_id: str) -> str:
    rt = manager.agents.get(agent_id)
    return rt.record.name if rt else "An agent"


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    """The tool server entry for one agent, in the shape ACP `session/new` takes in `mcpServers`.
    The agent id is fixed here, by the backend: a call can only reach the caller's own computer."""
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.sandboxes.mcp_server"],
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
    # "Its own computer" off in the agent's profile: no computer tools at all.
    if not record.access.cloud:
        return []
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
    """An agent's tools for its own computer run without asking: the sandbox is the boundary."""
    if mcp_server.SERVER_NAME not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


def _resolve(svc: ComputerService, approval_id: str, body: Decide) -> bool:
    if svc.vault is not None and approval_id in svc.vault.asks:
        # "Add key" is answered in the page's key sheet (the value never goes through here).
        if (body.option_id or body.decision) in ("decline", "reject", "reject_once"):
            svc.vault.decline(approval_id)
        return True
    return svc.resolve_login(approval_id, body.option_id or body.decision)


async def _follow_removals(manager: AgentManager, svc: ComputerService) -> None:
    queue = manager.hub.subscribe()
    try:
        while True:
            event = await queue.get()
            if event.get("type") == "agent.removed":
                agent_id = event.get("agentId") or event.get("id")
                if isinstance(agent_id, str):
                    if svc.vault is not None:
                        svc.vault.forget_agent(agent_id)
                    try:
                        await svc.forget(agent_id)
                    except Exception:
                        log.exception("could not delete a removed agent's computer")
    finally:
        manager.hub.unsubscribe(queue)


async def _cleanup(svc: ComputerService) -> None:
    try:
        await svc.cleanup_orphans()
    except Exception:
        log.exception("computer cleanup failed")


def install(
    app: FastAPI,
    require_token: Callable[..., None],
    manager: AgentManager,
    settings: Settings,
    token: str = "",
) -> ComputerService:
    global service
    root = Path(settings.data_dir).expanduser() if settings.data_dir else default_data_dir()
    providers = Providers(SandboxSettings.from_app(settings))
    svc = service = ComputerService(
        providers,
        ComputerStore(root),
        manager.hub.publish,
        lambda: set(manager.agents),
        agent_name=lambda agent_id: _name(manager, agent_id),
        notify=lambda agent_id, text: _notify(manager, agent_id, text),
        set_needs_you=lambda agent_id, on: _needs_you(manager, agent_id, on),
    )

    # The pretend computers keep their Vault in memory: nothing pretend goes into the Keychain.
    vault = Vault(
        root,
        MemoryValues() if providers.settings.fake else KeychainValues(),
        manager.hub.publish,
        home=lambda: svc.home,
        agent_name=lambda agent_id: _name(manager, agent_id),
        set_needs_you=lambda agent_id, on: _needs_you(manager, agent_id, on),
    )
    vault.secrets = svc
    svc.vault = vault

    app.include_router(routes.make_router(svc, require_token, vault))
    app.include_router(computer_settings.build_router(providers, require_token, svc.key_changed))
    stream.mount(app, svc, token)
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.preamble_parts.append(preamble.part)
    manager.auto_approvers.append(_auto_approve)
    manager.approval_sources.append(svc.pending_asks)
    manager.approval_sources.append(vault.pending_asks)
    manager.approval_resolvers.append(lambda approval_id, body: _resolve(svc, approval_id, body))

    # Run alongside the app's own lifespan, without `main.py` having to know.
    inner = app.router.lifespan_context

    @contextlib.asynccontextmanager
    async def lifespan(scope_app: FastAPI):
        async with inner(scope_app):
            tasks = [
                asyncio.create_task(_follow_removals(manager, svc)),
                asyncio.create_task(_cleanup(svc)),
            ]
            try:
                yield
            finally:
                for task in tasks:
                    task.cancel()
                await svc.close()

    app.router.lifespan_context = lifespan
    return svc
