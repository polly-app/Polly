"""HTTP routes of spaces: the tablet's space pages and Spaces section, the space screens' choices,
the frame's saved state, and the tool server's calls."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from ..agents.models import AgentRecord
from .models import ScreenChoice, SpacePatch, StateBody, ToolCall
from .service import SpaceError, SpaceService
from .tools import ToolError, call, tools_list


def make_router(
    svc: SpaceService, require_token: Callable, record_of: Callable[[str], AgentRecord | None]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["spaces"])

    def refused(e: Exception) -> HTTPException:
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    def missing() -> HTTPException:
        return HTTPException(status.HTTP_404_NOT_FOUND, "There is no such space.")

    @router.get("/spaces")
    def spaces() -> list[dict]:
        return [m.wire() for m in svc.list()]

    @router.get("/spaces/{space_id}")
    def space(space_id: str) -> dict:
        found = svc.get(space_id)
        if found is None:
            raise missing()
        return found.wire()

    @router.patch("/spaces/{space_id}")
    def change(space_id: str, body: SpacePatch) -> dict:
        """Renames a space, or makes it its owner's main one (`main: false` is not a change: make
        another one main instead)."""
        if svc.meta(space_id) is None:
            raise missing()
        try:
            if body.title is not None:
                svc.rename(space_id, body.title)
            if body.main:
                svc.make_main(space_id)
        except SpaceError as e:
            raise refused(e) from e
        meta = svc.meta(space_id)
        if meta is None:
            raise missing()
        return meta.wire()

    @router.put("/spaces/{space_id}/state")
    def save_state(space_id: str, body: StateBody) -> dict:
        try:
            svc.set_state(space_id, body.state)
        except SpaceError as e:
            raise (missing() if svc.meta(space_id) is None else refused(e)) from e
        return {"ok": True}

    @router.delete("/spaces/{space_id}")
    def remove(space_id: str) -> dict:
        if not svc.remove(space_id):
            raise missing()
        return {"ok": True}

    @router.get("/space-screens")
    def screens() -> dict:
        return {"screens": svc.screens()}

    @router.put("/space-screens/{key}")
    def choose(key: str, body: ScreenChoice) -> dict:
        try:
            return {"screens": svc.choose(key, body.space_id)}
        except SpaceError as e:
            raise refused(e) from e

    @router.get("/space-tools")
    def tools(agentId: str = "") -> list[dict]:
        return tools_list()

    @router.post("/space-tools/{name}")
    def run_tool(name: str, body: ToolCall) -> dict:
        record = record_of(body.agent_id)
        if record is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        try:
            return {"result": call(svc, record, name, body.args)}
        except ToolError as e:
            raise refused(e) from e

    return router
