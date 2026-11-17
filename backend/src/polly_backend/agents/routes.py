"""The agent routes of the shared contract. `main.py` mounts them behind `require_token`."""

from fastapi import APIRouter, HTTPException, Response, status

from .manager import AgentManager, BadRequest, Conflict, NotFound
from .models import (
    AgentRecord,
    CreateAgent,
    Decide,
    Message,
    SendMessage,
    Transcript,
    UpdateAgent,
)


def build_router(manager: AgentManager) -> APIRouter:
    router = APIRouter()

    def missing(e: NotFound) -> HTTPException:
        return HTTPException(status.HTTP_404_NOT_FOUND, str(e))

    @router.get("/agents", response_model_by_alias=True)
    def list_agents() -> list[AgentRecord]:
        return manager.all()

    @router.post("/agents", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    def create_agent(body: CreateAgent) -> AgentRecord:
        try:
            return manager.create(body)
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e

    @router.patch("/agents/{agent_id}", response_model_by_alias=True)
    def update_agent(agent_id: str, body: UpdateAgent) -> AgentRecord:
        try:
            return manager.update(agent_id, body)
        except NotFound as e:
            raise missing(e) from e

    @router.delete("/agents/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_agent(agent_id: str) -> Response:
        try:
            manager.check_removable(agent_id)
            await manager.remove(agent_id)
        except NotFound as e:
            raise missing(e) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.get("/agents/{agent_id}/transcript", response_model_by_alias=True)
    def transcript(agent_id: str) -> Transcript:
        try:
            return manager.transcript(agent_id)
        except NotFound as e:
            raise missing(e) from e

    @router.get("/agents/{agent_id}/messages", response_model_by_alias=True)
    def messages(agent_id: str) -> list[Message]:
        """The conversation's messages only (the transcript has the activity and files too)."""
        try:
            return manager.transcript(agent_id).messages
        except NotFound as e:
            raise missing(e) from e

    @router.post("/agents/{agent_id}/messages", status_code=status.HTTP_202_ACCEPTED)
    async def send_message(agent_id: str, body: SendMessage) -> dict:
        try:
            return {"messageId": manager.send(agent_id, body.text)}
        except NotFound as e:
            raise missing(e) from e

    @router.post("/agents/{agent_id}/cancel", status_code=status.HTTP_202_ACCEPTED)
    async def cancel(agent_id: str) -> dict:
        try:
            await manager.cancel(agent_id)
        except NotFound as e:
            raise missing(e) from e
        return {"ok": True}

    @router.get("/approvals")
    def approvals() -> list[dict]:
        return manager.approvals_wire()

    @router.post("/approvals/{approval_id}")
    async def decide(approval_id: str, body: Decide) -> dict:
        try:
            manager.decide(approval_id, body)
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        return {"ok": True}

    return router
