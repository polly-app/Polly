"""Puts connected apps into the FastAPI app. `main.py` calls `install` once; nothing else in
the app knows about this package.

It gives every agent the `polly-apps` tool server, joins app asks to the engine's approvals
(`approval_sources`, `approval_resolvers`), and publishes `app.*` and `grant.*` events on the
engine's bus, so `/ws` carries one stream.

For other stages (a department setting its residents' default apps), the entry points are on
the returned `Apps`: `apps.gate.add_grant`, `apps.gate.remove_grant`, `apps.grants.level_for`,
`apps.gate.run`, and `apps.staff.team_namers` / `subject_checks`. See "Interfaces for other
stages" in the connected-apps design."""

import os
import secrets
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager, BadRequest, NotFound
from ..agents.models import AgentRecord, Approval, Decide
from . import mcp_server, routes, settings
from .client import AppsClient
from .connections import Connections, open_in_browser
from .gate import AgentRef, Gate
from .grants import GrantStore
from .models import Subject
from .settings import ClientProvider
from .tools import TOOLS, AppTools, Limit


class Sessions:
    """One secret per agent, handed to its tool server. A tool call is that agent's because it
    carries the secret, not because it names an agent."""

    def __init__(self) -> None:
        self._by_agent: dict[str, str] = {}
        self._by_token: dict[str, str] = {}
        # Limited sessions (a meeting agent's): their own secret, only some apps.
        self._limits: dict[str, Limit] = {}

    def limited(self, agent_id: str, limit: Limit) -> str:
        """A new secret for `agent_id` that reaches only `limit`'s apps."""
        token = secrets.token_urlsafe(24)
        self._by_token[token] = agent_id
        self._limits[token] = limit
        return token

    def set_limit(self, token: str, limit: Limit) -> None:
        """Changes a limited session's apps (the host attached or removed one)."""
        if token in self._limits:
            self._limits[token] = limit

    def limit_of(self, token: str) -> Limit | None:
        return self._limits.get(token)

    def drop(self, token: str) -> None:
        """Ends a limited session: its secret stops working."""
        if self._limits.pop(token, None) is not None:
            self._by_token.pop(token, None)

    def token_for(self, agent_id: str) -> str:
        token = self._by_agent.get(agent_id)
        if token is None:
            token = secrets.token_urlsafe(24)
            self._by_agent[agent_id] = token
            self._by_token[token] = agent_id
        return token

    def agent_of(self, token: str) -> str | None:
        return self._by_token.get(token) if token else None


class EngineStaff:
    """The gate's view of the agent engine and the teams (`gate.Staff`)."""

    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager
        # Asked for a team's name, in order: return it, or None when the id is not yours.
        self.team_namers: list[Callable[[str], str | None]] = [self._engine_team_name]
        # Asked whether a grant's subject still exists, when no agent says so: return True to
        # keep its grants (a department with no residents yet).
        self.subject_checks: list[Callable[[Subject], bool]] = []

    @staticmethod
    def _engine_team_name(team_id: str) -> str | None:
        from ..teams import wiring as teams

        team = teams.service.teams.get(team_id) if teams.service else None
        return team.name if team else None

    def agent(self, agent_id: str) -> AgentRef | None:
        rt = self.manager.agents.get(agent_id)
        return AgentRef(rt.record.id, rt.record.name, rt.record.team_id) if rt else None

    def team_name(self, team_id: str) -> str:
        for namer in self.team_namers:
            name = namer(team_id)
            if name:
                return name
        return "the team"

    def members(self, team_id: str) -> list[str]:
        return [r.id for r in self.manager.all() if r.team_id == team_id]

    def exists(self, subject: Subject) -> bool:
        if subject.kind == "agent":
            return subject.id in self.manager.agents
        return bool(self.members(subject.id)) or any(check(subject) for check in self.subject_checks)

    def set_waiting(self, agent_id: str, waiting: bool) -> None:
        rt = self.manager.agents.get(agent_id)
        if rt is None:
            return
        if waiting:
            self.manager.set_state(rt, "needs_you")
        elif rt.record.state == "needs_you" and not rt.waiting:
            self.manager.set_state(rt, "working" if rt.turn is not None else "idle")

    def tell(self, agent_id: str, text: str) -> None:
        try:
            self.manager.prompt(agent_id, text)
        except NotFound:
            pass


@dataclass
class Apps:
    """Everything of the feature, for the routes and for other stages."""

    provider: ClientProvider
    grants: GrantStore
    connections: Connections
    gate: Gate
    tools: AppTools
    staff: EngineStaff
    sessions: Sessions


installed: Apps | None = None
_state: dict = {"token": ""}


def install(
    app: FastAPI,
    require_token: Callable,
    manager: AgentManager,
    token: str = "",
    client: AppsClient | None = None,
) -> Apps:
    """Tests pass their own `client`."""
    global installed
    _state["token"] = token
    provider = ClientProvider(client)
    fake = provider.settings().fake
    staff = EngineStaff(manager)
    grants = GrantStore(Path(manager.store.root))
    # The stand-in never opens a browser: its sign-in page does not exist.
    connections = Connections(provider, manager.hub.publish, opener=None if fake else open_in_browser)
    gate = Gate(staff, provider, grants, connections, manager.hub.publish)
    apps = Apps(provider, grants, connections, gate, AppTools(gate, connections, provider, grants, staff), staff, Sessions())
    installed = apps

    manager.mcp_providers.append(lambda record: _tool_servers(apps, record))
    manager.auto_approvers.append(_auto_approve)
    manager.approval_sources.append(gate.pending)
    manager.approval_resolvers.append(lambda approval_id, body: _resolve(gate, approval_id, body))
    app.include_router(routes.make_router(apps, require_token))
    # Agents and teams that did not come back after a restart take their grants with them.
    gate.prune(staff.exists)
    return apps


def _tool_servers(apps: Apps, record: AgentRecord) -> list[Any]:
    return _servers(apps.sessions.token_for(record.id))


def limited_servers(agent_id: str, allowed: list[str], read_only: bool) -> tuple[list[Any], str]:
    """The `polly-apps` tool server for a limited session (a meeting agent), and its secret
    (`Sessions.drop` it when the session ends). Empty when connected apps are not installed."""
    if installed is None:
        return [], ""
    token = installed.sessions.limited(agent_id, Limit(frozenset(allowed), read_only))
    return _servers(token), token


def _servers(session: str) -> list[Any]:
    config = mcp_config(session, _state["token"])
    return [
        schema.McpServerStdio(
            name=config["name"],
            command=config["command"],
            args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )
    ]


_TOOL_NAMES = tuple(t["name"] for t in TOOLS)


def _auto_approve(record: AgentRecord, approval: Approval) -> str | None:
    """An agent's CLI asks before it calls an MCP tool. For the app tools that ask is answered
    here: the gate does the real asking, per action and with the content."""
    label = f"{approval.title} {approval.detail}"
    if mcp_server.SERVER_NAME not in label or not any(name in label for name in _TOOL_NAMES):
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


def _resolve(gate: Gate, approval_id: str, body: Decide) -> bool:
    try:
        return gate.resolve(approval_id, body.option_id or body.decision)
    except ValueError as e:
        raise BadRequest(str(e)) from e


def mcp_config(session: str, token: str, base_url: str | None = None) -> dict:
    """The MCP server entry for one agent, in the shape ACP `session/new` takes in `mcpServers`."""
    url = base_url or os.environ.get("POLLY_BACKEND_URL", "")
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.apps.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": url},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_APPS_SESSION", "value": session},
        ],
    }


__all__ = ["Apps", "EngineStaff", "Sessions", "install", "installed", "mcp_config", "settings"]
