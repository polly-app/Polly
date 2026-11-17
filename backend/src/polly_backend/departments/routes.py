"""HTTP routes of the department kit. Every route needs the token."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from . import images, jobs, motion, registry, tools, tray
from .models import CommentBody, JobBody, JobFrom, PlaceBody, SettingsBody, ToolCall, wire
from .service import DepartmentService, KitError, NotFound

_TYPES = {"png": "image/png", "jpg": "image/jpeg", "webp": "image/webp", "mp4": "video/mp4"}


class ModelBody(BaseModel):
    model: str


def make_router(
    svc: DepartmentService, require_token: Callable, caller: Callable[[str], str | None]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["departments"])

    def refuse(e: KitError) -> HTTPException:
        return HTTPException(404 if isinstance(e, NotFound) else 400, str(e))

    def kinds() -> list[dict]:
        return [k.model_dump(exclude={"knowHow"}) for k in registry.kinds()]

    def extras() -> dict:
        return {"images": images.status().model_dump(), "motion": motion.available()}

    @router.get("/departments/kinds")
    async def list_kinds() -> list[dict]:
        return kinds()

    @router.get("/departments/snapshot")
    async def snapshot() -> dict:
        """Everything the tablet shows: kinds, buildings, jobs, items, and whether pictures can
        be made now."""
        return {"kinds": kinds(), **svc.snapshot(), **extras()}

    @router.get("/departments")
    async def departments() -> list[dict]:
        return svc.snapshot()["departments"]

    @router.post("/departments")
    async def place(body: PlaceBody) -> dict:
        try:
            return wire(await svc.place(body.kindId, body.plotId))
        except KitError as e:
            raise refuse(e) from e

    @router.delete("/departments/{dept_id}")
    async def remove(dept_id: str) -> dict:
        try:
            await svc.remove(dept_id)
        except KitError as e:
            raise refuse(e) from e
        return {"ok": True}

    @router.put("/departments/{dept_id}/settings")
    async def settings(dept_id: str, body: SettingsBody) -> dict:
        try:
            return wire(svc.update_settings(dept_id, body.teamsWithoutAsking))
        except KitError as e:
            raise refuse(e) from e

    @router.get("/departments/{dept_id}/items")
    async def items(dept_id: str) -> list[dict]:
        try:
            svc.department(dept_id)
        except KitError as e:
            raise refuse(e) from e
        return [wire(i) for i in svc.store.items_of(dept_id)]

    @router.post("/departments/{dept_id}/jobs")
    async def new_job(dept_id: str, body: JobBody) -> dict:
        try:
            return wire(jobs.create(svc, dept_id, JobFrom(kind="user"), body.brief, body.count))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/jobs/{job_id}/finish")
    async def finish(job_id: str) -> dict:
        try:
            return wire(jobs.finish(svc, job_id))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/jobs/{job_id}/answer")
    async def answer(job_id: str, body: dict) -> dict:
        try:
            return wire(jobs.answer(svc, job_id, bool(body.get("allow"))))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/approve")
    async def approve(item_id: str) -> dict:
        try:
            return wire(tray.approve(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/comment")
    async def comment(item_id: str, body: CommentBody) -> dict:
        try:
            return wire(tray.comment(svc, item_id, body.text))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/redo")
    async def redo(item_id: str) -> dict:
        try:
            return wire(tray.redo(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/retry")
    async def retry(item_id: str) -> dict:
        try:
            return wire(tray.retry(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.get("/items/{item_id}/file")
    async def file(item_id: str) -> FileResponse:
        """Only files inside the item's department folder."""
        try:
            item = svc.item(item_id)
            path = svc.file_of(item)
        except KitError as e:
            raise refuse(e) from e
        if path is None or not path.is_file():
            raise HTTPException(404, "This item has no file yet.")
        ext = path.suffix.lstrip(".").lower()
        return FileResponse(
            path,
            media_type=_TYPES.get(ext, "application/octet-stream"),
            headers={"Cache-Control": "private, max-age=31536000, immutable"},
        )

    @router.put("/departments/images/model")
    async def image_model(body: ModelBody) -> dict:
        images.save_model(body.model)
        return extras()

    # --- The agents' tool server ---------------------------------------------------------------

    def agent(session: str) -> str:
        agent_id = caller(session)
        if agent_id is None:
            raise HTTPException(403, "This tool session is not known. Start the agent again.")
        return agent_id

    @router.post("/department-tools/list")
    async def tool_list(body: ToolCall) -> list[dict]:
        return tools.listing(svc, agent(body.session))

    @router.post("/department-tools/{name}")
    async def tool_call(name: str, body: ToolCall) -> dict:
        try:
            return {"ok": True, "result": await tools.call(svc, agent(body.session), name, body.args)}
        except KitError as e:
            raise refuse(e) from e

    return router
