"""The tools team agents get, and the one place a tool call is carried out.

The same list feeds the MCP server (`mcp_server.py`) and the HTTP route it calls."""

from typing import Any

from .models import ProposalDraft
from .service import TeamError, TeamService

_STR = {"type": "string"}


def _schema(required: list[str], **props: dict) -> dict:
    return {
        "type": "object",
        "properties": props,
        "required": required,
        "additionalProperties": False,
    }


# name -> (who may call it, description, input schema)
TOOLS: dict[str, tuple[tuple[str, ...], str, dict]] = {
    "propose_team": (
        ("chief",),
        (
            "Draft a team for a goal. The user sees the proposal and approves, edits or rejects it. "
            "Send only the goal to have the rest filled in, or send your own name, members "
            "(exactly one with role lead, 1 to 6 with role member), deliverables and signoffs. "
            "Give a member a studio when the work needs its tools: media-studio for videos, "
            "posters, audio and small games; ui-studio for web and app screens. They sit on the "
            "team's floor in that studio's tower; everyone else, and always the Lead, sits on the "
            "team's floor in the HQ."
        ),
        _schema(
            ["goal"],
            goal=_STR,
            name=_STR,
            members={
                "type": "array",
                "items": _schema(
                    ["name"],
                    name=_STR,
                    role={"enum": ["lead", "member"]},
                    title=_STR,
                    harness=_STR,
                    instructions=_STR,
                    studio={"enum": ["", "media-studio", "ui-studio"]},
                ),
            },
            deliverables={"type": "array", "items": _STR},
            signoffs={"type": "array", "items": _STR},
        ),
    ),
    "list_team": (
        ("lead", "member"),
        (
            "Your team: the goal, the people with their roles, and every task with its owner, "
            "status and result."
        ),
        _schema([]),
    ),
    "assign_task": (
        ("lead",),
        "Lead only. Create a task and hand it to a teammate (by name). They are told at once.",
        _schema(["member", "title"], member=_STR, title=_STR, detail=_STR),
    ),
    "update_task": (
        ("lead", "member"),
        (
            "Change the status (todo, doing, blocked, done) or the note of a task you own. The Lead "
            "may change any task."
        ),
        _schema(
            ["task_id"],
            task_id=_STR,
            status={"enum": ["todo", "doing", "blocked", "done"]},
            note=_STR,
        ),
    ),
    "report_result": (
        ("lead", "member"),
        "Finish a task you own: marks it done, stores the full result and tells the Lead.",
        _schema(["task_id", "result"], task_id=_STR, result=_STR),
    ),
    "message_teammate": (
        ("lead", "member"),
        "Send a message to a teammate (by name). If they are busy it waits for them.",
        _schema(["to", "text"], to=_STR, text=_STR),
    ),
    "request_signoff": (
        ("lead",),
        (
            "Lead only. Ask the user to approve something before the team goes on. The answer "
            "arrives as a message."
        ),
        _schema(["question"], question=_STR, detail=_STR),
    ),
    "deliver": (
        ("lead",),
        (
            "Lead only. Hand the finished work to the user: a short summary and the full result. "
            "Refused while any task is not done."
        ),
        _schema(["summary", "result"], summary=_STR, result=_STR),
    ),
}


def role_of(service: TeamService, agent_id: str) -> str | None:
    team = service.team_of(agent_id)
    if team is not None:
        return "lead" if agent_id == team.leadId else "member"
    agent = service.gateway.get_agent(agent_id)
    return agent.role if agent is not None else None


def tools_for(service: TeamService, agent_id: str) -> list[dict]:
    """The tools this agent may call, in MCP `tools/list` shape."""
    role = role_of(service, agent_id)
    return [
        {"name": name, "description": text, "inputSchema": schema}
        for name, (roles, text, schema) in TOOLS.items()
        if role in roles
    ]


def call_tool(service: TeamService, agent_id: str, name: str, args: dict[str, Any]) -> Any:
    """Runs one tool for one agent. Raises `TeamError` with a message the agent can act on."""
    if name not in TOOLS:
        raise TeamError(f'There is no tool "{name}".')
    roles, _, schema = TOOLS[name]
    if role_of(service, agent_id) not in roles:
        raise TeamError(f'You may not use "{name}".')
    unknown = set(args) - set(schema["properties"])
    if unknown:
        raise TeamError(f"Unknown arguments: {', '.join(sorted(unknown))}.")
    missing = [
        k for k in schema["required"] if not isinstance(args.get(k), str) or not args[k].strip()
    ]
    if missing:
        raise TeamError(f"Missing arguments: {', '.join(missing)}.")
    if name == "propose_team":
        try:
            body = ProposalDraft.model_validate(args)
        except ValueError as e:
            raise TeamError(f"The proposal is not valid: {e}") from e
        return service.propose(body).model_dump()
    if name == "list_team":
        return service.list_team(agent_id)
    result = getattr(service, name)(agent_id, **args)
    return result.model_dump()
