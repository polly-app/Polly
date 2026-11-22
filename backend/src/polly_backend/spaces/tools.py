"""The space tools an agent has, the one place a tool call is carried out, and what every session
is told about spaces. A call reaches only the caller's own space and its team's (a team or a
department, by the agent's `team_id`): the agent comes from the tool server the backend started
for it, never from the arguments."""

from typing import Any

from pydantic import ValidationError

from ..agents.models import AgentRecord
from .models import EDITS_LIMIT, HTML_LIMIT, NOTE_LIMIT, TITLE_LIMIT, Edit, SpaceKind
from .service import SpaceError, SpaceService


class ToolError(Exception):
    pass


_SPACE = {
    "type": "string",
    "enum": ["mine", "team"],
    "description": "`mine` (default): your own space. `team`: the space your team or department "
    "shares.",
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
    "space_read": (
        (
            "Read a space: its HTML, title, version and what the user saved in it (Polly.state). "
            "Read it before you change it."
        ),
        _schema([], space=_SPACE),
    ),
    "space_write": (
        (
            "Write a whole space, replacing the page: for a new space or a redesign. To change "
            "part of it, use space_edit so the rest stays as it is."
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
        ),
    ),
}


def tools_list() -> list[dict]:
    return [{"name": n, "description": d, "inputSchema": s} for n, (d, s) in TOOLS.items()]


def target(record: AgentRecord, args: dict) -> tuple[str, SpaceKind]:
    """The space a call is about: the caller's own, or its team's or department's."""
    if args.get("space", "mine") == "team":
        if not record.team_id:
            raise ToolError(
                "You are not on a team or in a department, so there is no shared space. Use "
                'your own (space: "mine").'
            )
        return record.team_id, "group"
    return record.id, "agent"


SHOWN = (
    "The user sees it in your chat and the tablet; office screens show its title, first "
    "paragraph and data-stat numbers."
)


def call(svc: SpaceService, record: AgentRecord, name: str, args: dict[str, Any]) -> Any:
    try:
        if name not in TOOLS:
            raise ToolError(f"There is no space tool called {name!r}.")
        space_id, kind = target(record, args)
        which = "team" if kind == "group" else "mine"
        if name == "space_read":
            space = svc.get(space_id)
            if space is None:
                return {"space": which, "exists": False, "hint": "No space yet. Make one with "
                        "space_write."}
            return {
                "space": which,
                "exists": True,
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
            meta = svc.write(
                space_id, kind, str(args.get("html", "")), by=record.id, title=title, note=note
            )
        else:
            raw = args.get("edits")
            if not isinstance(raw, list):
                raise ToolError("`edits` must be a list of {find, replace}.")
            edits = [Edit.model_validate(e) for e in raw]
            meta = svc.edit(space_id, edits, by=record.id, title=title, note=note)
        return {
            "space": which,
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


HOW_TO = """Your space (the `polly-spaces` tools): a page of your own that the user opens from your
chat and can put on the office's wall screens. Use it for what the user comes back to or shares: a
weekly report, a dashboard, a tracker, a plan, a calculator, an explainer. Keep one space and make
it better: space_read it first, change parts with space_edit, and use space_write only for a new
page or a redesign. Give each change a short note.
How to write it: the content of <body>, HTML with <style> and <script> as needed. It runs offline
in a sandbox: no network, no outside scripts, fonts or images (inline SVG and data: images work).
Polly's styles are already in: .card, .grid, .stats with .stat, .badge (good, warn, bad), .muted,
table, button, input, select and input[type=range]. Charts: <div data-chart='{"type":"bar",
"labels":["Mon","Tue"],"series":[{"name":"Done","values":[3,5]}]}'></div> (bar, line or donut).
Put data-stat="Label" on the element holding just a key number (<b data-stat="Open tasks">12</b>):
office screens show up to four from afar, with the first <h1> and the first <p>. Keep what the user
types or ticks with Polly.state.get(key) and Polly.state.set(key, value); space_read shows it."""

TEAM_LINE = """Your team or department shares one more space (space: "team") that all of you keep:
its tracker, status and what is decided. Read it before changing it, and change only your part."""


def preamble(record: AgentRecord) -> str:
    return HOW_TO + ("\n" + TEAM_LINE if record.team_id else "")
