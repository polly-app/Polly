"""HTTP routes of skills: the library (Settings and the profile's Skills section), import from
other tools' skills folders, a draft's card (save, decline, undo), and the tool server's calls."""

import subprocess
import sys
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ValidationError

from .models import (
    ChangeSkill,
    Draft,
    DraftEdit,
    Importable,
    ImportSkill,
    NewSkill,
    SkillDetail,
    SkillInfo,
)
from .service import SkillError, SkillService
from .tools import ToolError, call, tools_list


class ToolCall(BaseModel):
    agentId: str
    args: dict = {}


class SaveDraft(DraftEdit):
    everyone: bool | None = None


def make_router(svc: SkillService, require_token: Callable, is_staff: Callable[[str], bool]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["skills"])

    def refused(e: Exception) -> HTTPException:
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    def missing(e: Exception) -> HTTPException:
        return HTTPException(status.HTTP_404_NOT_FOUND, str(e))

    @router.get("/skills", response_model_by_alias=True)
    async def list_skills(agentId: str = "") -> list[SkillInfo]:
        return svc.for_agent(agentId) if agentId else svc.all()

    @router.post("/skills", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    async def create(body: NewSkill) -> SkillDetail:
        try:
            return svc.create(body)
        except SkillError as e:
            raise refused(e) from e

    @router.get("/skills/importable", response_model_by_alias=True)
    async def importable() -> list[Importable]:
        return svc.importable()

    @router.post("/skills/import", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    async def import_skill(body: ImportSkill) -> SkillDetail:
        try:
            return svc.import_skill(body)
        except SkillError as e:
            raise refused(e) from e

    @router.get("/skills/{name}", response_model_by_alias=True)
    async def detail(name: str) -> SkillDetail:
        try:
            return svc.detail(name)
        except SkillError as e:
            raise missing(e) from e

    @router.patch("/skills/{name}", response_model_by_alias=True)
    async def change(name: str, body: ChangeSkill) -> SkillDetail:
        try:
            return svc.change(name, body)
        except SkillError as e:
            raise refused(e) from e

    @router.delete("/skills/{name}")
    async def remove(name: str) -> dict:
        try:
            svc.remove(name)
        except SkillError as e:
            raise missing(e) from e
        return {"ok": True}

    @router.post("/skills/{name}/undo", response_model_by_alias=True)
    async def undo(name: str) -> SkillDetail:
        try:
            return svc.undo(name)
        except SkillError as e:
            raise refused(e) from e

    @router.post("/skills/{name}/reveal")
    def reveal(name: str) -> dict:
        """Opens the skill's folder in Finder."""
        try:
            folder = svc.store.folder(svc.detail(name).name)
        except (SkillError, ValueError) as e:
            raise missing(e) from e
        if sys.platform == "darwin":
            subprocess.Popen(["open", str(folder)])
        return {"path": str(folder)}

    @router.post("/skill-drafts/{draft_id}/save", response_model_by_alias=True)
    async def save_draft(draft_id: str, body: SaveDraft) -> Draft:
        try:
            edit = DraftEdit(name=body.name, description=body.description, body=body.body)
            return svc.save_draft(draft_id, edit, everyone=body.everyone)
        except SkillError as e:
            raise refused(e) from e

    @router.post("/skill-drafts/{draft_id}/decline", response_model_by_alias=True)
    async def decline(draft_id: str) -> Draft:
        try:
            return svc.decline_draft(draft_id)
        except SkillError as e:
            raise refused(e) from e

    @router.post("/skill-drafts/{draft_id}/undo", response_model_by_alias=True)
    async def undo_draft(draft_id: str) -> Draft:
        try:
            return svc.undo_draft(draft_id)
        except SkillError as e:
            raise refused(e) from e

    @router.get("/skills-tools")
    async def tools(agentId: str = "") -> list[dict]:
        return tools_list()

    @router.post("/skills-tools/{name}")
    async def run_tool(name: str, body: ToolCall) -> dict:
        if not is_staff(body.agentId):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        try:
            return {"result": call(svc, body.agentId, name, body.args)}
        except (ToolError, ValidationError) as e:
            raise refused(e) from e

    return router
