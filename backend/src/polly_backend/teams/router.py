"""HTTP routes of the team feature. Every route needs the token."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from .. import attachments
from . import tools
from .models import (
    MemberBody,
    Post,
    PostBody,
    Proposal,
    ProposalDraft,
    ProposalEdit,
    RoutineBody,
    RoutineToggle,
    Snapshot,
    Team,
    TeamEdit,
    ToolCall,
)
from .service import NotFound, TeamError, TeamService


def make_router(service: TeamService, require_token: Callable) -> APIRouter:
    router = APIRouter(prefix="/teams", dependencies=[Depends(require_token)], tags=["teams"])

    def refuse(e: TeamError) -> HTTPException:
        return HTTPException(404 if isinstance(e, NotFound) else 400, str(e))

    @router.get("/snapshot")
    async def snapshot() -> Snapshot:
        return service.snapshot()

    # --- proposals ---------------------------------------------------------------------------

    @router.post("/proposals")
    async def propose(body: ProposalDraft) -> Proposal:
        """Drafts a team for a goal. The Chief of Staff calls this with its `propose_team` tool;
        the proposal shows as a card in its chat for the user to approve."""
        try:
            return service.propose(body)
        except TeamError as e:
            raise refuse(e) from e

    @router.get("/proposals")
    async def proposals() -> list[Proposal]:
        return list(service.proposals.values())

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

    # --- the agents' tools -------------------------------------------------------------------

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
        except (TypeError, ValueError) as e:  # wrong argument types
            raise HTTPException(400, f"Bad arguments: {e}") from e

    # --- teams -------------------------------------------------------------------------------

    @router.get("")
    async def teams() -> list[Team]:
        return list(service.teams.values())

    @router.get("/{team_id}")
    async def team(team_id: str) -> dict:
        try:
            t = service.team(team_id)
        except TeamError as e:
            raise refuse(e) from e
        return {"team": t, "posts": service.posts_of(t.id)}

    @router.patch("/{team_id}")
    async def edit_team(team_id: str, body: TeamEdit) -> Team:
        try:
            return service.edit_team(team_id, body)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/posts")
    async def post(team_id: str, body: PostBody) -> Post:
        """The user says something in the team's chat."""
        try:
            return service.post_user(team_id, body.text, body.files)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/files", status_code=201)
    async def upload(team_id: str, request: Request, name: str = "file") -> dict:
        """A file the user attaches in the team's chat: the request's body is the file, `name`
        its name. A post then names it by the returned id (`PostBody.files`)."""
        data = await request.body()
        try:
            return service.save_file(team_id, name, data, request.headers.get("content-type", "")).model_dump()
        except TeamError as e:
            raise refuse(e) from e

    @router.get("/{team_id}/files/{file_id}")
    def attached(team_id: str, file_id: str) -> FileResponse:
        """A file the user attached in the team's chat (`Post.files`)."""
        path = service.file_path(team_id, file_id)
        if path is None:
            raise HTTPException(404, "no such file")
        ref = attachments.ref_of(path)
        return FileResponse(path, media_type=ref.mime, filename=ref.name)

    @router.post("/{team_id}/chief-posts")
    async def chief_post(team_id: str, body: PostBody) -> Post:
        """The Chief of Staff passes work on to the team (its `post_to_team` tool)."""
        try:
            return service.post_from_chief(team_id, body.text)
        except TeamError as e:
            raise refuse(e) from e

    @router.put("/{team_id}/routine")
    async def set_routine(team_id: str, body: RoutineBody) -> Team:
        try:
            return service.set_routine(team_id, body)
        except TeamError as e:
            raise refuse(e) from e

    @router.patch("/{team_id}/routine")
    async def toggle_routine(team_id: str, body: RoutineToggle) -> Team:
        try:
            return service.toggle_routine(team_id, body.enabled)
        except TeamError as e:
            raise refuse(e) from e

    @router.delete("/{team_id}/routine")
    async def remove_routine(team_id: str) -> Team:
        try:
            return service.remove_routine(team_id)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/routine/run")
    async def run_routine(team_id: str) -> Post:
        try:
            return service.run_routine(team_id)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/members/remove")
    async def remove_member(team_id: str, body: MemberBody) -> Team:
        """Takes one member off the team and lets them go (the Chief's `remove_team_member`)."""
        try:
            return await service.remove_member(team_id, body.name)
        except TeamError as e:
            raise refuse(e) from e

    @router.post("/{team_id}/dismiss")
    async def dismiss(team_id: str) -> Team:
        try:
            return await service.dismiss(team_id)
        except TeamError as e:
            raise refuse(e) from e

    return router
