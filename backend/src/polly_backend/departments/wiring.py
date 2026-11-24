"""Puts the department kit into the FastAPI app. `main.py` calls `install` once, after teams and
connected apps; nothing else in the app knows about departments.

Residents are ordinary agents of the engine with `departmentId` and `teamId` set to their
department's id, so connected apps treat the department as a team: its default grants are team
grants (`apps.gate.add_grant(Subject(kind="team", id=dept_id), ...)`), the residents inherit them,
and the asks name the department. Residents and team Leads get the `polly-studio` tool server.
Studio asks (a team's job, pictures ready) join the engine's approvals, so they show in Needs you."""

import os
import sys
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from .. import harnesses
from ..agents.manager import AgentManager, NotFound
from ..agents.models import AgentRecord, Approval, CreateAgent, Decide
from ..apps.wiring import Sessions
from . import jobs, mcp_server, routes, tray
from .service import JOB_ASK, REVIEW_ASK, DepartmentService, KitError
from .store import DepartmentStore

service: DepartmentService | None = None
_state: dict = {"token": ""}


class EngineResidents:
    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager

    def hire(self, name: str, harness: str, instructions: str, department_id: str, title: str = "") -> str:
        record = self.manager.create(
            CreateAgent(
                name=name,
                harness=harness,
                instructions=instructions,
                team_id=department_id,
                department_id=department_id,
                title=title,
            )
        )
        return record.id

    async def remove(self, agent_id: str) -> None:
        try:
            await self.manager.remove(agent_id)
        except NotFound:
            pass

    def prompt(self, agent_id: str, text: str) -> Awaitable[None] | None:
        try:
            return self.manager.prompt(agent_id, text)
        except NotFound:
            return None

    def available(self, agent_id: str) -> bool:
        rt = self.manager.agents.get(agent_id)
        return rt is not None and rt.record.state != "offline"

    def current_turn(self, agent_id: str) -> Awaitable[None] | None:
        rt = self.manager.agents.get(agent_id)
        turn = rt.turn if rt else None
        return turn if turn is not None and not turn.done() else None

    def busy(self, agent_id: str) -> bool:
        rt = self.manager.agents.get(agent_id)
        return rt is not None and (rt.record.state == "working" or rt.lock.locked())

    def names(self) -> set[str]:
        return {rt.record.name for rt in self.manager.agents.values()}

    def name(self, agent_id: str) -> str:
        rt = self.manager.agents.get(agent_id)
        return rt.record.name if rt else ""


class EngineTeams:
    @staticmethod
    def _service() -> Any:
        from ..teams import wiring as teams

        return teams.service

    def lead_team(self, agent_id: str) -> tuple[str, str] | None:
        svc = self._service()
        team = svc.team_of(agent_id) if svc else None
        if team is None or team.leadId != agent_id:
            return None
        return team.id, team.name

    def team_of(self, agent_id: str) -> tuple[str, str] | None:
        svc = self._service()
        team = svc.team_of(agent_id) if svc else None
        return (team.id, team.name) if team else None

    def lead_of(self, team_id: str) -> str | None:
        svc = self._service()
        team = svc.teams.get(team_id) if svc else None
        return team.leadId if team else None


class ConnectedAppGrants:
    """Through connected apps' interfaces for other stages only."""

    @staticmethod
    def _apps() -> Any:
        from ..apps import wiring as apps

        return apps.installed

    async def add_defaults(self, department_id: str, wanted: list[tuple[str, str]]) -> list[str]:
        from ..apps.models import Subject

        apps = self._apps()
        if apps is None:
            return []
        ids = []
        for app, level in wanted:
            # Not more than the user granted: only apps the user linked get a default. The rest
            # ask the usual way when a resident first needs them.
            try:
                linked = await apps.connections.is_linked(app)
            except Exception:  # noqa: BLE001 - an unreachable Composio means "not linked"
                linked = False
            if linked:
                grant = apps.gate.add_grant(
                    Subject(kind="team", id=department_id), app, level, "project"
                )
                ids.append(grant.id)
        return ids

    def remove(self, grant_ids: list[str]) -> None:
        apps = self._apps()
        if apps is None:
            return
        for grant_id in grant_ids:
            apps.gate.remove_grant(grant_id)


def install(
    app: FastAPI, require_token: Callable, manager: AgentManager, token: str = ""
) -> DepartmentService:
    global service
    _state["token"] = token
    store = DepartmentStore(Path(manager.store.root))
    svc = DepartmentService(
        store,
        EngineResidents(manager),
        EngineTeams(),
        ConnectedAppGrants(),
        manager.hub.publish,
        default_harness=harnesses.default_id(),
    )
    service = svc
    sessions = Sessions()
    app.include_router(routes.make_router(svc, require_token, sessions.agent_of))

    manager.mcp_providers.append(lambda record: _tool_servers(svc, sessions, record))
    manager.auto_approvers.append(lambda record, approval: _auto_approve(svc, record, approval))
    manager.approval_sources.append(svc.pending)
    manager.approval_resolvers.append(lambda approval_id, body: _resolve(svc, approval_id, body))
    manager.removal_guards.append(lambda record: _keep_resident(svc, record))
    manager.removal_listeners.append(svc.drop_resident)
    # Teams do not survive a restart (teams/wiring.py drops their agents first): their studio
    # members' places go too.
    svc.keep_residents({r.id for r in manager.all()})

    apps = ConnectedAppGrants._apps()
    if apps is not None:
        apps.staff.team_namers.append(lambda team_id: _dept_name(svc, team_id))
        apps.staff.subject_checks.append(
            lambda subject: subject.kind == "team" and subject.id in svc.store.departments
        )
    return svc


def _dept_name(svc: DepartmentService, team_id: str) -> str | None:
    dept = svc.store.departments.get(team_id)
    return f"the {dept.name}" if dept else None


def _tool_servers(svc: DepartmentService, sessions: Sessions, record: AgentRecord) -> list[Any]:
    from . import tools

    if tools.role_of(svc, record.id) is None:
        return []
    config = mcp_config(sessions.token_for(record.id), _state["token"])
    return [
        schema.McpServerStdio(
            name=config["name"],
            command=config["command"],
            args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )
    ]


def _auto_approve(svc: DepartmentService, record: AgentRecord, approval: Approval) -> str | None:
    """The CLI asks before an MCP tool call. The studio's own tools need no second ask: a team's
    job is asked about by the kit itself, per the studio's setting."""
    from . import tools

    if tools.role_of(svc, record.id) is None:
        return None
    if mcp_server.SERVER_NAME not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


def _resolve(svc: DepartmentService, approval_id: str, body: Decide) -> bool:
    choice = body.option_id or body.decision
    try:
        if approval_id.startswith(JOB_ASK):
            jobs.answer(svc, approval_id.removeprefix(JOB_ASK), choice in ("start", "allow"))
            return True
        if approval_id.startswith(REVIEW_ASK):
            if choice in ("approve_all", "allow"):
                tray.approve_all(svc, approval_id.removeprefix(REVIEW_ASK))
            return True
    except KitError:
        return True  # Already answered or gone: nothing left to do.
    return False


def _keep_resident(svc: DepartmentService, record: AgentRecord) -> str | None:
    dept = svc.department_of(record.id)
    if dept is None or svc.is_extra(record.id):
        return None
    return f"{record.name} works in the {dept.name}. Remove the building instead."


def mcp_config(session: str, token: str, base_url: str | None = None) -> dict:
    url = base_url or os.environ.get("POLLY_BACKEND_URL", "")
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.departments.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": url},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_STUDIO_SESSION", "value": session},
        ],
    }
