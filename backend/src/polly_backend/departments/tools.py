"""The tools agents get from the kit, and the one place a tool call is carried out.

Who is calling comes from a per-agent secret the tool server carries (like connected apps), not
from an id it sends. A team's Lead gets the Lead tools. A resident gets the tools its kind lists
(narrowed by its own `tools` in config), minus any that cannot run on this Mac; it acts only in
its own department. While a studio that makes designs is on the island, every agent also gets the
read-only design tools (`design/tools.py`, "staff"). An engine refusal comes back as its one line,
unchanged."""

import asyncio
from typing import Any

from . import jobs, motion, notes, registry, rules, studio
from .design.tools import TOOLS as _DESIGN_TOOLS
from .engine.refusal import Refusal
from .models import ITEM_KINDS, Format, Item, wire
from .service import DepartmentService, KitError, NotFound
from .tool_table import Run, Tool, _schema

__all__ = ["TOOLS", "Run", "Tool", "_schema", "call", "listing", "role_of", "tools_for"]

_STR = {"type": "string"}
_INT = {"type": "integer", "minimum": 1}
_NUM = {"type": "number", "minimum": 0}
_BOOL = {"type": "boolean"}
_KIND = {"type": "string", "enum": list(ITEM_KINDS)}
_MOMENTS = {"type": "array", "items": {"type": "number", "minimum": 0}, "minItems": 1, "maxItems": 8}
_STEPS = {"type": "array", "items": {"type": "object"}, "minItems": 1, "maxItems": 200}




def _item_row(svc: DepartmentService, item: Item) -> dict:
    if item.kind == "design":
        return {
            "itemId": item.id,
            "jobId": item.jobId,
            "kind": item.kind,
            "version": item.version,
            "state": item.state,
            "brief": item.brief,
            "comment": item.comment,
            "design": f"design:{item.id}",
            "reason": item.reason,
        }
    path = svc.file_of(item)
    row = {
        "itemId": item.id,
        "jobId": item.jobId,
        "kind": item.kind,
        "version": item.version,
        "state": item.state,
        "brief": item.brief,
        "comment": item.comment,
        "file": str(path) if path else "",
        "reason": item.reason,
    }
    if studio.has_page(svc, item):
        row["page"] = str(studio.folder(svc, item) / studio.ENTRY)
    if item.notes:
        row["notes"] = len(item.notes)
    return row


def _own_job(svc: DepartmentService, agent_id: str, job_id: str):
    dept = svc.department_of(agent_id)
    job = svc.store.jobs.get(job_id)
    if dept is None or job is None or job.departmentId != dept.id:
        raise NotFound("There is no job with that id in your department.")
    if job.status != "making":
        raise KitError("This job is not being made now.")
    return dept, job


async def _generate(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept, job = _own_job(svc, agent_id, str(args["job_id"]))
    if (job.workKind or svc.kind_of(dept).itemKind) == "design":
        # Pictures to use in designs, not results of the job.
        from .design import tools as design_tools

        return await design_tools.pictures(svc, dept, str(args["brief"]).strip() or job.brief, int(args.get("count") or 1))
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


# --- The Media Studio's loop ------------------------------------------------------------------


async def _write_plan(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, job = _own_job(svc, agent_id, str(args["job_id"]))
    job.plan = str(args["plan"]).strip()[:4000]
    svc.store.save()
    svc.publish({"type": "job.state", "job": wire(job)})
    return {"jobId": job.id, "plan": job.plan, "note": "Saved with the job. Now assign the parts."}


async def _assign(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept, job = _own_job(svc, agent_id, str(args["job_id"]))
    kind = svc.kind_of(dept)
    want = " ".join(str(args["resident"]).split()).lower()[:80]
    who = next(
        (
            (rid, spec)
            for rid, spec in zip(dept.residentIds, kind.residents, strict=False)
            if want in (spec.name.lower(), spec.title.lower())
        ),
        None,
    )
    if who is None:
        names = ", ".join(f"{s.name} ({s.title})" for s in kind.residents)
        raise KitError(f"There is no resident called {want!r}. The studio has {names}.")
    rid, spec = who
    if rid == agent_id:
        raise KitError("Make your own part yourself; assign parts to the others.")
    if not svc.residents.available(rid):
        raise KitError(f"{spec.name} cannot work right now. Make the part yourself or try later.")
    part = str(args["part"]).strip()[:2000]
    text = "\n".join(
        [
            f"Job {job.id} for the {dept.name}: the producer gives you a part of it.",
            f"Your part: {rules.quote(part, 2000)}",
            f"The job's brief: {rules.quote(job.brief, 2000)}",
            *jobs.describe_work(svc, job),
            f"Make it with your studio tools and job_id {job.id}. When it is rendered, stop.",
        ]
    )
    turn = svc.residents.prompt(rid, text)
    if turn is not None:
        svc.track_turn(job, turn)
    return {"assigned": spec.name, "title": spec.title, "note": "They are on it. You are told when every part is made."}


def _number(value: object) -> float | None:
    if value in (None, ""):
        return None
    return float(value)  # type: ignore[arg-type]


async def _new_composition(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, job = _own_job(svc, agent_id, str(args["job_id"]))
    return studio.new_composition(
        svc,
        agent_id,
        job,
        str(args.get("kind") or ""),
        str(args.get("title") or ""),
        str(args.get("format") or ""),
        _number(args.get("seconds")),
    )


async def _check(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    text = args.get("html")
    return await studio.check(svc, item, str(text) if text is not None else None, str(args.get("file") or ""))


async def _stills(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    return await studio.stills(svc, item, args["at"])


async def _render(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    studio.being_made(svc, item)
    await studio.render(svc, item, pdf=bool(args.get("pdf")), help_text=str(args.get("help") or ""), by=agent_id)
    row = _item_row(svc, item)
    row["note"] = "On the canvas for review."
    return row


async def _play_test(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    return await studio.play_test(svc, item, args["steps"])


async def _voice_over(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    return await studio.voice_over(
        svc,
        agent_id,
        str(args["text"]),
        item_id=str(args.get("item_id") or ""),
        job_id=str(args.get("job_id") or ""),
        voice=str(args.get("voice") or ""),
    )


async def _captions(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    return await studio.captions(svc, item, str(args.get("format") or "srt"))


async def _audio_check(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    _, item = studio.own_item(svc, agent_id, str(args["item_id"]))
    return await studio.audio_check(svc, item)


async def _make_music(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    raise KitError(studio.not_set_up("Music tracks"))


async def _sound_effect(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    raise KitError(studio.not_set_up("Sound effects"))


async def _notes_for(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    return notes.for_maker(svc, agent_id, str(args["item_id"]))


async def _mark_note(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    note = notes.mark(svc, agent_id, str(args["note_id"]), bool(args.get("dealt")), str(args.get("reply") or ""))
    return {"noteId": note.id, "state": note.state}


async def _render_motion(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    dept = svc.department_of(agent_id)
    if dept is None:
        raise KitError("You do not work in a department.")
    _, job = _own_job(svc, agent_id, str(args["job_id"]))
    return await motion.render_item(svc, dept, job, agent_id, str(args["brief"]), str(args["composition"]))


async def _send_job(svc: DepartmentService, agent_id: str, args: dict) -> dict:
    count = int(args.get("count") or 1)
    fmt = None
    if args.get("width") or args.get("height") or args.get("seconds"):
        fmt = Format(
            width=int(args.get("width") or 1920),
            height=int(args.get("height") or 1080),
            seconds=_number(args.get("seconds")),
        )
    return jobs.lead_send(
        svc,
        agent_id,
        str(args["department"]),
        str(args["brief"]),
        count,
        work_kind=args.get("kind") or None,
        fmt=fmt,
    )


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
            "Send a job to a department by name (for example \"Media Studio\"): a brief and a "
            "count, and optionally the kind of work (poster, video, clip, audio, game) and its "
            "size and length. Returns a job id. The user may have to say yes first. You are told "
            "when it is done, with the approved files' paths.",
            _schema(
                ["department", "brief"],
                department=_STR,
                brief=_STR,
                count=_INT,
                kind=_KIND,
                width=_INT,
                height=_INT,
                seconds=_NUM,
            ),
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
            "write_plan",
            "resident",
            "Save the job's short plan: for each result, what it is, its scenes, length, format "
            "and style. Kept with the job and shown to everyone working on it.",
            _schema(["job_id", "plan"], job_id=_STR, plan=_STR),
            _write_plan,
        ),
        Tool(
            "assign",
            "resident",
            "Give a part of a job to another resident, by name or role (\"Motion designer\"). "
            "They get the part, the brief, the plan and the inputs, and make it with their tools.",
            _schema(["job_id", "resident", "part"], job_id=_STR, resident=_STR, part=_STR),
            _assign,
        ),
        Tool(
            "new_composition",
            "resident",
            "Start a result for a job as a composition (kind video, clip, poster or game) from the "
            "studio's template. Format is a name (Square, Story, Landscape) or WIDTHxHEIGHT; "
            "seconds is the length of a video or clip. Returns the item_id, its folder and its "
            "page to write.",
            _schema(["job_id"], job_id=_STR, kind=_KIND, title=_STR, format=_STR, seconds=_NUM),
            _new_composition,
        ),
        Tool(
            "check",
            "resident",
            "Save the composition (send html, and file for another file than index.html) and run "
            "the quick checks: size, length, nothing from the internet, text cut off, safe "
            "areas, contrast. Answers ok with warnings, or one REFUSED line saying what to fix.",
            _schema(["item_id"], item_id=_STR, html=_STR, file=_STR),
            _check,
        ),
        Tool(
            "stills",
            "resident",
            "Pictures of the composition at the given moments (seconds), to look at before you "
            "render. Returns the files.",
            _schema(["item_id", "at"], item_id=_STR, at=_MOMENTS),
            _stills,
        ),
        Tool(
            "render",
            "resident",
            "Render the result: checks, the render (mp4 and webm for video, png for a poster and "
            "pdf when asked, the playable page for a game), file checks and the render report. "
            "It lands on the canvas for review. A game needs help: short controls help.",
            _schema(["item_id"], item_id=_STR, pdf=_BOOL, help=_STR),
            _render,
        ),
        Tool(
            "play_test",
            "resident",
            "Play a game without a screen: steps of {\"press\": key, \"ms\": hold}, "
            "{\"click\": [x, y]} (0 to 1), {\"type\": text}, {\"wait\": ms}, {\"seek\": "
            "seconds} and {\"snap\": name}. Returns the snapshots and any errors.",
            _schema(["item_id", "steps"], item_id=_STR, steps=_STEPS),
            _play_test,
        ),
        Tool(
            "voice_over",
            "resident",
            "Speech from text. With item_id of a video or clip being made: a voice file in its "
            "folder to use in the composition. With job_id (or item_id of an audio result being "
            "remade): an audio result for review.",
            _schema(["text"], text=_STR, item_id=_STR, job_id=_STR, voice=_STR),
            _voice_over,
        ),
        Tool(
            "captions",
            "resident",
            "Captions from the speech in a result (its render or its voice-over): an srt or vtt "
            "file in its folder, and the words heard.",
            _schema(["item_id"], item_id=_STR, format={"type": "string", "enum": ["srt", "vtt"]}),
            _captions,
        ),
        Tool(
            "audio_check",
            "resident",
            "Loudness (in LUFS and plain words) and beats of a result's sound.",
            _schema(["item_id"], item_id=_STR),
            _audio_check,
        ),
        Tool(
            "make_music",
            "resident",
            "Make a music track. Not set up yet: it says so.",
            _schema([], brief=_STR, seconds=_NUM),
            _make_music,
        ),
        Tool(
            "sound_effect",
            "resident",
            "Make a sound effect. Not set up yet: it says so.",
            _schema([], brief=_STR),
            _sound_effect,
        ),
        Tool(
            "notes_for",
            "resident",
            "The user's notes on a result and its earlier versions: moment (or the stretch "
            "from `at` to `to`), spot, element, a drawing's box (circled on the frame's picture), "
            "a timeline edit to apply (split, delete, move, trim, speed, volume), words, the "
            "frame's picture, and whether each was dealt with. A note that `reopens` another "
            "was not fixed by the last version.",
            _schema(["item_id"], item_id=_STR),
            _notes_for,
        ),
        Tool(
            "mark_note",
            "resident",
            "Mark a note dealt with (dealt true) or not (dealt false, with reply saying why) in "
            "the new version.",
            _schema(["note_id", "dealt"], note_id=_STR, dealt=_BOOL, reply=_STR),
            _mark_note,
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


def _staff_tools(svc: DepartmentService) -> list[Tool]:
    """The read-only design tools, while a studio that makes designs is on the island."""
    from .design import kit as design_kit

    if not design_kit.makes_designs(svc):
        return []
    return [t for t in TOOLS.values() if t.who == "staff"]


def role_of(svc: DepartmentService, agent_id: str) -> str | None:
    if svc.department_of(agent_id) is not None:
        return "resident"
    if svc.teams.lead_team(agent_id) is not None:
        return "lead"
    if _staff_tools(svc):
        return "staff"
    return None


def tools_for(svc: DepartmentService, agent_id: str) -> list[Tool]:
    role = role_of(svc, agent_id)
    staff = _staff_tools(svc)
    if role == "lead":
        return [t for t in TOOLS.values() if t.who == "lead"] + staff
    if role == "resident":
        dept = svc.department_of(agent_id)
        assert dept is not None
        listed = svc.kind_of(dept).tools
        spec = svc.spec_of(agent_id)
        if spec is not None and spec.tools is not None:
            listed = [n for n in listed if n in spec.tools]
        own = [
            TOOLS[n]
            for n in listed
            if n in TOOLS and TOOLS[n].who in ("resident", "staff") and TOOLS[n].available()
        ]
        return own + [t for t in staff if t not in own]
    if role == "staff":
        return staff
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
    missing = [
        k
        for k in tool.schema["required"]
        if args.get(k) is None or (not isinstance(args.get(k), bool | int | float | list) and not str(args.get(k)).strip())
    ]
    if missing:
        raise KitError(f"Missing arguments: {', '.join(missing)}.")
    try:
        return await tool.run(svc, agent_id, args)
    except Refusal as r:
        raise KitError(r.line) from None
    except (TypeError, ValueError) as e:
        raise KitError(f"Bad arguments: {e}") from e
    except asyncio.CancelledError:
        raise KitError("The department was removed.") from None


# The design tools (`design/tools.py`) join the table.
TOOLS.update({t.name: t for t in _DESIGN_TOOLS})
