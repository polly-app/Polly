"""The tools team agents get, and the one place a tool call is carried out.

The same list feeds the MCP server (`mcp_server.py`) and the HTTP route it calls. The Chief of
Staff proposes teams with its own `polly` tools (`chief/mcp_server.py`), not these."""

from typing import Any

from .service import TeamError, TeamService

_STR = {"type": "string"}

TIMING = {
    "type": "object",
    "description": (
        'When it runs, in the Mac\'s local time. every: "minutes" (interval 15-720), "hours" '
        '(interval 1-24), "day", "weekdays", "week" (with days, 0 = Monday .. 6 = Sunday) or '
        '"month" (with dayOfMonth). at: "HH:MM", 24-hour clock.'
    ),
    "properties": {
        "every": {"enum": ["minutes", "hours", "day", "weekdays", "week", "month"]},
        "interval": {"type": "integer"},
        "at": _STR,
        "days": {"type": "array", "items": {"type": "integer"}},
        "dayOfMonth": {"type": "integer"},
    },
    "required": ["every"],
}


def _schema(required: list[str], **props: dict) -> dict:
    return {
        "type": "object",
        "properties": props,
        "required": required,
        "additionalProperties": False,
    }


# name -> (who may call it, description, input schema)
TOOLS: dict[str, tuple[tuple[str, ...], str, dict]] = {
    "team_info": (
        ("lead", "member"),
        (
            "Your team: its goal and floor, everyone on it with their @tag, role, what they do, "
            "where they work and their apps, and the team's routine."
        ),
        _schema([]),
    ),
    "team_read": (
        ("lead", "member"),
        "The team chat's latest messages, oldest first (default 30, at most 200).",
        _schema([], limit={"type": "integer"}),
    ),
    "team_say": (
        ("lead", "member"),
        (
            "Post in the team chat now, while you work (a progress note, a hand-over). Tag "
            "people with @Name to wake them. Your reply at the end of a turn is posted anyway, so "
            "use this only for something that should not wait; then do not repeat it."
        ),
        _schema(["text"], text=_STR),
    ),
    "set_routine": (
        ("lead", "member"),
        (
            "Set the team's one routine (it replaces any routine the team has): a message that "
            "comes into the team chat on a schedule and wakes who it is for. Only for work that "
            "really has to happen on a schedule."
        ),
        _schema(
            ["name", "message", "timing"],
            name={**_STR, "description": "A short name, e.g. 'Callback check'."},
            message={**_STR, "description": "What to do each time."},
            timing=TIMING,
            who={
                "type": "array",
                "items": _STR,
                "description": "Names of who acts on it. Left out: the Lead.",
            },
        ),
    ),
    "remove_routine": (
        ("lead", "member"),
        "Remove the team's routine.",
        _schema([]),
    ),
    "report_to_chief": (
        ("lead",),
        (
            "Report to the Chief of Staff when the goal is done (or a big part of it): what the "
            "team made and where it is. The Chief tells the user. It also shows in the chat."
        ),
        _schema(["summary"], summary=_STR),
    ),
}


def role_of(service: TeamService, agent_id: str) -> str | None:
    team = service.team_of(agent_id)
    if team is None:
        return None
    return "lead" if team.leadId == agent_id else "member"


def tools_for(service: TeamService, agent_id: str) -> list[dict]:
    """The MCP tool list for one agent: only the tools its role may call."""
    role = role_of(service, agent_id)
    return [
        {"name": name, "description": desc, "inputSchema": schema}
        for name, (roles, desc, schema) in TOOLS.items()
        if role in roles
    ]


def call_tool(service: TeamService, agent_id: str, name: str, args: dict) -> Any:
    if name not in TOOLS:
        raise TeamError(f"There is no tool called {name}.")
    roles = TOOLS[name][0]
    if role_of(service, agent_id) not in roles:
        raise TeamError(f"{name} is not one of your tools.")
    if name == "team_info":
        return service.team_info(agent_id)
    if name == "team_read":
        return service.team_read(agent_id, args.get("limit", 30))
    if name == "team_say":
        return service.team_say(agent_id, str(args.get("text", "")))
    if name == "set_routine":
        return service.agent_set_routine(agent_id, args)
    if name == "remove_routine":
        return service.agent_remove_routine(agent_id)
    if name == "report_to_chief":
        return service.report_to_chief(agent_id, str(args.get("summary", "")))
    raise TeamError(f"There is no tool called {name}.")
