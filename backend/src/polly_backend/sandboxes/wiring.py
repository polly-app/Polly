"""Puts agent computers into the FastAPI app. `main.py` calls `install` once; nothing else in
the app knows about sandboxes.

The service hears about a removed agent on the engine's event hub (`agent.removed`), whatever
removed it (the API, a dismissed team), and deletes that agent's computer. At startup it deletes
this install's sandboxes whose agent is gone. At shutdown it deletes nothing: computers are left
to auto-stop."""

import asyncio
import contextlib
import logging
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.store import default_data_dir
from ..config import Settings
from .service import ComputerService
from .settings import Providers, SandboxSettings
from .store import ComputerStore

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


async def _follow_removals(manager: AgentManager, svc: ComputerService) -> None:
    queue = manager.hub.subscribe()
    try:
        while True:
            event = await queue.get()
            if event.get("type") == "agent.removed":
                agent_id = event.get("agentId") or event.get("id")
                if isinstance(agent_id, str):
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
