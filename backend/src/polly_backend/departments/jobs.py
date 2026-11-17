"""Jobs: a brief and a count, from the user or a team's Lead.

1. A job from a team waits for the user's yes (an ask in Needs you), unless the department lets
   teams use it without asking.
2. Making: the resident who takes jobs gets the brief as a message and makes the results with its
   tools. When its turn ends, anything it did not make is made by the kit, so a job always gets
   its results (and works with no resident able to run).
3. The user reviews the items (`tray.py`). The job is done when every result's newest version is
   approved, or when the user takes them as they are. A Lead is then told, with the file paths.
"""

import asyncio
import contextlib
import logging

from . import makers, rules
from .models import Job, JobFrom
from .service import DepartmentService, KitError, NotFound

log = logging.getLogger("polly.departments")


def create(
    svc: DepartmentService, dept_id: str, source: JobFrom, brief: str, count: int
) -> Job:
    dept = svc.department(dept_id)
    if dept.status != "ready":
        raise KitError(f"The {dept.name} is not ready yet.")
    kind = svc.kind_of(dept)
    reason = rules.check_job(kind, brief, count)
    if reason:
        raise KitError(reason)
    asks_first = source.kind == "team" and not dept.settings.teamsWithoutAsking
    job = Job(
        departmentId=dept.id,
        source=source,
        brief=brief.strip(),
        count=count,
        status="waiting_approval" if asks_first else "making",
    )
    svc.store.jobs[job.id] = job
    svc.store.save()
    svc.publish({"type": "job.state", "job": job.model_dump(by_alias=True)})
    svc.sync_asks()
    if not asks_first:
        start(svc, job)
    return job


def start(svc: DepartmentService, job: Job) -> None:
    svc.spawn(job.departmentId, run(svc, job))


def answer(svc: DepartmentService, job_id: str, allow: bool) -> Job:
    """The user's answer to a team's job."""
    job = svc.job(job_id)
    if job.status != "waiting_approval":
        raise KitError("This job is not waiting for an answer.")
    dept = svc.department(job.departmentId)
    if allow:
        job.status = "making"
        svc.store.save()
        svc.publish({"type": "job.state", "job": job.model_dump(by_alias=True)})
        svc.sync_asks()
        svc.tell_lead(job, f"The user said yes to your job {job.id} for the {dept.name}. "
                      "It is being made now; you will be told when it is done.")
        start(svc, job)
    else:
        svc._set_job(job, "cancelled", "The user said no.")
        svc.tell_lead(job, f"The user said no to your job {job.id} for the {dept.name}. "
                      "Nothing will be made for it.")
    return job


def finish(svc: DepartmentService, job_id: str) -> Job:
    """The user takes the results as they are."""
    job = svc.job(job_id)
    if job.status in ("waiting_approval", "cancelled", "done"):
        raise KitError("This job cannot be finished now.")
    job.takenAsIs = True
    svc.store.save()
    svc.refresh_job(job)
    return job


def _job_message(svc: DepartmentService, job: Job) -> str:
    dept = svc.department(job.departmentId)
    kind = svc.kind_of(dept)
    who = "the user" if job.source.kind == "user" else (job.source.name or "a team")
    return "\n".join(
        [
            f"New job {job.id} for the {dept.name}, from {who}.",
            (
                f"Make {job.count} {kind.makesWhat} for it, with your studio tools and job_id "
                f"{job.id}."
            ),
            f"The brief, as they wrote it: {rules.quote(job.brief, 2000)}",
        ]
    )


async def run(svc: DepartmentService, job: Job) -> None:
    dept = svc.department(job.departmentId)
    kind = svc.kind_of(dept)
    not_ready = makers.ready_message(kind.itemKind)
    if not_ready:
        # Nothing can be made: each result shows the reason and a Retry.
        for item in svc.new_items(job, job.brief, job.count):
            item.state, item.reason = "failed", not_ready
            svc._item_changed(item)
        svc.store.save()
        svc.refresh_job(job)
        return
    lead = next(
        (r for r, spec in zip(dept.residentIds, kind.residents, strict=False) if spec.takesJobs),
        None,
    )
    if lead and svc.residents.available(lead):
        turn = svc.residents.prompt(lead, _job_message(svc, job))
        if turn is not None:
            with contextlib.suppress(Exception):
                await turn
    if job.id not in svc.store.jobs or job.status != "making":
        return
    missing = job.count - rules.first_versions(svc.store.items_of_job(job.id))
    if missing > 0:
        await svc.make_all(svc.new_items(job, job.brief, missing), job.brief)


def lead_send(
    svc: DepartmentService, agent_id: str, department: str, brief: str, count: int
) -> dict:
    """A Lead's `send_job`: the job, or a plain answer the Lead can pass on."""
    team = svc.teams.lead_team(agent_id)
    if team is None:
        raise KitError("Only a team's Lead can send a job to a department.")
    dept = svc.find_by_name(department)
    if dept is None:
        from . import registry

        known = next((k for k in registry.kinds() if rules_match(k.name, k.id, department)), None)
        if known is not None:
            raise KitError(
                f"The {known.name} is not built yet. Ask the user to build it: on the tablet, "
                "press B and choose Build."
            )
        built = ", ".join(d.name for d in svc.store.departments.values()) or "none"
        raise KitError(f'There is no department called "{department}". Built: {built}.')
    job = create(svc, dept.id, JobFrom(kind="team", id=team[0], name=team[1], agentId=agent_id),
                 brief, count)
    note = (
        "The user has to say yes first; you will be told."
        if job.status == "waiting_approval"
        else "It is being made now; you will be told when the user has approved the results."
    )
    return {"jobId": job.id, "status": job.status, "note": note}


def rules_match(name: str, kind_id: str, asked: str) -> bool:
    from .service import _slug

    return _slug(asked) in (_slug(name), _slug(kind_id))


def lead_status(svc: DepartmentService, agent_id: str, job_id: str) -> dict:
    team = svc.teams.lead_team(agent_id)
    job = svc.store.jobs.get(job_id)
    if team is None or job is None or job.source.id != team[0]:
        raise NotFound("There is no job with that id for your team.")
    dept = svc.store.departments.get(job.departmentId)
    folder = svc.folder_of(dept) if dept else None
    items = [
        {
            "state": i.state,
            "version": i.version,
            "file": str(folder / i.file) if folder and i.file else "",
            "reason": i.reason,
        }
        for i in rules.latest(svc.store.items_of_job(job.id))
    ]
    return {"jobId": job.id, "status": job.status, "reason": job.reason, "items": items}


async def wait_idle(svc: DepartmentService) -> None:
    """For tests: until no department work is running."""
    while any(svc._tasks.values()):
        await asyncio.sleep(0.02)
