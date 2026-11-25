"""The space tools an agent has, the one place a tool call is carried out, and what every session
is told about spaces. A call reaches only the caller's own spaces and its team's (a team or a
department, by the agent's `team_id`): the agent comes from the tool server the backend started
for it, never from the arguments."""

from typing import Any

from pydantic import ValidationError

from ..agents.models import AgentRecord
from .models import EDITS_LIMIT, HTML_LIMIT, NOTE_LIMIT, TITLE_LIMIT, Edit, SpaceKind, SpaceMeta
from .service import SpaceError, SpaceService


class ToolError(Exception):
    pass


_SPACE = {
    "type": "string",
    "enum": ["mine", "team"],
    "description": "`mine` (default): your own spaces. `team`: the ones your team or department "
    "shares.",
}
_PAGE = {
    "type": "string",
    "description": "A space id from space_list. Leave it out for the main space of `space`.",
}
_TITLE = {"type": "string", "maxLength": TITLE_LIMIT, "description": "Short, like a page title."}
_NOTE = {
    "type": "string",
    "maxLength": NOTE_LIMIT,
    "description": "One line on what changed, shown to the user in your chat.",
}


def _schema(required: list[str], **props: dict) -> dict:
    return {
        "type": "object",
        "properties": props,
        "required": required,
        "additionalProperties": False,
    }


TOOLS: dict[str, tuple[str, dict]] = {
    "space_list": (
        (
            "List your spaces and your team's: id, title, summary, which is main, version and "
            "when it changed. Pass an id as `page` to read, write or edit one that is not main."
        ),
        _schema([]),
    ),
    "space_read": (
        (
            "Read a space: its HTML, title, version and what the user saved in it (Polly.state). "
            "Read it before you change it."
        ),
        _schema([], space=_SPACE, page=_PAGE),
    ),
    "space_write": (
        (
            "Write a whole space, replacing the page: for a redesign, or with `new: true` for a "
            "separate space the user asked for. Without `page` or `new` it writes the main space "
            "(and makes it if there is none). To change part of a space, use space_edit so the "
            "rest stays as it is."
        ),
        _schema(
            ["html"],
            html={
                "type": "string",
                "maxLength": HTML_LIMIT,
                "description": "The content of the page's <body>: HTML with <style> and "
                "<script> as needed.",
            },
            title=_TITLE,
            note=_NOTE,
            space=_SPACE,
            page={**_PAGE, "description": "A space id from space_list: replace that space."},
            new={
                "type": "boolean",
                "description": "Make another space next to the ones there are (a `title` is "
                "needed). Only when the user asks for something separate.",
            },
        ),
    ),
    "space_edit": (
        (
            "Change part of a space with exact find-and-replace edits, applied in order. Each "
            "find must match the page exactly once; otherwise nothing changes."
        ),
        _schema(
            ["edits"],
            edits={
                "type": "array",
                "maxItems": EDITS_LIMIT,
                "items": {
                    "type": "object",
                    "properties": {"find": {"type": "string"}, "replace": {"type": "string"}},
                    "required": ["find", "replace"],
                    "additionalProperties": False,
                },
            },
            title=_TITLE,
            note=_NOTE,
            space=_SPACE,
            page=_PAGE,
        ),
    ),
}


def tools_list() -> list[dict]:
    return [{"name": n, "description": d, "inputSchema": s} for n, (d, s) in TOOLS.items()]


def target(record: AgentRecord, args: dict) -> tuple[str, SpaceKind]:
    """The owner a call is about: the caller itself, or its team or department."""
    if args.get("space", "mine") == "team":
        if not record.team_id:
            raise ToolError(
                "You are not on a team or in a department, so there is no shared space. Use "
                'your own (space: "mine").'
            )
        return record.team_id, "group"
    return record.id, "agent"


def page_of(svc: SpaceService, record: AgentRecord, page: Any) -> SpaceMeta:
    """A space named by id, when it is the caller's own or its team's."""
    meta = svc.meta(page) if isinstance(page, str) and page else None
    if meta is None or meta.owner_id not in {record.id, record.team_id}:
        raise ToolError(
            f"{page!r} is not one of your spaces or your team's. See them with space_list."
        )
    return meta


def _listed(meta: SpaceMeta) -> dict:
    return {
        "id": meta.id,
        "title": meta.title,
        "summary": meta.summary,
        "main": meta.main,
        "version": meta.version,
        "updatedAt": meta.updated_at,
    }


SHOWN = (
    "The user sees it in your chat and the tablet; office screens show its title, first "
    "paragraph and data-stat numbers."
)


def call(svc: SpaceService, record: AgentRecord, name: str, args: dict[str, Any]) -> Any:
    try:
        if name not in TOOLS:
            raise ToolError(f"There is no space tool called {name!r}.")
        if name == "space_list":
            out: dict[str, Any] = {"mine": [_listed(m) for m in svc.of_owner(record.id)]}
            if record.team_id:
                out["team"] = [_listed(m) for m in svc.of_owner(record.team_id)]
            return out
        owner_id, kind = target(record, args)
        page, new = args.get("page"), bool(args.get("new"))
        if page and new:
            raise ToolError("Give `page` to change a space, or `new: true` to make one; not both.")
        if page:
            chosen: SpaceMeta | None = page_of(svc, record, page)
            owner_id, kind = chosen.owner_id, chosen.kind
        else:
            chosen = None if new else svc.main_of(owner_id)
        which = "mine" if owner_id == record.id else "team"
        if name == "space_read":
            space = svc.get(chosen.id) if chosen else None
            if space is None:
                return {"space": which, "exists": False, "hint": "No space yet. Make one with "
                        "space_write."}
            return {
                "space": which,
                "exists": True,
                "id": space.id,
                "main": space.main,
                "title": space.title,
                "version": space.version,
                "updatedAt": space.updated_at,
                "updatedBy": space.updated_by,
                "state": space.state,
                "html": space.html,
            }
        title = args.get("title")
        note = str(args.get("note") or "")
        if name == "space_write":
            if new and not (isinstance(title, str) and title.strip()):
                raise ToolError("A new space needs a `title`.")
            meta = svc.write(
                owner_id,
                kind,
                str(args.get("html", "")),
                by=record.id,
                space_id=chosen.id if chosen else None,
                title=title,
                note=note,
            )
        else:
            if chosen is None:
                raise ToolError("There is no space yet. Make it with space_write first.")
            raw = args.get("edits")
            if not isinstance(raw, list):
                raise ToolError("`edits` must be a list of {find, replace}.")
            edits = [Edit.model_validate(e) for e in raw]
            meta = svc.edit(chosen.id, edits, by=record.id, title=title, note=note)
        return {
            "space": which,
            "id": meta.id,
            "main": meta.main,
            "version": meta.version,
            "title": meta.title,
            "summary": meta.summary,
            "highlights": [h.wire() for h in meta.highlights],
            "shown": SHOWN,
        }
    except (SpaceError, ToolError) as e:
        raise ToolError(str(e)) from e
    except (ValidationError, KeyError, ValueError, TypeError) as e:
        raise ToolError(str(e).splitlines()[0]) from e


HOW_TO = """Your spaces (the `polly-spaces` tools): pages of your own that the user opens from your
chat and can put on the office's wall screens. Use them for what the user comes back to or shares:
a weekly report, a dashboard, a tracker, a plan, a calculator, an explainer. You may keep several,
one per purpose; the main one is what the screens and your chat show first. Make a new one
(space_write with new: true) only when the user asks for something separate; otherwise improve the
one there is: space_list shows them, space_read one first, change parts with space_edit, and use
space_write only for a redesign. Pass `page` (an id from space_list) for a space that is not main.
Give each change a short note.
How to write it: the content of <body>, HTML with <style> and <script> as needed. It runs offline
in a sandbox: no network, no outside scripts, fonts or images (inline SVG and data: images work).
Polly's styles are already in: .card, .grid, .stats with .stat, .badge (good, warn, bad), .muted,
table, button, input, select and input[type=range]. Charts: <div data-chart='{"type":"bar",
"labels":["Mon","Tue"],"series":[{"name":"Done","values":[3,5]}]}'></div> (bar, line or donut).
Put data-stat="Label" on the element holding just a key number (<b data-stat="Open tasks">12</b>):
office screens show up to four from afar, with the first <h1> and the first <p>. Keep what the user
types or ticks with Polly.state.get(key) and Polly.state.set(key, value); space_read shows it."""

TEAM_LINE = """Your team or department shares spaces too (space: "team") that all of you keep: its
tracker, status and what is decided, in its main space unless the user asked for a separate one.
Read one before changing it, and change only your part."""


def preamble(record: AgentRecord) -> str:
    return HOW_TO + ("\n" + TEAM_LINE if record.team_id else "")
