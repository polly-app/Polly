"""The `polly-ui` tool server's calls."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import Field

from ..agents.models import AgentRecord, Wire
from .cards import TOOLS, CardError
from .service import UiService


class ToolCall(Wire):
    agent_id: str
    args: dict = Field(default_factory=dict)


def make_router(
    svc: UiService, require_token: Callable, record_of: Callable[[str], AgentRecord | None]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["ui"])

    @router.get("/ui-tools")
    def tools(agentId: str = "") -> list[dict]:
        return TOOLS

    @router.post("/ui-tools/{name}")
    def run_tool(name: str, body: ToolCall) -> dict:
        record = record_of(body.agent_id)
        if record is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        try:
            return {"result": svc.call(record, name, body.args)}
        except CardError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    return router
