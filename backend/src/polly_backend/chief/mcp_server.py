"""The Chief of Staff's tools, as a stdio MCP server.

Run as `python -m polly_backend.chief.mcp_server` by the Chief's ACP harness. Standard library
only, so it starts fast and needs nothing installed beyond this package. Every tool goes
through the backend's own HTTP routes (`POLLY_URL`, `POLLY_TOKEN` in the environment), so an
agent hired here is created by the contract's `POST /agents` like any other.

MCP over stdio is newline-delimited JSON-RPC 2.0. Only what a tool server needs is handled:
`initialize`, `ping`, `tools/list`, `tools/call`.
"""

import json
import mimetypes
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

SERVER_NAME = "polly"
PROTOCOL_VERSION = "2025-06-18"


class ToolError(Exception):
    pass


_config = {"url": "", "token": ""}


def configure(url: str, token: str) -> None:
    """For use inside the backend process (the scripted Chief), instead of the environment."""
    _config.update(url=url, token=token)


def call_backend(method: str, path: str, body: dict | None = None) -> Any:
    base = (_config["url"] or os.environ.get("POLLY_URL", "")).rstrip("/")
    token = _config["token"] or os.environ.get("POLLY_TOKEN", "")
    if not base or not token:
        raise ToolError("POLLY_URL and POLLY_TOKEN are not set")
    request = urllib.request.Request(
        base + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")[:300]
        raise ToolError(f"{method} {path} failed ({error.code}): {detail}") from error
    except urllib.error.URLError as error:
        raise ToolError(f"cannot reach the Polly backend: {error.reason}") from error


def _brief(agent: dict) -> dict:
    keys = (
        "id",
        "name",
        "title",
        "role",
        "harness",
        "teamId",
        "state",
        "currentTask",
        "instructions",
        "workFolder",
    )
    return {k: agent.get(k) for k in keys}


# Files the Chief can pass on: only ones the boss attached in its chat (copied into its folder,
# under `.polly/attachments/`), at most this many and this big.
FORWARD_LIMIT = 10
FORWARD_BYTES = 50 * 1024 * 1024


def _forwardable(path: str) -> Path:
    p = Path(str(path)).expanduser()
    try:
        real = p.resolve(strict=True)
    except OSError as e:
        raise ToolError(f"there is no file at {path}") from e
    if not real.is_file() or real.parent.name != "attachments" or real.parent.parent.name != ".polly":
        raise ToolError(f"{path} is not a file the boss attached; only those can be passed on")
    if real.stat().st_size > FORWARD_BYTES:
        raise ToolError(f"{real.name} is too big to pass on")
    return real


def _upload(agent_id: str, files: Any) -> list[str]:
    """Copies attached files into another agent's chat; returns their ids for its message."""
    paths = [str(f) for f in (files or []) if str(f).strip()] if isinstance(files, list) else []
    if len(paths) > FORWARD_LIMIT:
        raise ToolError(f"pass on at most {FORWARD_LIMIT} files at once")
    found = [_forwardable(f) for f in paths]
    ids: list[str] = []
    base = (_config["url"] or os.environ.get("POLLY_URL", "")).rstrip("/")
    token = _config["token"] or os.environ.get("POLLY_TOKEN", "")
    for real in found:
        mime = mimetypes.guess_type(real.name)[0] or "application/octet-stream"
        request = urllib.request.Request(
            f"{base}/agents/{urllib.parse.quote(agent_id)}/files?name={urllib.parse.quote(real.name)}",
            method="POST",
            data=real.read_bytes(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": mime},
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                ids.append(json.loads(response.read())["id"])
        except urllib.error.HTTPError as error:
            raise ToolError(f"could not pass on {real.name} ({error.code}): {error.read().decode(errors='replace')[:200]}") from error
        except urllib.error.URLError as error:
            raise ToolError(f"cannot reach the Polly backend: {error.reason}") from error
    return ids


def _send(agent_id: str, message: str, files: Any = None) -> None:
    body: dict = {"text": message}
    ids = _upload(agent_id, files)
    if ids:
        body["files"] = ids
    call_backend("POST", f"/agents/{agent_id}/messages", body)


def _workplaces() -> dict[str, str]:
    """Agent id -> the studio it works in."""
    places: dict[str, str] = {}
    for dept in call_backend("GET", "/departments") or []:
        for agent_id in dept.get("residentIds", []):
            places[agent_id] = dept["name"]
        for extra in dept.get("extraResidents", []):
            places[extra["agentId"]] = dept["name"]
    return places


def list_agents() -> Any:
    places = _workplaces()
    return [
        {
            **_brief(a),
            "worksIn": places.get(a["id"], "HQ"),
            "free": a.get("state") not in ("working", "offline"),
        }
        for a in call_backend("GET", "/agents")
        if a.get("kind", "agent") != "companion"
    ]


# Words for each studio, to find it from what the Chief writes.
_STUDIO_WORDS = {
    "ui-studio": ("ui", "design", "designs", "screens", "ui studio"),
    "media-studio": ("media", "video", "videos", "poster", "posters", "media studio"),
}


def _find_studio(studio: str) -> dict:
    asked = " ".join(studio.lower().replace("-", " ").split())
    departments = call_backend("GET", "/departments") or []
    for dept in departments:
        kind = dept.get("kindId", "")
        if asked in (dept["name"].lower(), kind.replace("-", " ")) or asked in _STUDIO_WORDS.get(kind, ()):
            return dept
    names = ", ".join(d["name"] for d in departments) or "none"
    raise ToolError(f"There is no studio called {studio!r}. Studios: {names}.")


def give_studio_work(studio: str, brief: str, count: int = 1, agent_id: str = "") -> Any:
    dept = _find_studio(studio)
    body: dict = {"brief": brief, "count": max(1, int(count or 1))}
    if agent_id.strip():
        body["agentId"] = agent_id.strip()
    done = call_backend("POST", f"/departments/{dept['id']}/handoff", body)
    who = done.get("name") or "someone"
    return {
        **done,
        "note": (
            f"{who} {'was hired into' if done.get('hired') else 'in'} the {dept['name']} is on it. "
            "The work appears on the studio's canvas as it is made; the boss reviews it there."
        ),
    }


def _studio_id(value: str) -> str:
    value = (value or "").strip()
    if not value or value.lower() in ("hq", "headquarters", "office"):
        return ""
    return _find_studio(value)["kindId"]


def _apps_list(value: Any) -> list[str]:
    if not isinstance(value, list):
        return []
    return [str(a).strip().lower() for a in value if str(a).strip()]


def propose_team(
    goal: str, name: str = "", members: list | None = None, routine: dict | None = None
) -> Any:
    people = []
    for m in members or []:
        if not isinstance(m, dict) or not str(m.get("name", "")).strip():
            raise ToolError("Each member needs at least a name.")
        people.append(
            {
                "name": str(m["name"]).strip(),
                "role": "lead" if m.get("role") == "lead" else "member",
                "title": str(m.get("title", "")).strip(),
                "about": str(m.get("about", "")).strip(),
                "studio": _studio_id(str(m.get("studio", ""))),
                "instructions": str(m.get("instructions", "")).strip(),
                "apps": _apps_list(m.get("apps")),
            }
        )
    draft: dict = {"goal": goal}
    if name.strip():
        draft["name"] = name.strip()
    if people:
        draft["members"] = people
    if isinstance(routine, dict) and routine:
        draft["routine"] = routine
    proposal = call_backend("POST", "/teams/proposals", draft)
    return {
        "proposalId": proposal["id"],
        "team": proposal.get("name"),
        "people": [
            {"name": m.get("name"), "role": m.get("role"), "title": m.get("title")}
            for m in proposal.get("members", [])
        ],
        "note": (
            "The boss sees this team as a card in your chat and approves, edits or declines it. "
            "Tell them in one line; do not propose it again. Once approved, the team starts in "
            "its own group chat (the Teams tab) and its Lead reports back to you."
        ),
    }


def list_teams() -> Any:
    teams = call_backend("GET", "/teams") or []
    return [
        {
            "id": t["id"],
            "name": t["name"],
            "goal": t["goal"],
            "status": t.get("status"),
            "people": [
                {"name": p["name"], "role": p["role"], "title": p.get("title", "")}
                for p in t.get("people", [])
            ],
            "lastReport": t.get("summary", ""),
        }
        for t in teams
    ]


def post_to_team(team_id: str, message: str) -> Any:
    post = call_backend("POST", f"/teams/{team_id}/chief-posts", {"text": message})
    return {"posted": True, "postId": post.get("id")}


def list_harnesses() -> Any:
    return [
        {"id": h["id"], "name": h["name"], "installed": h["installed"]}
        for h in call_backend("GET", "/harnesses")
    ]


def hire_agent(
    name: str, instructions: str, harness: str = "", brief: str = "", folder: str = "", files: Any = None
) -> Any:
    """Creates the agent, then (optionally) sends it a first brief."""
    if not harness:
        installed = [h["id"] for h in call_backend("GET", "/harnesses") if h["installed"]]
        harness = installed[0] if installed else ""
    body = {"name": name, "instructions": instructions, "harness": harness, "role": "member"}
    # Left out, the backend uses the default folder from Settings.
    if folder.strip():
        body["folder"] = folder.strip()
    agent = call_backend("POST", "/agents", body)
    if brief.strip():
        _send(agent["id"], brief, files)
    return {"hired": _brief(agent), "briefed": bool(brief.strip())}


def list_templates() -> Any:
    """The marketplace: ready-made agents Polly offers, and who was hired from each."""
    data = call_backend("GET", "/marketplace")
    hired = call_backend("GET", "/marketplace/hired")
    return [
        {
            "id": t["id"],
            "name": t["name"],
            "title": t["title"],
            "group": t["group"],
            "summary": t["profile"]["summary"],
            "apps": [a["app"] for a in t["apps"]],
            "schedules": [r["name"] for r in t["schedules"]],
            "where": t["where"],
            "hired": len(hired.get(t["id"], [])),
        }
        for t in data["templates"]
    ]


def hire_from_template(template_id: str, name: str = "", brief: str = "", folder: str = "", files: Any = None) -> Any:
    body: dict = {}
    if name.strip():
        body["name"] = name.strip()
    if folder.strip():
        body["folder"] = folder.strip()
    hired = call_backend("POST", f"/marketplace/{template_id}/hire", body)
    agent = hired["agent"]
    if brief.strip():
        _send(agent["id"], brief, files)
    return {
        "hired": _brief(agent),
        "appsToConnect": hired.get("toLink", []),
        "schedules": hired.get("schedules", 0),
        "briefed": bool(brief.strip()),
    }


def brief_agent(agent_id: str, message: str, files: Any = None) -> Any:
    _send(agent_id, message, files)
    return {"sent": True, "agentId": agent_id, "files": len(files) if isinstance(files, list) else 0}


def remove_agent(agent_id: str) -> Any:
    call_backend("DELETE", f"/agents/{agent_id}")
    return {"removed": agent_id}


def dismiss_team(team_id: str) -> Any:
    team = call_backend("POST", f"/teams/{team_id}/dismiss")
    return {"dismissed": team.get("name"), "agentsRemoved": len(team.get("people", []))}


def remove_team_member(team_id: str, name: str) -> Any:
    team = call_backend("POST", f"/teams/{team_id}/members/remove", {"name": name})
    return {"removed": name, "team": team.get("name"), "left": [p["name"] for p in team.get("people", [])]}


def _schema(properties: dict, required: list[str]) -> dict:
    return {"type": "object", "properties": properties, "required": required}


_STR = {"type": "string"}

_FILES = {
    "type": "array",
    "items": {"type": "string"},
    "description": (
        "Full paths of files the boss attached in your chat (screenshots, documents), to pass on "
        "with the message. Optional."
    ),
}

TOOLS: dict[str, tuple[str, dict, Callable[..., Any]]] = {
    "list_agents": (
        (
            "List everyone who works here: id, name, title, where they work (HQ or a studio), "
            "whether they are free, and what they are doing."
        ),
        _schema({}, []),
        list_agents,
    ),
    "give_studio_work": (
        (
            "Give design or media work to one studio agent. It goes to the agent you name, else "
            "to a free agent in that studio, else to a new hire there when everyone is busy. They "
            "start at once and the work appears on the studio's canvas. Use this for new studio "
            "work, not brief_agent."
        ),
        _schema(
            {
                "studio": {**_STR, "description": "\"UI Studio\" or \"Media Studio\"."},
                "brief": {
                    **_STR,
                    "description": (
                        "The full brief: what the boss asked, plus the defaults you chose "
                        "(screens, platform and size, style, content)."
                    ),
                },
                "count": {
                    "type": "integer",
                    "minimum": 1,
                    "description": "How many results (design files, videos...). Usually 1.",
                },
                "agent_id": {**_STR, "description": "A studio agent's id, to pick them. Optional."},
            },
            ["studio", "brief"],
        ),
        give_studio_work,
    ),
    "propose_team": (
        (
            "Propose a team for work too big for one person. The boss gets a card in your chat to "
            "approve, edit or decline; nothing is made until they approve. A team works in its "
            "own group chat: the lead splits the work and tags members, members tag each other "
            "and report back, and the lead reports to you. Give each member a one-word name, a "
            "title, one line on what they do, and the connected apps they need (slugs such as "
            "gmail, googlecalendar, googledrive, slack, notion, linear, github). Set studio to the "
            "one whose tools they need (\"UI Studio\", \"Media Studio\") or \"HQ\". Add a routine "
            "only when the work truly has to happen on a schedule; most teams have none."
        ),
        _schema(
            {
                "goal": {**_STR, "description": "The full goal and brief for the team."},
                "name": {**_STR, "description": "A short team name, usually the project's name."},
                "members": {
                    "type": "array",
                    "description": "The lead first, then 1 to 6 members. Optional: drafted from the goal when left out.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {**_STR, "description": "One word, so teammates can tag them (@Name)."},
                            "role": {"type": "string", "enum": ["lead", "member"]},
                            "title": {**_STR, "description": "Two or three words: 'Researcher', 'Inbox'."},
                            "about": {**_STR, "description": "One short line: what they do on this team."},
                            "studio": _STR,
                            "apps": {"type": "array", "items": _STR, "description": "Connected apps they need, by slug."},
                            "instructions": _STR,
                        },
                        "required": ["name"],
                    },
                },
                "routine": {
                    "type": "object",
                    "description": "Only if really needed: one routine for the whole team.",
                    "properties": {
                        "name": _STR,
                        "message": _STR,
                        "timing": {
                            "type": "object",
                            "description": (
                                'every: "minutes"|"hours"|"day"|"weekdays"|"week"|"month"; '
                                'interval for minutes/hours; at "HH:MM"; days 0-6 (Mon-Sun) for week; '
                                "dayOfMonth for month."
                            ),
                        },
                        "who": {"type": "array", "items": _STR, "description": "Member names; default the lead."},
                    },
                    "required": ["name", "message", "timing"],
                },
            },
            ["goal"],
        ),
        propose_team,
    ),
    "list_teams": (
        "List the teams: their goal, people, status and the lead's last report.",
        _schema({}, []),
        list_teams,
    ),
    "post_to_team": (
        (
            "Pass something on to an existing team in its group chat (new work or a change from "
            "the boss). It goes to the lead unless you tag someone with @Name."
        ),
        _schema({"team_id": _STR, "message": _STR}, ["team_id", "message"]),
        post_to_team,
    ),
    "list_harnesses": (
        "List the agent CLIs (harnesses) and whether each is installed on this Mac.",
        _schema({}, []),
        list_harnesses,
    ),
    "hire_agent": (
        (
            "Hire a new agent. Give it a short first name, standing instructions that describe "
            "its job, and optionally a first brief to start on. Leave harness empty for the default."
        ),
        _schema(
            {
                "name": {**_STR, "description": "Short display name, for example 'Rhea'."},
                "instructions": {**_STR, "description": "The agent's standing job description."},
                "harness": {**_STR, "description": "Harness id from list_harnesses. Optional."},
                "brief": {
                    **_STR,
                    "description": "First task to send right after hiring. Optional.",
                },
                "folder": {
                    **_STR,
                    "description": (
                        "Full path of a folder on this Mac for the agent to work in, when the user "
                        "names one (a project or repository). Optional: left out, the agent works "
                        "in the default folder from Settings."
                    ),
                },
                "files": {**_FILES, "description": "Attached files to send with the first brief. Optional."},
            },
            ["name", "instructions"],
        ),
        hire_agent,
    ),
    "list_templates": (
        (
            "List the marketplace: ready-made agents set up by Polly (Software Engineer, Inbox "
            "Manager, Trip Planner...). Prefer hiring one of these over writing an agent from "
            "nothing when one fits what the user asks for."
        ),
        _schema({}, []),
        list_templates,
    ),
    "hire_from_template": (
        (
            "Hire a ready-made agent from the marketplace by its template id, with its apps, "
            "schedules and instructions. The user can change anything on its profile later."
        ),
        _schema(
            {
                "template_id": {**_STR, "description": "Template id from list_templates."},
                "name": {**_STR, "description": "A different first name. Optional."},
                "brief": {
                    **_STR,
                    "description": "First task to send right after hiring. Optional.",
                },
                "folder": {**_STR, "description": "A folder on this Mac to work in. Optional."},
                "files": {**_FILES, "description": "Attached files to send with the first brief. Optional."},
            },
            ["template_id"],
        ),
        hire_from_template,
    ),
    "brief_agent": (
        (
            "Send an instruction to an existing agent. The agent's reply shows in its own chat. "
            "For new design or media work use give_studio_work instead."
        ),
        _schema({"agent_id": _STR, "message": _STR, "files": _FILES}, ["agent_id", "message"]),
        brief_agent,
    ),
    "remove_agent": (
        (
            "Let an agent go, only when the boss asks for it. This cannot be undone and asks the "
            "boss for approval first. An agent on a team leaves with remove_team_member instead."
        ),
        _schema({"agent_id": _STR}, ["agent_id"]),
        remove_agent,
    ),
    "dismiss_team": (
        (
            "Let a whole team go (its agents and its chat), only when the boss asks for it. This "
            "cannot be undone and asks the boss for approval first. list_teams has the ids."
        ),
        _schema({"team_id": _STR}, ["team_id"]),
        dismiss_team,
    ),
    "remove_team_member": (
        (
            "Take one member off a team and let them go, only when the boss asks for it. The lead "
            "cannot be removed this way (dismiss the team, or ask the boss). Asks the boss first."
        ),
        _schema({"team_id": _STR, "name": {**_STR, "description": "The member's name."}}, ["team_id", "name"]),
        remove_team_member,
    ),
}


def call_tool(name: str, arguments: dict) -> Any:
    """Runs one tool by name. Raises ToolError for anything the caller should read."""
    if name not in TOOLS:
        raise ToolError(f"unknown tool {name!r}")
    try:
        return TOOLS[name][2](**arguments)
    except TypeError as error:
        raise ToolError(f"bad arguments for {name}: {error}") from error


def handle(message: dict) -> dict | None:
    """One JSON-RPC message in, the response out (None for notifications)."""
    method = message.get("method")
    msg_id = message.get("id")
    if msg_id is None:
        return None

    def ok(result: Any) -> dict:
        return {"jsonrpc": "2.0", "id": msg_id, "result": result}

    if method == "initialize":
        params = message.get("params") or {}
        return ok(
            {
                "protocolVersion": params.get("protocolVersion") or PROTOCOL_VERSION,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": SERVER_NAME, "version": "0.1.0"},
            }
        )
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok(
            {
                "tools": [
                    {"name": name, "description": description, "inputSchema": schema}
                    for name, (description, schema, _) in TOOLS.items()
                ]
            }
        )
    if method == "tools/call":
        params = message.get("params") or {}
        try:
            result = call_tool(params.get("name", ""), params.get("arguments") or {})
            text, is_error = json.dumps(result, indent=1), False
        except ToolError as error:
            text, is_error = str(error), True
        return ok({"content": [{"type": "text", "text": text}], "isError": is_error})
    return {
        "jsonrpc": "2.0",
        "id": msg_id,
        "error": {"code": -32601, "message": f"method not found: {method}"},
    }


def main() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        response = handle(message) if isinstance(message, dict) else None
        if response is not None:
            sys.stdout.write(json.dumps(response) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
