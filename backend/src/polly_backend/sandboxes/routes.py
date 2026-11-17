"""HTTP routes of agent computers. Every route needs the token.

GET    /computers                          every computer that exists
GET    /agents/{id}/computer               one agent's computer (state read fresh)
POST   /agents/{id}/computer/start|stop|takeover|handback
DELETE /agents/{id}/computer
GET    /computer/tools?agentId=            the agent tools (for the stdio tool server)
POST   /computer/tools/{name}              one tool call by one agent
"""

from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from . import tools
from .service import ComputerError, ComputerService, UnknownAgent


class ToolCall(BaseModel):
    agentId: str
    args: dict[str, Any] = Field(default_factory=dict)


def _refuse(e: ComputerError) -> HTTPException:
    return HTTPException(404 if isinstance(e, UnknownAgent) else 400, str(e))


def make_router(service: ComputerService, require_token: Callable[..., None]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["computers"])

    def known(agent_id: str) -> None:
        if agent_id not in service.agent_ids():
            raise HTTPException(404, "That agent does not work here.")

    @router.get("/computers")
    async def computers() -> list[dict]:
        return service.views()

    @router.get("/agents/{agent_id}/computer")
    async def computer(agent_id: str) -> dict:
        known(agent_id)
        await service.refresh(agent_id)
        return service.view(agent_id)

    @router.post("/agents/{agent_id}/computer/start")
    async def start(agent_id: str) -> dict:
        try:
            return await service.start(agent_id)
        except UnknownAgent as e:
            raise _refuse(e) from e
        except ComputerError:
            # Not a failed request: the computer is now in `error`, with the reason and Retry.
            return service.view(agent_id)

    @router.post("/agents/{agent_id}/computer/stop")
    async def stop(agent_id: str) -> dict:
        try:
            return await service.stop(agent_id)
        except ComputerError as e:
            raise _refuse(e) from e

    @router.post("/agents/{agent_id}/computer/takeover")
    async def takeover(agent_id: str) -> dict:
        try:
            return await service.takeover(agent_id)
        except ComputerError as e:
            raise _refuse(e) from e

    @router.post("/agents/{agent_id}/computer/handback")
    async def handback(agent_id: str) -> dict:
        known(agent_id)
        return service.handback(agent_id)

    @router.delete("/agents/{agent_id}/computer")
    async def delete(agent_id: str) -> dict:
        known(agent_id)
        try:
            return await service.delete(agent_id)
        except ComputerError as e:
            raise _refuse(e) from e

    @router.get("/computer/tools")
    async def list_tools(agentId: str) -> list[dict]:
        return tools.tools_for(agentId)

    @router.post("/computer/tools/{name}")
    async def call_tool(name: str, body: ToolCall) -> dict:
        """One tool call by one agent. The stdio tool server forwards calls here."""
        try:
            return {
                "ok": True,
                "result": await tools.call_tool(service, body.agentId, name, body.args),
            }
        except ComputerError as e:
            raise _refuse(e) from e

    return router
