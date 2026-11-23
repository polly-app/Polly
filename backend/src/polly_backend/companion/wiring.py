"""Puts the companion into the app: its settings routes and the off switch.

Later milestones add their own router in their own `*_routes.py` and include it from their own
`install` call (or from `service`), guarded by `deps.require_companion_on`."""

from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI

from ..agents.manager import AgentManager
from . import routes
from .service import CompanionService
from .store import CompanionStore

service: CompanionService | None = None


def install(
    app: FastAPI,
    require_token: Callable[..., None],
    manager: AgentManager,
    fake: bool = False,
) -> CompanionService:
    global service
    svc = service = CompanionService(CompanionStore(Path(manager.store.root)), fake=fake)
    app.state.companion = svc
    app.include_router(routes.make_router(svc, require_token))
    return svc
