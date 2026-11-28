"""The kit's service: places and removes departments, keeps their jobs and items, makes items,
publishes `department.*`, `job.*` and `item.*` events, and offers the asks that show in Needs you.

Nothing here knows a kind by id: every kind-specific word comes from its config entry. Jobs are in
`jobs.py`, review actions in `tray.py`, the agents' tools in `tools.py`."""

import asyncio
import contextlib
import logging
import os
import re
from collections.abc import Callable, Coroutine
from typing import Any

from . import makers, registry, rules
from .errors import KitError, NotFound
from .images import ImagesError
from .models import (
    PLURAL,
    Department,
    DepartmentKind,
    ExtraResident,
    Format,
    Item,
    ItemKind,
    Job,
    RenderProgress,
    ResidentSpec,
    members,
    now,
    resident_ids,
    wire,
)
from .ports import AppGrants, Residents, Teams
from .store import DepartmentStore

log = logging.getLogger("polly.departments")

JOB_ASK = "deptjob-"
REVIEW_ASK = "deptreview-"


def what_of(kind: DepartmentKind, job: Job) -> str:
    """What a job asks for, in a sentence: its work kind ("videos"), else the kind's words."""
    return PLURAL[job.workKind] if job.workKind else kind.makesWhat


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:32] or "item"


class DepartmentService:
    def __init__(
        self,
        store: DepartmentStore,
        residents: Residents,
        teams: Teams,
        grants: AppGrants,
        publish: Callable[[dict], None],
        default_harness: str = "",
    ) -> None:
        self.store = store
        self.residents = residents
        self.teams = teams
        self.grants = grants
        self.publish = publish
        self.default_harness = default_harness
        # Running work per department, so removing one stops it.
        self._tasks: dict[str, set[asyncio.Task]] = {}
        # Items being made right now (by the kit or by a resident's tool call).
        self.making: set[str] = set()
        # Renders: one at a time per department, their progress, and the ones asked to stop.
        self.render_locks: dict[str, asyncio.Lock] = {}
        self.progress: dict[str, RenderProgress] = {}
        self.progress_sent: dict[str, float] = {}
        self.cancelled: set[str] = set()
        # Called with a department's id once it is removed (its shared space goes with it).
        self.removal_listeners: list[Callable[[str], None]] = []
        # Design files and their comments (the UI Studio's items, `design/`).
        from .design.comments import DesignComments
        from .design.store import DesignFiles

        self.designs = DesignFiles(self)
        self.design_comments = DesignComments(self)
        self._asks: dict[str, dict] = {}
        self._repair()
        self._asks = {a["id"]: a for a in self._current_asks()}

    def _repair(self) -> None:
        """After a restart: a job that never got all its results gets failed ones to retry, and
        a department made before its kind grew new residents gets them."""
        changed = self._hire_missing()
        for job in self.store.jobs.values():
            if job.status != "making":
                continue
            items = self.store.items_of_job(job.id)
            for _ in range(job.count - rules.first_versions(items)):
                item = self._new_item(job, job.brief)
                item.state, item.reason = "failed", "Polly was closed before this was made."
                changed = True
            job.status = rules.job_status(job, self.store.items_of_job(job.id))
            changed = True
        if changed:
            self.store.save()

    def _hire_missing(self) -> bool:
        changed = False
        for dept in self.store.departments.values():
            kind = registry.find(dept.kindId)
            if kind is None or len(dept.residentIds) >= len(kind.residents):
                continue
            for spec in kind.residents[len(dept.residentIds) :]:
                try:
                    agent_id = self.residents.hire(
                        spec.name,
                        spec.harness or self.default_harness,
                        self._instructions(kind, spec),
                        dept.id,
                        spec.title,
                    )
                except Exception:
                    log.exception("could not add %s to %s", spec.name, dept.name)
                    break
                dept.residentIds.append(agent_id)
                changed = True
        return changed

    @staticmethod
    def _instructions(kind: DepartmentKind, spec) -> str:
        return "\n\n".join(
            part
            for part in (
                kind.knowHow.strip(),
                f"Your role: {spec.title}.",
                spec.instructions.strip(),
            )
            if part
        )

    def add_resident(self, kind_id: str, spec: ResidentSpec, harness: str = "") -> str:
        """Hires an agent into the building of this kind, on top of its own residents, working by
        `spec` (its title, tools and instructions). Returns the new agent's id."""
        dept = next((d for d in self.store.departments.values() if d.kindId == kind_id), None)
        if dept is None:
            raise NotFound("That building is not in this office.")
        kind = self.kind_of(dept)
        agent_id = self.residents.hire(
            spec.name,
            harness or spec.harness or self.default_harness,
            self._instructions(kind, spec),
            dept.id,
            spec.title,
        )
        dept.extraResidents.append(ExtraResident(agentId=agent_id, spec=spec))
        self.store.save()
        self._dept_changed(dept)
        return agent_id

    def _of_kind(self, kind_id: str) -> Department | None:
        return next(
            (
                d
                for d in self.store.departments.values()
                if d.kindId == kind_id and d.status != "removing"
            ),
            None,
        )

    def studio_name(self, kind_id: str) -> str | None:
        """The name of the building of this kind in the office, or None."""
        dept = self._of_kind(kind_id)
        return dept.name if dept else None

    def know_how(self, kind_id: str) -> str:
        dept = self._of_kind(kind_id)
        kind = self.kind_of(dept) if dept else None
        return kind.knowHow.strip() if kind else ""

    def seat_team_member(
        self, kind_id: str, agent_id: str, name: str, title: str, team_id: str
    ) -> None:
        """Takes an agent a team made into the building of this kind: it gets the studio's tools
        and sits on the team's floor in the tower until the team is dismissed."""
        dept = self._of_kind(kind_id)
        if dept is None:
            raise NotFound("That building is not in this office.")
        spec = ResidentSpec(name=name, title=title or "Team member")
        dept.extraResidents.append(ExtraResident(agentId=agent_id, spec=spec, teamId=team_id))
        self._dept_changed(dept)

    def keep_residents(self, alive: set[str]) -> None:
        """Forgets hired residents whose agent is gone (a team's members do not outlive a
        restart)."""
        for dept in self.store.departments.values():
            kept = [e for e in dept.extraResidents if e.agentId in alive]
            if len(kept) != len(dept.extraResidents):
                dept.extraResidents = kept
                self._dept_changed(dept)

    def is_extra(self, agent_id: str) -> bool:
        return any(
            e.agentId == agent_id for d in self.store.departments.values() for e in d.extraResidents
        )

    def drop_resident(self, agent_id: str) -> None:
        """Forgets a hired resident that left (the agent was removed)."""
        for dept in self.store.departments.values():
            kept = [e for e in dept.extraResidents if e.agentId != agent_id]
            if len(kept) != len(dept.extraResidents):
                dept.extraResidents = kept
                self.store.save()
                self._dept_changed(dept)

    def spec_of(self, agent_id: str):
        """The resident spec an agent was hired from, or None."""
        dept = self.department_of(agent_id)
        if dept is None:
            return None
        kind = self.kind_of(dept)
        return next((spec for rid, spec in members(dept, kind) if rid == agent_id), None)

    # --- Reading -------------------------------------------------------------------------------

    def kind_of(self, dept: Department) -> DepartmentKind:
        kind = registry.find(dept.kindId)
        if kind is None:
            raise NotFound("This building's kind is no longer known.")
        return kind

    def department(self, dept_id: str) -> Department:
        dept = self.store.departments.get(dept_id)
        if dept is None:
            raise NotFound("There is no such building.")
        return dept

    def find_by_name(self, name: str) -> Department | None:
        want = _slug(name)
        want = registry.ALIASES.get(want, want)
        for dept in self.store.departments.values():
            if want in (_slug(dept.name), _slug(dept.kindId)):
                return dept
        return None

    def department_of(self, agent_id: str) -> Department | None:
        return next(
            (d for d in self.store.departments.values() if agent_id in resident_ids(d)), None
        )

    def job(self, job_id: str) -> Job:
        job = self.store.jobs.get(job_id)
        if job is None:
            raise NotFound("There is no such job.")
        return job

    def item(self, item_id: str) -> Item:
        item = self.store.items.get(item_id)
        if item is None:
            raise NotFound("There is no such item.")
        return item

    def file_of(self, item: Item):
        dept = self.department(item.departmentId)
        return self.store.file_path(self.kind_of(dept).workspace, item.file) if item.file else None

    def folder_of(self, dept: Department):
        return self.store.folder(self.kind_of(dept).workspace)

    def snapshot(self) -> dict:
        return {
            "departments": [wire(d) for d in self.store.departments.values()],
            "jobs": [wire(j) for j in self.store.jobs.values()],
            "items": [wire(i) for i in self.store.items.values()],
            "notes": [wire(n) for n in self.store.notes.values()],
            "progress": [wire(p) for p in self.progress.values()],
        }

    # --- Place and remove ----------------------------------------------------------------------

    async def place(self, kind_id: str, plot_id: str) -> Department:
        kind = registry.find(kind_id)
        reason = rules.can_place(kind, plot_id, list(self.store.departments.values()))
        if reason:
            raise KitError(reason)
        assert kind is not None
        dept = Department(kindId=kind.id, plotId=plot_id, name=kind.name, roster=kind.roster)
        self.store.departments[dept.id] = dept
        self.store.folder(kind.workspace)
        self._dept_changed(dept)
        try:
            for spec in kind.residents:
                agent_id = self.residents.hire(
                    spec.name,
                    spec.harness or self.default_harness,
                    self._instructions(kind, spec),
                    dept.id,
                    spec.title,
                )
                dept.residentIds.append(agent_id)
            dept.grantIds = await self.grants.add_defaults(
                dept.id, [(a.app, a.level) for a in kind.allowedApps]
            )
        except Exception:
            log.exception("placing %s failed", kind.id)
            await self._take_down(dept)
            raise KitError(f"The {kind.name} could not be built. Try again.") from None
        dept.status = "ready"
        self._dept_changed(dept)
        return dept

    @staticmethod
    def built_ins_on() -> bool:
        """Whether the office's built-in buildings are kept (always, but for `POLLY_BUILT_IN_DEPARTMENTS=0`,
        which the tests use to start from an empty island)."""
        return os.environ.get("POLLY_BUILT_IN_DEPARTMENTS", "1") != "0"

    async def ensure_built_in(self) -> list[Department]:
        """Places every built-in kind that has no department yet (a new office, or one made before
        the kind was built in), each on its home plot. Answers the ones it placed. A kind that
        cannot be placed now is tried again at the next start."""
        placed: list[Department] = []
        await self.update_rosters()
        if not self.built_ins_on():
            return placed
        for kind in registry.kinds():
            if not kind.builtIn or any(
                d.kindId == kind.id for d in self.store.departments.values()
            ):
                continue
            plot = rules.home_plot(kind, list(self.store.departments.values()))
            if plot is None:
                log.warning("no free tower for the %s", kind.name)
                continue
            try:
                placed.append(await self.place(kind.id, plot))
            except KitError as e:
                log.warning("could not place the %s: %s", kind.name, e)
        self._move_home()
        return placed

    async def update_rosters(self) -> None:
        """A building whose kind's roster changed lets its own residents go and hires the new ones
        (their work stays on the canvas). Residents hired on top of them stay."""
        for dept in list(self.store.departments.values()):
            kind = registry.find(dept.kindId)
            if kind is None or dept.roster >= kind.roster or dept.status != "ready":
                continue
            old, dept.residentIds, dept.roster = list(dept.residentIds), [], kind.roster
            for job in self.store.jobs.values():
                if job.departmentId == dept.id and job.ownerId in old:
                    job.ownerId = ""
            self.store.save()
            for agent_id in old:
                with contextlib.suppress(Exception):
                    await self.residents.remove(agent_id)
            self._hire_missing()
            self.store.save()
            self._dept_changed(dept)

    # --- Who makes a job -----------------------------------------------------------------------

    def team_member(self, agent_id: str) -> str:
        """The team id of a resident who is in the building for a team, else ""."""
        return next(
            (
                e.teamId
                for d in self.store.departments.values()
                for e in d.extraResidents
                if e.agentId == agent_id and e.teamId
            ),
            "",
        )

    def workers(self, dept: Department) -> list[str]:
        """The building's residents who take jobs from anyone (not a team's members), free first:
        not in a turn and owning no job being made, then by how few jobs they own."""
        kind = self.kind_of(dept)
        open_jobs: dict[str, int] = {}
        for job in self.store.jobs.values():
            if job.departmentId == dept.id and job.status == "making" and job.ownerId:
                open_jobs[job.ownerId] = open_jobs.get(job.ownerId, 0) + 1
        ids = [
            r
            for r, _ in members(dept, kind)
            if self.residents.available(r) and not self.team_member(r)
        ]
        return sorted(ids, key=lambda r: (self.residents.busy(r) or open_jobs.get(r, 0) > 0, open_jobs.get(r, 0)))

    def free_worker(self, dept: Department) -> str | None:
        """A resident with nothing on, or None."""
        ranked = self.workers(dept)
        if not ranked:
            return None
        first = ranked[0]
        busy = self.residents.busy(first) or any(
            j.ownerId == first and j.status == "making" and j.departmentId == dept.id
            for j in self.store.jobs.values()
        )
        return None if busy else first

    def hire_worker(self, dept: Department) -> str:
        """Hires one more resident of the kind's usual sort, with a name nobody has."""
        kind = self.kind_of(dept)
        base = kind.residents[0] if kind.residents else ResidentSpec(name="Maker", title="Maker")
        taken = {n.lower() for n in self.residents.names()}
        name = next((n for n in kind.spareNames if n.lower() not in taken), "")
        n = 2
        while not name:
            candidate = f"{base.name} {n}"
            name = "" if candidate.lower() in taken else candidate
            n += 1
        spec = ResidentSpec(name=name, title=base.title, instructions=base.instructions, tools=base.tools)
        return self.add_resident(kind.id, spec)

    def _move_home(self) -> None:
        """Moves each built-in department into its tower when it stands elsewhere and that tower
        is free: the Media Studio into its own (the stepped tower across the road from the
        helipad), the UI Studio onto the Media Studio's right. An office made while their home was
        another tower moves the same way. A tower another department is in keeps the studio where
        it is. Nothing in a department depends on its tower, so it is only its plot that changes."""
        # A few rounds: a studio standing in the other's tower moves once that one has moved out.
        for _ in range(3):
            moved = False
            departments = list(self.store.departments.values())
            for dept in departments:
                kind = registry.find(dept.kindId)
                if kind is None or not kind.builtIn:
                    continue
                if kind.id in rules.BESIDE:
                    plot = rules.beside_plot(kind, departments)
                else:
                    plot = rules.own_plot(kind, departments)
                if plot and plot != dept.plotId:
                    log.info("moving the %s from %s to %s", kind.name, dept.plotId, plot)
                    dept.plotId = plot
                    self._dept_changed(dept)
                    moved = True
            if not moved:
                return

    async def remove(self, dept_id: str) -> None:
        """Stops the residents, removes them from staff, cancels open jobs (Leads are told),
        removes its grants and clears the plot. Its files stay on disk."""
        dept = self.department(dept_id)
        reason = rules.can_remove(registry.find(dept.kindId)) if self.built_ins_on() else None
        if reason:
            raise KitError(reason)
        dept.status = "removing"
        self._dept_changed(dept)
        for job in self.store.jobs_of(dept.id):
            if job.status not in ("done", "cancelled"):
                self._set_job(job, "cancelled", f"The {dept.name} was removed.")
                self.tell_lead(
                    job,
                    f"The {dept.name} was removed, so your job {job.id} was "
                    "cancelled. Nothing more will come from it.",
                )
        await self._take_down(dept)

    async def _take_down(self, dept: Department) -> None:
        from . import notes, studio

        studio.stop_all(self, dept.id)
        for task in self._tasks.pop(dept.id, set()):
            task.cancel()
        for agent_id in resident_ids(dept):
            with contextlib.suppress(Exception):
                await self.residents.remove(agent_id)
        self.grants.remove(dept.grantIds)
        notes.drop_for(self, {i.id for i in self.store.items_of(dept.id)})
        from .design import kit as design_kit

        design_kit.drop_for(self, {i.id for i in self.store.items_of(dept.id)})
        for item in self.store.items_of(dept.id):
            self.store.items.pop(item.id, None)
            self.making.discard(item.id)
            self.store.rendering.discard(item.id)
            self.progress.pop(item.id, None)
        self.render_locks.pop(dept.id, None)
        for job in self.store.jobs_of(dept.id):
            self.store.jobs.pop(job.id, None)
        self.store.departments.pop(dept.id, None)
        self.store.save()
        for listener in self.removal_listeners:
            try:
                listener(dept.id)
            except Exception:
                log.exception("a removal listener failed for %s", dept.id)
        self.publish({"type": "department.removed", "id": dept.id, "plotId": dept.plotId})
        self.sync_asks()

    def update_settings(
        self, dept_id: str, teams_without_asking: bool | None, max_seconds: float | None = None
    ) -> Department:
        dept = self.department(dept_id)
        changes: dict = {}
        if teams_without_asking is not None:
            changes["teamsWithoutAsking"] = teams_without_asking
        if max_seconds is not None:
            changes["maxSeconds"] = max(1.0, min(600.0, float(max_seconds)))
        dept.settings = dept.settings.model_copy(update=changes)
        self._dept_changed(dept)
        return dept

    # --- Making items --------------------------------------------------------------------------

    def spawn(self, dept_id: str, work: Coroutine[Any, Any, None]) -> asyncio.Task:
        task = asyncio.get_running_loop().create_task(work)
        tasks = self._tasks.setdefault(dept_id, set())
        tasks.add(task)

        def done(t: asyncio.Task) -> None:
            tasks.discard(t)
            if not t.cancelled() and t.exception() is not None:
                log.error("department work failed", exc_info=t.exception())

        task.add_done_callback(done)
        return task

    def _new_item(
        self,
        job: Job,
        brief: str,
        *,
        of: Item | None = None,
        by: str = "",
        kind: ItemKind | None = None,
        fmt: Format | None = None,
    ) -> Item:
        dept = self.store.departments[job.departmentId]
        item_kind = kind or job.workKind or self.kind_of(dept).itemKind
        item = Item(
            jobId=job.id,
            departmentId=dept.id,
            kind=item_kind,
            brief=brief,
            madeBy=by,
            format=fmt or job.format,
        )
        if of is None:
            item.group = item.id
        else:
            item.group = of.group or of.id
            item.versionOf = of.id
            item.version = rules.next_version(self.store.items_of_job(job.id), of)
            item.kind, item.format, item.help = of.kind, of.format, of.help
        self.store.items[item.id] = item
        return item

    def new_items(
        self,
        job: Job,
        brief: str,
        n: int,
        by: str = "",
        kind: ItemKind | None = None,
        fmt: Format | None = None,
    ) -> list[Item]:
        items = [self._new_item(job, brief, by=by, kind=kind, fmt=fmt) for _ in range(n)]
        self.store.save()
        for item in items:
            self._item_changed(item)
        self.refresh_job(job)
        return items

    def new_version(self, item: Item, by: str = "") -> Item:
        job = self.job(item.jobId)
        version = self._new_item(job, item.brief, of=item, by=by)
        self.store.save()
        self._item_changed(version)
        self.refresh_job(job)
        return version

    async def make(self, item: Item, brief: str, by: str | None = None) -> Item:
        """Makes one item from `brief` and saves its file. A failure leaves it `failed` with the
        reason, never raises. An item with a composition is rendered again as it is."""
        if item.id in self.making:
            return item
        from . import studio

        if item.kind == "design":
            # A design is made by a designer with the design tools; the kit only starts an
            # empty file to work from (or puts an existing one back up).
            from .design import kit as design_kit

            if by is not None:
                item.madeBy = by
            design_kit.make_starter(self, item, brief)
            item.updatedAt = now()
            self.store.save()
            self._item_changed(item)
            self.refresh_job(self.job(item.jobId))
            return item

        if studio.has_page(self, item):
            from .engine.refusal import Refusal

            try:
                await studio.render(self, item, by=by)
            except Refusal as r:
                item.state, item.reason = "failed", r.line
                self.store.save()
                self._item_changed(item)
                self.refresh_job(self.job(item.jobId))
            except KitError as e:
                if not item.reason.startswith("The render was cancelled"):
                    item.state, item.reason = "failed", str(e)
                    self.store.save()
                    self._item_changed(item)
                    self.refresh_job(self.job(item.jobId))
            return item
        self.making.add(item.id)
        if by is not None:
            item.madeBy = by
        item.brief, item.state, item.reason, item.updatedAt = brief, "making", "", now()
        self._item_changed(item)
        try:
            picture = await makers.make(item.kind, brief)
        except ImagesError as e:
            item.state, item.reason = "failed", str(e)
        except asyncio.CancelledError:
            item.state, item.reason = "failed", "Stopped before it was finished."
            raise
        else:
            self.save_file(item, picture.data, picture.ext)
        finally:
            self.making.discard(item.id)
            item.updatedAt = now()
            if item.id in self.store.items:
                self.store.save()
                self._item_changed(item)
                job = self.store.jobs.get(item.jobId)
                if job is not None:
                    self.refresh_job(job)
        return item

    def save_file(self, item: Item, data: bytes, ext: str) -> None:
        """Writes an item's file into its department's folder and puts it up for review."""
        dept = self.department(item.departmentId)
        name = f"{_slug(item.brief)}-{item.group[-8:]}-v{item.version}.{ext}"
        path = self.store.file_path(self.kind_of(dept).workspace, name)
        if path is None:
            raise KitError("The file name is not allowed.")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        item.file, item.state, item.reason = name, "review", ""

    async def make_all(self, items: list[Item], brief: str) -> None:
        await asyncio.gather(*(self.make(item, brief) for item in items))

    # --- Jobs' state ---------------------------------------------------------------------------

    def _set_job(self, job: Job, status: str, reason: str = "") -> None:
        job.status, job.reason, job.updatedAt = status, reason, now()  # type: ignore[assignment]
        self.store.save()
        self.publish({"type": "job.state", "job": wire(job)})
        self.sync_asks()

    def refresh_job(self, job: Job) -> None:
        status = rules.job_status(job, self.store.items_of_job(job.id))
        if status != job.status:
            self._set_job(job, status)
        else:
            self.sync_asks()
        if job.status == "done" and not job.reported:
            job.reported = True
            self.store.save()
            self.report_done(job)

    def report_done(self, job: Job) -> None:
        if job.source.kind != "team":
            return
        dept = self.store.departments.get(job.departmentId)
        folder = self.folder_of(dept) if dept else None
        approved, taken, skipped = [], [], 0
        for item in rules.latest(self.store.items_of_job(job.id)):
            path = str(folder / item.file) if folder and item.file else ""
            if item.state == "approved" and path:
                approved.append(path)
            elif item.state == "review" and path:
                taken.append(path)
            else:
                skipped += 1
        lines = [
            (
                f"The {dept.name if dept else 'department'} finished your job {job.id} "
                f"({rules.quote(job.brief, 160)})."
            ),
        ]
        if approved:
            lines += ["Approved by the user (files on this Mac):", *(f"- {p}" for p in approved)]
        if taken:
            lines += ["Taken as they are, not approved:", *(f"- {p}" for p in taken)]
        if skipped:
            lines.append(f"{skipped} could not be made and were skipped.")
        self.tell_lead(job, "\n".join(lines))

    def tell_lead(self, job: Job, text: str) -> None:
        if job.source.kind != "team":
            return
        lead = self.teams.lead_of(job.source.id) or job.source.agentId
        if not lead:
            return
        with contextlib.suppress(Exception):
            self.residents.prompt(lead, text)

    # --- Needs you -----------------------------------------------------------------------------

    def _current_asks(self) -> list[dict]:
        asks: list[dict] = []
        for job in sorted(self.store.jobs.values(), key=lambda j: j.createdAt):
            dept = self.store.departments.get(job.departmentId)
            if dept is None or dept.status != "ready":
                continue
            kind = self.kind_of(dept)
            if job.status == "waiting_approval":
                who = job.source.name or "A team"
                asks.append(
                    {
                        "id": JOB_ASK + job.id,
                        "agentId": job.source.agentId or (dept.residentIds or [""])[0],
                        "title": f"{who} asks the {dept.name} for {job.count} {what_of(kind, job)}",
                        "detail": job.brief,
                        "options": [
                            {"id": "start", "label": "Start it", "kind": "allow_once"},
                            {"id": "decline", "label": "Say no", "kind": "reject_once"},
                        ],
                        "ts": job.createdAt,
                        "departmentId": dept.id,
                        "jobId": job.id,
                    }
                )
                continue
            if job.status in ("done", "cancelled"):
                continue
            waiting = [
                i
                for i in rules.latest(self.store.items_of_job(job.id))
                if i.state == "review" and i.archivedAt is None
            ]
            if not waiting:
                continue
            maker = next((i.madeBy for i in waiting if i.madeBy), "")
            asks.append(
                {
                    "id": REVIEW_ASK + job.id,
                    "agentId": maker or (dept.residentIds or [""])[0],
                    "title": f"New {what_of(kind, job)} from the {dept.name} are ready for review",
                    "detail": job.brief,
                    "options": [
                        {"id": "approve_all", "label": "Approve all", "kind": "allow_once"},
                        {"id": "open", "label": "Open the canvas", "kind": "open"},
                    ],
                    "ts": min(i.updatedAt for i in waiting),
                    "departmentId": dept.id,
                    "jobId": job.id,
                }
            )
        return asks

    def pending(self) -> list[dict]:
        return list(self._asks.values())

    def sync_asks(self) -> None:
        """Publishes the asks that appeared and the ones that went away."""
        now_asks = {a["id"]: a for a in self._current_asks()}
        for ask_id in [a for a in self._asks if a not in now_asks]:
            self.publish(
                {
                    "type": "approval.resolved",
                    "id": ask_id,
                    "approvalId": ask_id,
                    "agentId": self._asks[ask_id]["agentId"],
                    "decision": "done",
                }
            )
        for ask_id, ask in now_asks.items():
            if ask_id not in self._asks:
                self.publish({"type": "approval.requested", "approval": ask})
        self._asks = now_asks

    # --- Events --------------------------------------------------------------------------------

    def _dept_changed(self, dept: Department) -> None:
        self.store.save()
        self.publish({"type": "department.state", "department": wire(dept)})

    def _item_changed(self, item: Item) -> None:
        self.publish({"type": "item.state", "item": wire(item)})
