"""Hiring a template: the agent, its app grants, its schedules and, for a studio agent, its seat in
the studio. Every other area is reached through a small port, so tests fill them with stand-ins."""

import logging
from collections.abc import Callable
from typing import Protocol

from .. import harnesses
from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Banner, CreateAgent, UpdateAgent
from . import catalog
from .models import Hire, Hired, Template

log = logging.getLogger("polly.marketplace")

# Harnesses that edit code and run commands well, best first, for `harness_hint="code"`.
CODE_HARNESSES = ("claude-code", "codex", "kiro", "opencode", "gemini", "goose")


class NotFound(Exception):
    pass


class Grants(Protocol):
    def grant(self, agent_id: str, app: str, level: str) -> None: ...
    async def linked(self, app: str) -> bool: ...


class Schedules(Protocol):
    def add(
        self, agent_id: str, name: str, message: str, timing: dict, enabled: bool = True
    ) -> None: ...


class Studios(Protocol):
    def seat(self, template: Template, name: str, harness: str) -> str:
        """Hires the agent into its studio. Returns its id."""
        ...


def pick_harness(template: Template, wanted: str | None) -> str:
    if wanted and harnesses.find(wanted) is not None:
        return wanted
    if template.harness_hint == "code":
        installed = {h.id for h in harnesses.detect() if h.installed}
        for hid in CODE_HARNESSES:
            if hid in installed:
                return hid
    return harnesses.default_id()


class Marketplace:
    def __init__(
        self,
        manager: AgentManager,
        grants: Callable[[], Grants | None],
        schedules: Callable[[], Schedules | None],
        studios: Callable[[], Studios | None],
    ) -> None:
        self.manager = manager
        self._grants = grants
        self._schedules = schedules
        self._studios = studios

    def hired_from(self) -> dict[str, list[str]]:
        """Template id to the ids of agents hired from it."""
        out: dict[str, list[str]] = {}
        for record in self.manager.all():
            if record.template_id:
                out.setdefault(record.template_id, []).append(record.id)
        return out

    async def hire(self, template_id: str, body: Hire) -> Hired:
        t = catalog.find(template_id)
        if t is None:
            raise NotFound(f"There is no agent called {template_id!r} in the marketplace.")
        return await self.hire_template(t, body)

    async def hire_template(self, t: Template, body: Hire, from_catalog: bool = True) -> Hired:
        """Hires an agent set up as `t`. `from_catalog` False for one that is not Polly's (an
        agent shared with a link): it then keeps no tie to a template, so no update is offered."""
        name = (body.name or t.name).strip()
        harness = pick_harness(t, body.harness)
        instructions = body.instructions or ""
        profile_fields = {
            "title": t.title,
            "profile": t.profile.model_copy(deep=True),
            "starters": list(t.starters),
            "access": t.computer.model_copy(),
            "banner": Banner(color=t.accent, pattern=t.pattern),
            "appearance": body.look or t.look,
        }
        if t.studio is not None:
            studios = self._studios()
            if studios is None:
                raise NotFound("The studios are not running.")
            where = t.where.removeprefix("Works in the ")
            try:
                agent_id = studios.seat(t, name, harness)
            except Exception as e:
                raise NotFound(
                    f"{t.name} works in the {where}, and there is no {where} in this office."
                ) from e
            record = self.manager.update(
                agent_id,
                UpdateAgent(template_id=t.id, template_version=t.version, **profile_fields),
            )
        else:
            record = self.manager.create(
                CreateAgent(
                    name=name,
                    harness=harness,
                    folder=body.folder,
                    instructions=instructions,
                    template_id=t.id if from_catalog else "",
                    template_version=t.version if from_catalog else 0,
                    **profile_fields,
                )
            )
        to_link = await self._grant_apps(record, t, body)
        count = self._add_schedules(record, t, body)
        return Hired(agent=record, to_link=to_link, schedules=count)

    async def _grant_apps(self, record: AgentRecord, t: Template, body: Hire) -> list[str]:
        grants = self._grants()
        if grants is None:
            return []
        chosen = set(body.apps) if body.apps is not None else {a.app for a in t.apps}
        to_link = []
        for a in t.apps:
            if a.app not in chosen:
                continue
            # Ticking an app in the hire sheet is the user's grant. An app not linked yet asks to
            # be connected the first time the agent needs it.
            grants.grant(record.id, a.app, a.level)
            try:
                if not await grants.linked(a.app):
                    to_link.append(a.app)
            except Exception:  # noqa: BLE001 - an unreachable Composio reads as "not linked"
                to_link.append(a.app)
        return to_link

    def _add_schedules(self, record: AgentRecord, t: Template, body: Hire) -> int:
        schedules = self._schedules()
        if schedules is None or not t.schedules:
            return 0
        # A list picks the schedules to add, on. Without one every schedule is added: the ones the
        # template marks on run, the rest start paused for the user to switch on from the profile.
        # The count is the ones that run.
        picked = set(body.schedules) if body.schedules is not None else None
        count = 0
        for i, r in enumerate(t.schedules):
            if picked is not None and i not in picked:
                continue
            enabled = picked is not None or r.on
            try:
                schedules.add(record.id, r.name, r.message, r.timing, enabled)
                count += enabled
            except Exception:
                log.exception("could not add the schedule %r for %s", r.name, record.name)
        return count
