"""`/companion/brain-tools`: what the `polly-companion` stdio server (run by the brain's harness)
calls. The brain's own id comes from the tool server's environment; it is checked against the
brain's record here, and an id inside the arguments is dropped."""

import base64
import inspect
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from . import registry
from .brain import Brain
from .deps import require_companion_on
from .service import CompanionService

ID_KEYS = ("agentId", "agent_id")


class ToolCall(BaseModel):
    agent_id: str = Field(alias="agentId")
    args: dict = Field(default_factory=dict)


def make_router(svc: CompanionService, require_token: Callable, brain: Brain) -> APIRouter:
    router = APIRouter(
        dependencies=[Depends(require_token), Depends(require_companion_on)], tags=["companion"]
    )

    @router.get("/companion/brain-tools")
    def tools() -> list[dict]:
        return [
            {"name": t.name, "description": t.description, "inputSchema": t.schema}
            for t in registry.tools("brain")
        ]

    @router.post("/companion/brain-tools/{name}")
    async def run_tool(name: str, body: ToolCall) -> dict:
        if not brain.agent_id or body.agent_id != brain.agent_id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only Polly's brain may call these tools.")
        spec = next((t for t in registry.tools("brain") if t.name == name), None)
        if spec is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"There is no tool {name!r}.")
        args = {k: v for k, v in body.args.items() if k not in ID_KEYS}
        extra = {"agent_id": brain.agent_id} if "agent_id" in inspect.signature(spec.handler).parameters else {}
        result = spec.handler(args, **extra)
        if inspect.isawaitable(result):
            result = await result
        result = result if isinstance(result, dict) else {"result": result}
        # A picture (look, show_lesson) travels as base64; the tool server makes it an image.
        if isinstance(result.get("image"), bytes):
            result = {**result, "image": base64.b64encode(result["image"]).decode()}
        return {"result": result}

    return router
