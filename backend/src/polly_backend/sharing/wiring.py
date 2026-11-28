"""Puts share links into the app. Call after the marketplace, skills, apps and schedules: it
reaches them through their installed services, each optional."""

from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI

from ..agents.manager import AgentManager
from .host import ShareHost, make_host
from .routes import make_router
from .service import SharingService
from .store import LinkStore

service: SharingService | None = None


def install(app: FastAPI, require_token: Callable, manager: AgentManager, host: ShareHost | None = None) -> SharingService:
    from ..apps import wiring as apps
    from ..marketplace import wiring as marketplace
    from ..schedules import wiring as schedules
    from ..skills import wiring as skills

    # Taken as they are now, so this app's sharing keeps using this app's services.
    market, skill_svc, beats = marketplace.service, skills.service, schedules.service
    grants = apps.installed.grants if apps.installed is not None else None

    global service
    svc = service = SharingService(
        manager,
        host or make_host(),
        LinkStore(Path(manager.store.root)),
        market=lambda: market,
        skills=lambda: skill_svc,
        grants=lambda: grants,
        schedules=lambda: beats,
    )
    app.include_router(make_router(svc, require_token))
    manager.removal_listeners.append(svc.forget)
    return svc
