"""The tools agents get from the kit, and the one place a tool call is carried out.

Who is calling comes from a per-agent secret the tool server carries (like connected apps), not
from an id it sends. A team's Lead gets the Lead tools. A resident gets the tools its kind lists,
minus any that cannot run on this Mac; it acts only in its own department."""

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from . import jobs, motion, registry, rules
from .models import Item
from .service import DepartmentService, KitError, NotFound

_STR = {"type": "string"}
_INT = {"type": "integer", "minimum": 1}


def _schema(required: list[str], **props: dict) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


Run = Callable[[DepartmentService, str, dict], Awaitable[Any]]


@dataclass(frozen=True)
class Tool:
    name: str
    who: str  # "lead" or "resident"
    description: str
    schema: dict
    run: Run
    # Whether it can run on this Mac now (a program it needs is there).
    available: Callable[[], bool] = field(default=lambda: True)


def _item_row(svc: DepartmentService, item: Item) -> dict:
    path = svc.file_of(item)
    return {
        "itemId": item.id,
        "jobId": item.jobId,
        "version": item.version,
        "state": item.state,
        "brief": item.brief,
        "comment": item.comment,
        "file": str(path) if path else "",
        "reason": item.reason,
    }


def _own_job(svc: DepartmentService, agent_id: str, job_id: str):
    dept = svc.department_of(agent_id)
    job = svc.store.jobs.get(job_id)
    if dept is None or job is None or job.departmentId != dept.id:
        raise NotFound("There is no job with that id in your department.")
    if job.status != "making":
        raise KitError("This job is not being made now.")
    return dept, job


async def _generate(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, job = _own_job(svc, agent_id, str(args["job_id"]))
    left = job.count - rules.first_versions(svc.store.items_of_job(job.id))
    if left <= 0:
        raise KitError("This job already has all its pictures. Stop here; the user reviews them.")
    n = max(1, min(int(args.get("count") or left), left))
    brief = str(args["brief"]).strip() or job.brief
    items = svc.new_items(job, brief, n, by=agent_id)
    await svc.make_all(items, brief)
    return {"items": [_item_row(svc, i) for i in items], "note": "On the canvas for review."}


async def _remake(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept = svc.department_of(agent_id)
    item = svc.store.items.get(str(args["item_id"]))
    if dept is None or item is None or item.departmentId != dept.id:
        raise NotFound("There is no item with that id in your department.")
    if item.state != "making" or item.versionOf is None:
        raise KitError("That item is not waiting for a new version.")
    if item.id in svc.making:
        raise KitError("That version is being made already.")
    await svc.make(item, str(args["brief"]).strip() or item.brief, by=agent_id)
    return _item_row(svc, item)


async def _list_items(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept = svc.department_of(agent_id)
    if dept is None:
        raise KitError("You do not work in a department.")
    job_id = args.get("job_id")
    items = [i for i in svc.store.items_of(dept.id) if not job_id or i.jobId == job_id]
    return {"items": [_item_row(svc, i) for i in items[-40:]]}


async def _render_motion(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept = svc.department_of(agent_id)
    if dept is None:
        raise KitError("You do not work in a department.")
    _, job = _own_job(svc, agent_id, str(args["job_id"]))
    return await motion.render_item(svc, dept, job, agent_id, str(args["brief"]), str(args["composition"]))


async def _send_job(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    count = int(args.get("count") or 1)
    return jobs.lead_send(svc, agent_id, str(args["department"]), str(args["brief"]), count)


async def _job_status(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    return jobs.lead_status(svc, agent_id, str(args["job_id"]))


async def _list_departments(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    built = {d.kindId: d for d in svc.store.departments.values()}
    return {
        "departments": [
            {
                "name": k.name,
                "makes": k.makesWhat,
                "summary": k.summary,
                "maxCount": k.maxCount,
                "built": k.id in built,
            }
            for k in registry.kinds()
        ]
    }


TOOLS: dict[str, Tool] = {
    t.name: t
    for t in (
        Tool(
            "list_departments",
            "lead",
            "The departments on the island (built or not), what each makes, and how many at once.",
            _schema([]),
            _list_departments,
        ),
        Tool(
            "send_job",
            "lead",
            "Send a job to a department by name (for example \"Design Studio\"): a brief and a "
            "count. Returns a job id. The user may have to say yes first. You are told when it "
            "is done, with the approved files' paths.",
            _schema(["department", "brief"], department=_STR, brief=_STR, count=_INT),
            _send_job,
        ),
        Tool(
            "job_status",
            "lead",
            "The status of a job your team sent, with each result's state and file path.",
            _schema(["job_id"], job_id=_STR),
            _job_status,
        ),
        Tool(
            "generate_image",
            "resident",
            "Make pictures for a job from a picture brief. They land on the canvas for the user "
            "to review. Count defaults to what the job still needs.",
            _schema(["job_id", "brief"], job_id=_STR, brief=_STR, count=_INT),
            _generate,
        ),
        Tool(
            "remake_image",
            "resident",
            "Make the new version of a picture that was sent back (comment or redo), from a "
            "revised brief. item_id is the new version's id from the message you got.",
            _schema(["item_id", "brief"], item_id=_STR, brief=_STR),
            _remake,
        ),
        Tool(
            "list_items",
            "resident",
            "Your department's latest items (optionally for one job): state, brief, comment and "
            "file path.",
            _schema([], job_id=_STR),
            _list_items,
        ),
        Tool(
            "render_motion",
            "resident",
            "Render a short motion graphic or video for a job on this Mac's GPU with raea. Send "
            "the brief and one complete .tsx composition: import { AbsoluteFill, Composition, "
            "interpolate, registerRoot, useCurrentFrame } from \"raea\", and end with "
            "registerRoot(() => <Composition id=... component=... width={1280} height={720} "
            "fps={30} durationInFrames={...} />). It lands on the canvas as a video for review.",
            _schema(["job_id", "brief", "composition"], job_id=_STR, brief=_STR, composition=_STR),
            _render_motion,
            available=motion.available,
        ),
    )
}


def role_of(svc: DepartmentService, agent_id: str) -> str | None:
    if svc.department_of(agent_id) is not None:
        return "resident"
    if svc.teams.lead_team(agent_id) is not None:
        return "lead"
    return None


def tools_for(svc: DepartmentService, agent_id: str) -> list[Tool]:
    role = role_of(svc, agent_id)
    if role == "lead":
        return [t for t in TOOLS.values() if t.who == "lead"]
    if role == "resident":
        dept = svc.department_of(agent_id)
        assert dept is not None
        listed = svc.kind_of(dept).tools
        return [TOOLS[n] for n in listed if n in TOOLS and TOOLS[n].who == "resident" and TOOLS[n].available()]
    return []


def listing(svc: DepartmentService, agent_id: str) -> list[dict]:
    """In MCP `tools/list` shape."""
    return [
        {"name": t.name, "description": t.description, "inputSchema": t.schema}
        for t in tools_for(svc, agent_id)
    ]


async def call(svc: DepartmentService, agent_id: str, name: str, args: dict[str, Any]) -> Any:
    """Runs one tool for one agent. Raises `KitError` with words the agent can act on."""
    tool = next((t for t in tools_for(svc, agent_id) if t.name == name), None)
    if tool is None:
        raise KitError(f'You may not use "{name}".')
    unknown = set(args) - set(tool.schema["properties"])
    if unknown:
        raise KitError(f"Unknown arguments: {', '.join(sorted(unknown))}.")
    missing = [k for k in tool.schema["required"] if not str(args.get(k) or "").strip()]
    if missing:
        raise KitError(f"Missing arguments: {', '.join(missing)}.")
    try:
        return await tool.run(svc, agent_id, args)
    except (TypeError, ValueError) as e:
        raise KitError(f"Bad arguments: {e}") from e
    except asyncio.CancelledError:
        raise KitError("The department was removed.") from None
