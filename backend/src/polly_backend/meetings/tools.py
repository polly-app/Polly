"""The `polly-meeting` tools a meeting agent has, and the one place a call is carried out. A call
reaches only the caller's own meeting: the meeting and the agent come from the tool server the
backend started for the meeting session, never from the arguments."""

from typing import Any

from .models import BOARD_LIMIT, NOTES_LIMIT, TITLE_LIMIT
from .service import MeetingError, MeetingService


class ToolError(Exception):
    pass


def _schema(required: list[str], **props: dict) -> dict:
    return {"type": "object", "properties": props, "required": required, "additionalProperties": False}


_SCREEN = {
    "type": "integer",
    "minimum": 1,
    "maximum": 4,
    "description": "1 is the big front screen, 2 and 3 the sides, 4 the back.",
}

TOOLS: dict[str, tuple[str, dict]] = {
    "meeting_context": (
        ("The meeting now: its brief (title, goal, agenda), the host, who is here (names), what "
        "each screen shows, the last chat lines and what the host attached. Call it before you "
        "answer about the room."),
        _schema([]),
    ),
    "put_board": (
        ("Put a board on a meeting screen for everyone in the room. Leave out `screen` and it goes "
        "on a free screen (the front one first, never over someone's share or another board while "
        "a screen is free); give `screen` only when someone asked for that screen or you update "
        "the board already on it. Write it in the space kit with a board template (see your "
        "meeting brief for the templates). A board on a screen someone shares waits under the share."),
        _schema(
            ["title", "html"],
            screen={**_SCREEN, "description": "Only when asked for a screen, or to update the board on it. 1 is the big front screen, 2 and 3 the sides, 4 the back."},
            title={"type": "string", "maxLength": TITLE_LIMIT, "description": "Short, like a slide title."},
            html={
                "type": "string",
                "maxLength": BOARD_LIMIT,
                "description": "The content of the page's <body>: a board template filled in, or HTML within the kit. At most 200 KB.",
            },
        ),
    ),
    "clear_board": ("Take the board down from a meeting screen.", _schema(["screen"], screen=_SCREEN)),
    "write_notes": (
        ("Keep the meeting's running notes draft (Markdown): what was discussed, decided and "
        "assigned. Replaces the draft each time, so send all of it. Not shown on the screens."),
        _schema(["markdown"], markdown={"type": "string", "maxLength": NOTES_LIMIT}),
    ),
}


def tools_list() -> list[dict]:
    return [{"name": n, "description": d, "inputSchema": s} for n, (d, s) in TOOLS.items()]


def call(svc: MeetingService, meeting_id: str, agent_id: str, name: str, args: dict[str, Any]) -> Any:
    try:
        if name not in TOOLS:
            raise ToolError(f"There is no meeting tool called {name!r}.")
        record = svc.caller(meeting_id, agent_id)
        if name == "meeting_context":
            return svc.context(record)
        if name == "put_board":
            return svc.put_board(record, args.get("screen"), args.get("title"), args.get("html"))
        if name == "clear_board":
            return svc.clear_board(record, args.get("screen"))
        return svc.write_notes(record, args.get("markdown"))
    except MeetingError as e:
        raise ToolError(str(e)) from e
