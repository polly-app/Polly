"""Puts the companion into the app: its settings routes and the off switch.

Later milestones add their own router in their own `*_routes.py` and include it from their own
`install` call (or from `service`), guarded by `deps.require_companion_on`."""

import importlib
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI

from ..agents.manager import AgentManager
from . import brain, routes
from .service import CompanionService
from .store import CompanionStore

ROUTE_MODULES = ("live_routes", "native_routes", "suggest_routes")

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
    # M6: the hidden brain (its delete hook, tool server routes and plan on the manager).
    brain.attach(app, svc, manager, require_token)
    # Later milestones' routes: each module has `make_router(svc, require_token)`. A module that
    # does not exist yet is skipped; any other import error is raised.
    for name in ROUTE_MODULES:
        try:
            module = importlib.import_module(f"{__package__}.{name}")
        except ModuleNotFoundError as e:
            if e.name == f"{__package__}.{name}":
                continue
            raise
        app.include_router(module.make_router(svc, require_token))
    # Private Intelligence: the local, private mode (its own settings, models and memory).
    from .local import routes as local_routes

    hub = getattr(manager, "hub", None)
    app.include_router(local_routes.make_router(svc, require_token, publish=getattr(hub, "publish", None)))
    return svc
