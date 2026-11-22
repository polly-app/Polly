"""HTTP routes of memory: the profile page's Memory section, the Settings office memory, and the
tool server's calls."""

import subprocess
import sys
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ValidationError

from .models import OFFICE, ChangeEntry, Entry, Memory, NewEntry
from .service import MemoryError_, MemoryService
from .tools import ToolError, call, tools_list


class ToolCall(BaseModel):
    agentId: str
    args: dict = {}


def make_router(
    svc: MemoryService, require_token: Callable, exists: Callable[[str], bool]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["memory"])

    def scope_of(scope: str) -> str:
        if scope != OFFICE and not exists(scope):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        return scope

    def refused(e: Exception) -> HTTPException:
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    @router.get("/memory/{scope}", response_model_by_alias=True)
    def read(scope: str) -> Memory:
        return svc.memory(scope_of(scope))

    @router.post(
        "/memory/{scope}/entries", status_code=status.HTTP_201_CREATED, response_model_by_alias=True
    )
    def add(scope: str, body: NewEntry) -> Entry:
        try:
            return svc.add(scope_of(scope), body)
        except MemoryError_ as e:
            raise refused(e) from e

    @router.patch("/memory/{scope}/entries/{entry_id}", response_model_by_alias=True)
    def change(scope: str, entry_id: str, body: ChangeEntry) -> Entry:
        try:
            return svc.change(scope_of(scope), entry_id, body)
        except MemoryError_ as e:
            raise refused(e) from e

    @router.delete("/memory/{scope}/entries/{entry_id}")
    def remove(scope: str, entry_id: str) -> dict:
        try:
            svc.remove(scope_of(scope), entry_id)
        except MemoryError_ as e:
            raise refused(e) from e
        return {"ok": True}

    @router.delete("/memory/{scope}")
    def forget(scope: str) -> dict:
        svc.forget(scope_of(scope))
        return {"ok": True}

    @router.post("/memory/{scope}/reveal")
    def reveal(scope: str) -> dict:
        """Opens the memory folder in Finder."""
        folder = svc.store.folder(scope_of(scope))
        folder.mkdir(parents=True, exist_ok=True)
        if sys.platform == "darwin":
            subprocess.Popen(["open", str(folder)])
        return {"path": str(folder)}

    @router.get("/memory-tools")
    def tools(agentId: str = "") -> list[dict]:
        return tools_list()

    @router.post("/memory-tools/{name}")
    def run_tool(name: str, body: ToolCall) -> dict:
        if not exists(body.agentId):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        try:
            return {"result": _jsonable(call(svc, body.agentId, name, body.args))}
        except (ToolError, ValidationError) as e:
            raise refused(e) from e

    return router


def _jsonable(value: object) -> dict:
    return value if isinstance(value, dict) else {"items": value}
