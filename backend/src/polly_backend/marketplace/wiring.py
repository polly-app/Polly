"""Puts the marketplace into the app. It reaches connected apps, schedules and the studios through
their installed services, each optional: a missing one only skips that part of a hire."""

from collections.abc import Callable
from typing import Any

from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..departments.models import ResidentSpec
from .models import Template
from .routes import make_router
from .service import Marketplace

service: Marketplace | None = None


class _Grants:
    def __init__(self, apps: Any) -> None:
        self.apps = apps

    def grant(self, agent_id: str, app: str, level: str) -> None:
        from ..apps.models import Subject

        self.apps.gate.add_grant(Subject(kind="agent", id=agent_id), app, level, "always")

    async def linked(self, app: str) -> bool:
        return bool(await self.apps.connections.is_linked(app))


class _Schedules:
    def __init__(self, svc: Any) -> None:
        self.svc = svc

    def add(
        self, agent_id: str, name: str, message: str, timing: dict, enabled: bool = True
    ) -> None:
        from ..schedules.models import NewSchedule, Timing

        self.svc.add(
            agent_id,
            NewSchedule(
                name=name,
                message=message,
                timing=Timing.model_validate(timing),
                enabled=enabled,
                source="template",
            ),
        )


class _Studios:
    def __init__(self, svc: Any) -> None:
        self.svc = svc

    def seat(self, template: Template, name: str, harness: str) -> str:
        assert template.studio is not None
        spec = ResidentSpec(
            name=name,
            title=template.studio.title,
            tools=template.studio.tools,
        )
        return self.svc.add_resident(template.studio.kind, spec, harness)


def install(app: FastAPI, require_token: Callable, manager: AgentManager) -> Marketplace:
    """Call after connected apps, departments and schedules: their services are taken as they are
    now, so this app's marketplace keeps using this app's services."""
    from ..apps import wiring as apps
    from ..departments import wiring as departments
    from ..schedules import wiring as schedules

    grants = _Grants(apps.installed) if apps.installed is not None else None
    beats = _Schedules(schedules.service) if schedules.service is not None else None
    studios = _Studios(departments.service) if departments.service is not None else None

    global service
    service = Marketplace(manager, lambda: grants, lambda: beats, lambda: studios)
    app.include_router(make_router(service, require_token))
    return service
