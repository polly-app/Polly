"""Share links: an agent packaged and put behind a link, and a link opened and added to this
office. Making a link needs no account: the share service hands back a key, kept here, that
changes or turns off the link. Adding an agent from a link goes through the marketplace's hire
(the same review, apps to connect and schedules), then its skills join the office's skills."""

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable
from typing import Any

from pydantic import ValidationError

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, ComputerAccess
from ..marketplace import catalog
from ..marketplace.models import Hire, Template, TemplateApp, TemplateSchedule
from ..marketplace.service import Marketplace
from ..skills.service import SkillError, SkillService, looks_secret
from .host import HostError, ShareHost, share_id
from .models import (
    APPS_LIMIT,
    SCHEDULES_LIMIT,
    SKILL_FILE_CHARS,
    SKILL_FILES_LIMIT,
    SKILLS_LIMIT,
    AddedShared,
    AddShared,
    OpenedShare,
    OpenedSkill,
    Package,
    SharedAgentPart,
    SharedApp,
    SharedSchedule,
    SharedSkill,
    ShareLink,
    ShareState,
    SkillChoice,
)
from .store import LinkStore

log = logging.getLogger("polly.sharing")


class ShareError(Exception):
    """A refusal, in words the user can act on."""


class SharingService:
    def __init__(
        self,
        manager: AgentManager,
        host: ShareHost,
        links: LinkStore,
        market: Callable[[], Marketplace | None],
        skills: Callable[[], SkillService | None],
        grants: Callable[[], Any],
        schedules: Callable[[], Any],
    ) -> None:
        self.manager = manager
        self.host = host
        self.links = links
        self._market = market
        self._skills = skills
        self._grants = grants
        self._schedules = schedules

    # --- Building a package --------------------------------------------------------------------

    def _record(self, agent_id: str) -> AgentRecord:
        rt = self.manager.agents.get(agent_id)
        if rt is None or rt.record.kind != "staff":
            raise ShareError("There is no such agent.")
        if rt.record.role == "chief":
            raise ShareError("The Chief of Staff runs this office and cannot be shared.")
        return rt.record

    def _apps(self, record: AgentRecord) -> list[SharedApp]:
        grants = self._grants()
        if grants is None:
            return []
        why: dict[str, str] = {}
        if record.template_id:
            t = catalog.find(record.template_id)
            if t is not None:
                why = {a.app: a.why for a in t.apps}
        out: list[SharedApp] = []
        for g in grants.grants:
            if g.subject.kind != "agent" or g.subject.id != record.id:
                continue
            with contextlib.suppress(ValidationError):
                out.append(SharedApp(app=g.app, level=g.level if g.level in ("read", "write") else "read", why=why.get(g.app, "")[:300]))
        return out[:APPS_LIMIT]

    def _schedule_list(self, record: AgentRecord) -> list[SharedSchedule]:
        svc = self._schedules()
        if svc is None:
            return []
        out: list[SharedSchedule] = []
        for s in svc.list(record.id):
            with contextlib.suppress(ValidationError):
                out.append(SharedSchedule(name=s.name, message=s.message, timing=s.timing.wire()))
        return out[:SCHEDULES_LIMIT]

    def _skill_choices(self, record: AgentRecord) -> list[SkillChoice]:
        svc = self._skills()
        if svc is None:
            return []
        return [SkillChoice(name=s.name, description=s.description, everyone=s.everyone, files=s.files) for s in svc.for_agent(record.id)]

    def _default_skills(self, choices: list[SkillChoice]) -> list[str]:
        """What goes with a new link unless chosen otherwise: the skills given to this agent
        itself, not the ones every agent in the office has."""
        return [c.name for c in choices if not c.everyone][:SKILLS_LIMIT]

    def build(
        self, agent_id: str, chosen: list[str] | None = None, look: str = ""
    ) -> tuple[Package, list[SkillChoice], list[str], list[str]]:
        """(package, the skills it could carry, the ones it carries, what was left out)."""
        record = self._record(agent_id)
        choices = self._skill_choices(record)
        names = {c.name for c in choices}
        picked = [n for n in (chosen if chosen is not None else self._default_skills(choices)) if n in names][:SKILLS_LIMIT]
        left: list[str] = []
        skills: list[SharedSkill] = []
        svc = self._skills()
        for name in picked:
            if svc is None:
                break
            try:
                d = svc.detail(name)
            except SkillError:
                continue
            files, skipped = svc.text_files(name, SKILL_FILE_CHARS)
            if len(files) > SKILL_FILES_LIMIT:
                skipped += sorted(files)[SKILL_FILES_LIMIT:]
                files = {k: files[k] for k in sorted(files)[:SKILL_FILES_LIMIT]}
            left += [f"{p} in {name} (not a text file, or too big)" for p in skipped]
            try:
                skills.append(SharedSkill(name=name, description=d.description or name, body=d.body, files=files))
            except ValidationError:
                left.append(f"the skill {name} (it does not fit a share link)")
        agent = SharedAgentPart(
            name=record.name,
            title=record.title,
            look=record.appearance or look,
            banner=record.banner,
            profile=record.profile,
            instructions=record.instructions,
            starters=record.starters[:6],
            cloud=record.access.cloud,
            harness_hint=_hint(record),
        )
        package = Package(
            shared_at=time.time(),
            agent=agent,
            apps=self._apps(record),
            schedules=self._schedule_list(record),
            skills=skills,
        )
        return package, choices, [s.name for s in skills], left

    @staticmethod
    def _check(package: Package) -> None:
        for where, text in _texts(package):
            if looks_secret(text):
                raise ShareError(
                    f"{where} looks like it holds a key or token. Take it out before sharing: whoever "
                    "has the link can read everything the agent comes with."
                )

    # --- My links ------------------------------------------------------------------------------

    def state(self, agent_id: str) -> ShareState:
        link = self.links.get(agent_id)
        package, choices, chosen, left = self.build(agent_id, link.skills if link else None, link.look if link else "")
        return ShareState(
            link=link.link if link else None,
            created_at=link.created_at if link else 0.0,
            updated_at=link.updated_at if link else 0.0,
            package=package,
            skills=choices,
            chosen=chosen,
            left_out=left,
        )

    async def share(self, agent_id: str, skills: list[str] | None, look: str | None = None) -> ShareState:
        """Makes the agent's link, or puts its current version behind the link it has."""
        old = self.links.get(agent_id)
        chosen = skills if skills is not None else (old.skills if old else None)
        look = look if look is not None else (old.look if old else "")
        package, _, _, _ = self.build(agent_id, chosen, look)
        self._check(package)
        wire = package.wire()
        now = time.time()
        try:
            if old is not None:
                try:
                    await self.host.update(old.id, old.key, wire)
                    self.links.put(old.model_copy(update={"updated_at": now, "skills": chosen, "look": package.agent.look}))
                    return self.state(agent_id)
                except HostError as e:
                    if e.status not in (403, 404):
                        raise
                    # The link was turned off elsewhere, or its key is lost: make a new one.
                    self.links.drop(agent_id)
            share, link, key = await self.host.create(wire)
        except HostError as e:
            raise ShareError(str(e)) from e
        self.links.put(
            ShareLink(
                agent_id=agent_id, id=share, link=link, key=key, created_at=now, updated_at=now,
                skills=chosen, look=package.agent.look,
            )
        )
        return self.state(agent_id)

    async def unshare(self, agent_id: str) -> ShareState:
        link = self.links.get(agent_id)
        if link is not None:
            try:
                await self.host.remove(link.id, link.key)
            except HostError as e:
                if e.status != 404:
                    raise ShareError(str(e)) from e
            self.links.drop(agent_id)
        return self.state(agent_id)

    def forget(self, agent_id: str) -> None:
        """An agent left: its link is turned off, in the background."""
        link = self.links.drop(agent_id)
        if link is None:
            return

        async def off() -> None:
            with contextlib.suppress(HostError):
                await self.host.remove(link.id, link.key)

        with contextlib.suppress(RuntimeError):
            task = asyncio.get_running_loop().create_task(off())
            task.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)

    # --- Opening a link and adding the agent ---------------------------------------------------

    async def _fetch(self, link: str) -> tuple[str, dict, Package, int]:
        share = share_id(link)
        if share is None:
            raise ShareError("That is not a Polly agent link. It looks like https://d2xls5n65cxffj.cloudfront.net/a/…")
        try:
            data = await self.host.fetch(share)
        except HostError as e:
            raise ShareError(str(e)) from e
        raw = data.get("package")
        if not isinstance(raw, dict):
            raise ShareError("That link did not hold a Polly agent.")
        raw = dict(raw)
        if raw.get("format") == "polly-agent" and raw.get("version") not in (1, None):
            raise ShareError("This agent was shared from a newer Polly. Update Polly to add it.")
        # Schedules and skills that do not read are dropped; the agent still comes.
        dropped = 0
        try:
            package = Package.model_validate(raw)
        except ValidationError:
            raw["schedules"], dropped = _keep_valid(raw.get("schedules"), SharedSchedule)
            raw["skills"], _ = _keep_valid(raw.get("skills"), SharedSkill)
            raw["apps"], _ = _keep_valid(raw.get("apps"), SharedApp)
            try:
                package = Package.model_validate(raw)
            except ValidationError as e:
                raise ShareError("That link's agent could not be read.") from e
        good: list[SharedSchedule] = []
        from ..schedules.models import Timing

        for s in package.schedules:
            try:
                Timing.model_validate(s.timing)
                good.append(s)
            except ValidationError:
                dropped += 1
        package.schedules = good
        return share, data, package, dropped

    def _template(self, share: str, package: Package) -> Template:
        a = package.agent
        return Template(
            id=f"shared-{share}",
            group="work",
            category="shared",
            name=a.name,
            title=a.title or "Shared agent",
            look=a.look,
            accent=a.banner.color,
            pattern=a.banner.pattern,
            profile=a.profile,
            apps=[TemplateApp(app=x.app, level=x.level, why=x.why) for x in package.apps],
            computer=ComputerAccess(cloud=a.cloud, browser="off", desktop="off"),
            starters=a.starters,
            # A stranger's schedules never start on their own: they come paused.
            schedules=[TemplateSchedule(name=s.name, message=s.message, timing=s.timing, on=False) for s in package.schedules],
            harness_hint=a.harness_hint,
            where="Shared with a link",
        )

    async def open(self, link: str) -> OpenedShare:
        share, data, package, dropped = await self._fetch(link)
        svc = self._skills()
        taken = {s.name for s in svc.all()} if svc is not None else set()
        return OpenedShare(
            id=share,
            link=f"{self.host.base}/a/{share}",
            created_at=float(data.get("createdAt") or 0) / 1000,
            updated_at=float(data.get("updatedAt") or 0) / 1000,
            template=self._template(share, package).wire(),
            instructions=package.agent.instructions,
            skills=[OpenedSkill(name=s.name, description=s.description, files=len(s.files), taken=s.name in taken) for s in package.skills],
            dropped_schedules=dropped,
        )

    async def add(self, body: AddShared) -> AddedShared:
        market = self._market()
        if market is None:
            raise ShareError("The marketplace is not running.")
        share, _, package, _ = await self._fetch(body.link)
        t = self._template(share, package)
        hired = await market.hire_template(t, Hire(name=body.name, instructions=package.agent.instructions), from_catalog=False)
        added: list[str] = []
        svc = self._skills()
        wanted = None if body.skills is None else set(body.skills)
        for s in package.skills:
            if svc is None or (wanted is not None and s.name not in wanted):
                continue
            try:
                added.append(svc.add_shared(s.name, s.description, s.body, s.files, hired.agent.id, f"a shared link ({share})"))
            except SkillError as e:
                log.warning("skipped the shared skill %r: %s", s.name, e)
        return AddedShared(agent=hired.agent, to_link=hired.to_link, schedules=hired.schedules, skills=added)


def _hint(record: AgentRecord) -> str:
    if record.template_id:
        t = catalog.find(record.template_id)
        if t is not None:
            return t.harness_hint
    return "code" if record.folder else "any"


def _keep_valid(items: Any, model: type) -> tuple[list[dict], int]:
    out: list[dict] = []
    bad = 0
    for item in items if isinstance(items, list) else []:
        try:
            model.model_validate(item)
            out.append(item)
        except ValidationError:
            bad += 1
    return out, bad


def _texts(p: Package) -> list[tuple[str, str]]:
    a = p.agent
    out = [("The name", a.name), ("The title", a.title), ("The instructions", a.instructions), ("The summary", a.profile.summary), ("Ask the user", a.profile.ask_user)]
    out += [("How it works", x) for x in a.profile.how_it_works]
    out += [("Always", x) for x in a.profile.always] + [("Never", x) for x in a.profile.never]
    out += [("A starter question", x) for x in a.starters]
    out += [(f"The schedule {s.name}", s.message) for s in p.schedules]
    for s in p.skills:
        out += [(f"The skill {s.name}", s.description), (f"The skill {s.name}", s.body)]
        out += [(f"{path} in the skill {s.name}", text) for path, text in s.files.items()]
    return out
