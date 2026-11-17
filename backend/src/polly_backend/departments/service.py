"""The kit's service: places and removes departments, keeps their jobs and items, makes items,
publishes `department.*`, `job.*` and `item.*` events, and offers the asks that show in Needs you.

Nothing here knows a kind by id: every kind-specific word comes from its config entry. Jobs are in
`jobs.py`, review actions in `tray.py`, the agents' tools in `tools.py`."""

import asyncio
import contextlib
import logging
import re
from collections.abc import Callable, Coroutine
from typing import Any

from . import makers, registry, rules
from .images import ImagesError
from .models import Department, DepartmentKind, DepartmentSettings, Item, Job, now, wire
from .ports import AppGrants, Residents, Teams
from .store import DepartmentStore

log = logging.getLogger("polly.departments")

JOB_ASK = "deptjob-"
REVIEW_ASK = "deptreview-"


class KitError(Exception):
    """A request the kit refuses, with a sentence the user or the agent can act on."""


class NotFound(KitError):
    pass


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
        self._asks: dict[str, dict] = {}
        self._repair()
        self._asks = {a["id"]: a for a in self._current_asks()}

    def _repair(self) -> None:
        """After a restart: a job that never got all its results gets failed ones to retry."""
        changed = False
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
        for dept in self.store.departments.values():
            if want in (_slug(dept.name), _slug(dept.kindId)):
                return dept
        return None

    def department_of(self, agent_id: str) -> Department | None:
        return next(
            (d for d in self.store.departments.values() if agent_id in d.residentIds), None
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
        }

    # --- Place and remove ----------------------------------------------------------------------

    async def place(self, kind_id: str, plot_id: str) -> Department:
        kind = registry.find(kind_id)
        reason = rules.can_place(kind, plot_id, list(self.store.departments.values()))
        if reason:
            raise KitError(reason)
        assert kind is not None
        dept = Department(kindId=kind.id, plotId=plot_id, name=kind.name)
        self.store.departments[dept.id] = dept
        self.store.folder(kind.workspace)
        self._dept_changed(dept)
        try:
            for spec in kind.residents:
                instructions = "\n\n".join(
                    part
                    for part in (
                        kind.knowHow.strip(),
                        f"Your role: {spec.title}.",
                        spec.instructions.strip(),
                    )
                    if part
                )
                agent_id = self.residents.hire(
                    spec.name, spec.harness or self.default_harness, instructions, dept.id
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

    async def remove(self, dept_id: str) -> None:
        """Stops the residents, removes them from staff, cancels open jobs (Leads are told),
        removes its grants and clears the plot. Its files stay on disk."""
        dept = self.department(dept_id)
        dept.status = "removing"
        self._dept_changed(dept)
        for job in self.store.jobs_of(dept.id):
            if job.status not in ("done", "cancelled"):
                self._set_job(job, "cancelled", f"The {dept.name} was removed.")
                self.tell_lead(job, f"The {dept.name} was removed, so your job {job.id} was "
                               "cancelled. Nothing more will come from it.")
        await self._take_down(dept)

    async def _take_down(self, dept: Department) -> None:
        for task in self._tasks.pop(dept.id, set()):
            task.cancel()
        for agent_id in list(dept.residentIds):
            with contextlib.suppress(Exception):
                await self.residents.remove(agent_id)
        self.grants.remove(dept.grantIds)
        for item in self.store.items_of(dept.id):
            self.store.items.pop(item.id, None)
            self.making.discard(item.id)
        for job in self.store.jobs_of(dept.id):
            self.store.jobs.pop(job.id, None)
        self.store.departments.pop(dept.id, None)
        self.store.save()
        self.publish({"type": "department.removed", "id": dept.id, "plotId": dept.plotId})
        self.sync_asks()

    def update_settings(self, dept_id: str, teams_without_asking: bool | None) -> Department:
        dept = self.department(dept_id)
        if teams_without_asking is not None:
            dept.settings = DepartmentSettings(teamsWithoutAsking=teams_without_asking)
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

    def _new_item(self, job: Job, brief: str, *, of: Item | None = None, by: str = "") -> Item:
        dept = self.store.departments[job.departmentId]
        kind = self.kind_of(dept)
        item = Item(jobId=job.id, departmentId=dept.id, kind=kind.itemKind, brief=brief, madeBy=by)
        if of is None:
            item.group = item.id
        else:
            item.group = of.group or of.id
            item.versionOf = of.id
            item.version = rules.next_version(self.store.items_of_job(job.id), of)
        self.store.items[item.id] = item
        return item

    def new_items(self, job: Job, brief: str, n: int, by: str = "") -> list[Item]:
        items = [self._new_item(job, brief, by=by) for _ in range(n)]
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
        reason, never raises."""
        if item.id in self.making:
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
                        "title": f"{who} asks the {dept.name} for {job.count} {kind.makesWhat}",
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
            waiting = [i for i in rules.latest(self.store.items_of_job(job.id)) if i.state == "review"]
            if not waiting:
                continue
            maker = next((i.madeBy for i in waiting if i.madeBy), "")
            asks.append(
                {
                    "id": REVIEW_ASK + job.id,
                    "agentId": maker or (dept.residentIds or [""])[0],
                    "title": f"New {kind.makesWhat} from the {dept.name} are ready for review",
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
            self.publish({"type": "approval.resolved", "id": ask_id, "approvalId": ask_id,
                          "agentId": self._asks[ask_id]["agentId"], "decision": "done"})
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

