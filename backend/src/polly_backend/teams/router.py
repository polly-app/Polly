"""HTTP routes of the team feature. Every route needs the token."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException

from . import tools
from .models import GoalBody, Proposal, ProposalDraft, ProposalEdit, Snapshot, Team, ToolCall
from .service import NotFound, TeamError, TeamService


def make_router(service: TeamService, require_token: Callable) -> APIRouter:
    router = APIRouter(prefix="/teams", dependencies=[Depends(require_token)], tags=["teams"])

    def refuse(e: TeamError) -> HTTPException:
        return HTTPException(404 if isinstance(e, NotFound) else 400, str(e))

    @router.get("/snapshot")
    async def snapshot() -> Snapshot:
        return service.snapshot()

    @router.post("/proposals")
    async def propose(body: ProposalDraft) -> Proposal:
        """Drafts a team for a goal. The Chief of Staff calls this (or the `propose_team` tool)."""
        try:
            return service.propose(body)
        except TeamError as e:
            raise refuse(e) from e

    @router.get("/proposals")
    async def proposals() -> list[Proposal]:
        return service.snapshot().proposals

    @router.patch("/proposals/{proposal_id}")
    async def edit(proposal_id: str, body: ProposalEdit) -> Proposal:
        try:
            return service.edit_proposal(proposal_id, body)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/proposals/{proposal_id}/approve")
    async def approve(proposal_id: str) -> Team:
        try:
            return await service.approve(proposal_id)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/proposals/{proposal_id}/reject")
    async def reject(proposal_id: str) -> Proposal:
        try:
            return service.reject(proposal_id)
        except TeamError as e:
            raise refuse(e) from e

    @router.get("/tools")
    async def list_tools(agentId: str) -> list[dict]:
        return tools.tools_for(service, agentId)

    @router.post("/tools/{name}")
    async def call_tool(name: str, body: ToolCall) -> dict:
        """One tool call by one agent. The MCP server forwards calls here."""
        try:
            return {"ok": True, "result": tools.call_tool(service, body.agentId, name, body.args)}
        except TeamError as e:
            raise refuse(e) from e
        except TypeError as e:  # wrong argument types
            raise HTTPException(400, f"Bad arguments: {e}") from e

    @router.get("")
    async def teams() -> list[Team]:
        return list(service.teams.values())

    @router.get("/{team_id}")
    async def team(team_id: str) -> dict:
        try:
            t = service.team(team_id)
        except TeamError as e:
            raise refuse(e) from e
        return {
            "team": t,
            "tasks": service.tasks_of(t, current_round=False),
            "messages": [m for m in service.messages if m.teamId == t.id],
        }

    @router.post("/{team_id}/goals")
    async def add_goal(team_id: str, body: GoalBody) -> Team:
        try:
            return service.add_goal(team_id, body.goal)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/keep")
    async def keep(team_id: str) -> Team:
        try:
            return service.keep(team_id)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/dismiss")
    async def dismiss(team_id: str) -> Team:
        try:
            return await service.dismiss(team_id)
        except TeamError as e:
            raise refuse(e) from e

    return router
