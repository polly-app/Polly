"""HTTP routes of agent computers. Every route needs the token.

GET    /computers                          every computer that exists
GET    /agents/{id}/computer               one agent's computer (state read fresh)
POST   /agents/{id}/computer/start|stop|takeover
POST   /agents/{id}/computer/handback      {outcome: done|couldnt|handed_back, note}
DELETE /agents/{id}/computer
GET    /vault                              every Vault item (never a value)
POST   /vault                              a new item (with its value)
PATCH  /vault/{id}                         change an item (a new value replaces the old one)
DELETE /vault/{id}
POST   /vault/requests/{id}                the user's answer to an agent's key request
GET    /computer/tools?agentId=            the agent tools (for the stdio tool server)
POST   /computer/tools/{name}              one tool call by one agent
"""

from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel, Field

from . import tools
from .service import ComputerError, ComputerService, UnknownAgent
from .vault import ItemPatch, NewItem, Vault, VaultError


class ToolCall(BaseModel):
    agentId: str
    args: dict[str, Any] = Field(default_factory=dict)


class Handback(BaseModel):
    outcome: Literal["done", "couldnt", "handed_back"] = "handed_back"
    note: str = Field(default="", max_length=500)


class SecretAnswer(BaseModel):
    # Empty with `decline`: the user said no.
    value: str = Field(default="", max_length=20_000)
    hosts: list[str] | None = Field(default=None, max_length=20)
    # "agent": only the agent that asked may use it; "all": every agent.
    saveFor: Literal["agent", "all"] = "agent"
    decline: bool = False


def _refuse(e: ComputerError) -> HTTPException:
    return HTTPException(404 if isinstance(e, UnknownAgent) else 400, str(e))


def make_router(
    service: ComputerService, require_token: Callable[..., None], vault: Vault | None = None
) -> APIRouter:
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
    async def handback(agent_id: str, body: Annotated[Handback | None, Body()] = None) -> dict:
        known(agent_id)
        body = body or Handback()
        return service.handback(agent_id, "user", body.outcome, body.note)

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

    if vault is not None:
        _vault_routes(router, vault, service)
    return router


def _vault_routes(router: APIRouter, vault: Vault, service: ComputerService) -> None:
    def fail(e: VaultError) -> HTTPException:
        return HTTPException(400, str(e))

    @router.get("/vault")
    async def items() -> list[dict]:
        await vault.resync()
        return vault.view()

    @router.post("/vault")
    async def create(body: NewItem) -> dict:
        try:
            return (await vault.create(body)).model_dump()
        except VaultError as e:
            raise fail(e) from e

    @router.patch("/vault/{item_id}")
    async def update(item_id: str, body: ItemPatch) -> dict:
        try:
            return (await vault.update(item_id, body)).model_dump()
        except VaultError as e:
            raise fail(e) from e

    @router.delete("/vault/{item_id}")
    async def delete(item_id: str) -> dict:
        await vault.delete(item_id)
        return {"ok": True}

    @router.post("/vault/requests/{ask_id}")
    async def answer(ask_id: str, body: SecretAnswer) -> dict:
        if body.decline:
            if not vault.decline(ask_id):
                raise HTTPException(404, "That request has already been answered.")
            return {"ok": True}
        try:
            item = await vault.answer(ask_id, body.value, body.hosts, body.saveFor)
        except VaultError as e:
            raise fail(e) from e
        return {"ok": True, "item": item.model_dump()}
