"""HTTP routes of the department kit. Every route needs the token, except `/signed/...`: the
short-lived signed paths a sandboxed frame loads a video or poster from (it must never hold the
token). A signature names one item and expires after ten minutes."""

from collections.abc import Callable
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from . import (
    archive,
    engine,
    images,
    inputs,
    jobs,
    motion,
    notes,
    registry,
    signing,
    studio,
    tools,
    tray,
)
from .engine.refusal import Refusal
from .models import (
    CommentBody,
    HandoffBody,
    JobBody,
    JobFrom,
    NoteBody,
    NoteChange,
    PlaceBody,
    SettingsBody,
    ToolCall,
    wire,
)
from .service import DepartmentService, KitError, NotFound
from .store import inside

_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "svg": "image/svg+xml",
    "mp4": "video/mp4",
    "webm": "video/webm",
    "wav": "audio/wav",
    "mp3": "audio/mpeg",
    "m4a": "audio/mp4",
    "pdf": "application/pdf",
    "json": "application/json",
    "srt": "text/plain; charset=utf-8",
    "vtt": "text/vtt; charset=utf-8",
    "html": "text/html; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "mjs": "text/javascript; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "txt": "text/plain; charset=utf-8",
    "woff2": "font/woff2",
    "woff": "font/woff",
    "ttf": "font/ttf",
    "otf": "font/otf",
    "glb": "model/gltf-binary",
}
# The parts of an item `?part=` names, besides `still:<note id>`. `main` is the same as `file`.
PARTS = ("main", "file", "cover", "report", "webm", "pdf", "captions")
# A frame's files: sandboxed even when opened on their own, never sniffed, never cached long.
_FRAME_HEADERS = {
    "Content-Security-Policy": "sandbox allow-scripts allow-pointer-lock",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "private, max-age=60",
    "Access-Control-Allow-Origin": "*",
    "Cross-Origin-Resource-Policy": "cross-origin",
}


class ModelBody(BaseModel):
    model: str


class SignedBody(BaseModel):
    # What the frame opens first: "page" (the composition page, the default when the
    # item has one), or a part ("main", "cover", ...).
    part: str = Field(default="", max_length=40)


class NoteRequest(NoteBody):
    # A PNG or JPEG data URL of the frame, when the editor took it (a screenshot of the page).
    still: str = Field(default="", max_length=9_000_000)


def _part_path(svc: DepartmentService, item_id: str, part: str):
    """The file for one part of an item, inside its department's folder, or None."""
    item = svc.item(item_id)
    dept = svc.department(item.departmentId)
    workspace = svc.kind_of(dept).workspace
    name = ""
    if part in ("main", "file"):
        name = item.file
    elif part == "cover":
        name = item.cover
    elif part == "report":
        name = item.report
    elif part in ("webm", "pdf") and item.file:
        name = item.file.rsplit(".", 1)[0] + "." + part
    elif part == "captions":
        for ext in ("vtt", "srt"):
            candidate = f"{studio.ITEMS}/{item.id}/captions.{ext}"
            path = svc.store.file_path(workspace, candidate)
            if path is not None and path.is_file():
                return path
        return None
    elif part.startswith("still:"):
        note = svc.store.notes.get(part.removeprefix("still:"))
        if note is None or note.itemId != item.id:
            return None
        name = note.still
    else:
        raise KitError(f"Ask for one of {', '.join(PARTS)} or still:<note id>.")
    return svc.store.file_path(workspace, name) if name else None


def _send(path, headers: dict | None = None) -> FileResponse:
    ext = path.suffix.lstrip(".").lower()
    return FileResponse(path, media_type=_TYPES.get(ext, "application/octet-stream"), headers=headers)


def make_router(
    svc: DepartmentService, require_token: Callable, caller: Callable[[str], str | None]
) -> APIRouter:
    outer = APIRouter()
    router = APIRouter(dependencies=[Depends(require_token)], tags=["departments"])

    def refuse(e: KitError) -> HTTPException:
        return HTTPException(404 if isinstance(e, NotFound) else 400, str(e))

    def kinds() -> list[dict]:
        return [k.model_dump(exclude={"knowHow"}) for k in registry.kinds()]

    def extras() -> dict:
        return {"images": images.status().model_dump(), "motion": motion.available(), "engine": engine.status()}

    @router.get("/departments/kinds")
    async def list_kinds() -> list[dict]:
        return kinds()

    @router.get("/departments/snapshot")
    async def snapshot() -> dict:
        """Everything the tablet shows: kinds, buildings, jobs, items, notes, renders in
        progress, and whether pictures and the engine can run now."""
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
            return wire(svc.update_settings(dept_id, body.teamsWithoutAsking, body.maxSeconds))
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
            return wire(
                jobs.create(
                    svc,
                    dept_id,
                    JobFrom(kind="user"),
                    body.brief,
                    body.count,
                    work_kind=body.workKind,
                    fmt=body.format,
                    items=body.items,
                )
            )
        except KitError as e:
            raise refuse(e) from e

    @router.post("/departments/{dept_id}/handoff")
    async def handoff(dept_id: str, body: HandoffBody) -> dict:
        """Work for one resident: the one named, else a free one, else a new hire."""
        try:
            return jobs.hand_off(
                svc,
                dept_id,
                body.brief,
                body.count,
                agent_id=body.agentId,
                work_kind=body.workKind,
                fmt=body.format,
                items=body.items,
            )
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

    @router.post("/jobs/{job_id}/inputs")
    async def add_input(job_id: str, file: Annotated[UploadFile, File()]) -> dict:
        """One file into the job's folder (multipart, field `file`)."""

        async def chunks():
            while chunk := await file.read(1024 * 1024):
                yield chunk

        try:
            return wire(await inputs.upload(svc, job_id, file.filename or "input", chunks()))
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

    @router.post("/items/{item_id}/cancel")
    async def cancel(item_id: str) -> dict:
        """Stops a render that is waiting or running; the item fails with a Retry."""
        try:
            return wire(studio.cancel(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/archive")
    async def archive_item(item_id: str) -> dict:
        """Hides the result (every version) from the studio's lists and screens. Refused while
        it is being made."""
        try:
            return wire(archive.archive(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/unarchive")
    async def unarchive_item(item_id: str) -> dict:
        """Puts an archived result back."""
        try:
            return wire(archive.restore(svc, item_id))
        except KitError as e:
            raise refuse(e) from e

    @router.delete("/items/{item_id}")
    async def delete_item(item_id: str) -> dict:
        """Deletes an archived result for good: every version and its files."""
        try:
            return {"ok": True, "removed": archive.delete(svc, item_id)}
        except KitError as e:
            raise refuse(e) from e

    @router.post("/items/{item_id}/notes")
    async def add_note(item_id: str, body: NoteRequest) -> dict:
        """A note at a moment (or over a stretch) and a spot, maybe with a drawing, a picked
        element or a hand edit of the timeline. It only pins: nothing is sent until Send back.
        The backend makes the still (unless the editor sent one, as with a drawing) and finds the
        element from the render report."""
        try:
            note = await notes.add(
                svc, item_id, body.text, body.at, body.x, body.y, body.still,
                to=body.to, element=body.element, marks=body.marks, edit=body.edit,
            )
        except Refusal as r:
            raise HTTPException(400, r.line) from r
        except KitError as e:
            raise refuse(e) from e
        return wire(note)

    @router.patch("/items/{item_id}/notes/{note_id}")
    async def change_note(item_id: str, note_id: str, body: NoteChange) -> dict:
        """New words for a note not yet sent back."""
        try:
            return wire(notes.change(svc, item_id, note_id, body.text))
        except KitError as e:
            raise refuse(e) from e

    @router.delete("/items/{item_id}/notes/{note_id}")
    async def remove_note(item_id: str, note_id: str) -> dict:
        """Drops a note not yet sent back."""
        try:
            notes.remove(svc, item_id, note_id)
        except KitError as e:
            raise refuse(e) from e
        return {"ok": True}

    @router.post("/items/{item_id}/notes/{note_id}/reopen")
    async def reopen_note(item_id: str, note_id: str) -> dict:
        """Puts a note the maker marked back on the newest version, open."""
        try:
            return wire(await notes.reopen(svc, item_id, note_id))
        except Refusal as r:
            raise HTTPException(400, r.line) from r
        except KitError as e:
            raise refuse(e) from e

    @router.get("/items/{item_id}/notes")
    async def list_notes(item_id: str) -> list[dict]:
        try:
            return [wire(n) for n in notes.listing(svc, item_id)]
        except KitError as e:
            raise refuse(e) from e

    @router.get("/items/{item_id}/file")
    async def file(item_id: str, part: str = Query("main", max_length=80)) -> FileResponse:
        """Only files inside the item's department folder: the result (`main`, also `file`), its
        `cover`, `report`, `webm`, `pdf`, `captions`, or `still:<note id>`."""
        try:
            path = _part_path(svc, item_id, part)
        except KitError as e:
            raise refuse(e) from e
        if path is None or not path.is_file():
            raise HTTPException(404, "This item has no such file yet.")
        return _send(path, {"Cache-Control": "private, max-age=60", "X-Content-Type-Options": "nosniff"})

    @router.post("/items/{item_id}/signed")
    async def signed(item_id: str, body: SignedBody | None = None) -> dict:
        """A URL a sandboxed frame can load this item's files from, for ten minutes. `url` opens
        the asked part (the page by default); files next to it load under the same `path`."""
        try:
            item = svc.item(item_id)
        except KitError as e:
            raise refuse(e) from e
        part = (body.part if body else "") or "page"
        if part == "page":
            first = studio.ENTRY if studio.has_page(svc, item) else "main"
        elif part in PARTS or part.startswith("still:"):
            first = part
        else:
            raise HTTPException(400, f"Ask for page, one of {', '.join(PARTS)}, or still:<note id>.")
        signature, expires = signing.sign(item_id)
        prefix = f"/signed/{signature}/"
        return {"url": prefix + first, "path": prefix, "expiresAt": expires}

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

    # --- Design files (the UI Studio's items) -------------------------------------------------

    from .design import routes as design_routes

    router.include_router(design_routes.make_router(svc))

    # --- Signed paths for sandboxed frames (no token) --------------------------------------------

    @outer.get("/signed/{signature}/{path:path}", include_in_schema=False)
    async def media(signature: str, path: str) -> FileResponse:
        item_id = signing.item_of(signature)
        if item_id is None or item_id not in svc.store.items:
            raise HTTPException(403, "This link has expired. Open the item again.")
        try:
            if path in PARTS or path.startswith("still:"):
                found = _part_path(svc, item_id, path)
            else:
                item = svc.item(item_id)
                dept = svc.department(item.departmentId)
                found = inside(svc.folder_of(dept) / studio.ITEMS / item_id, path or studio.ENTRY)
        except KitError:
            found = None
        if found is None or not found.is_file():
            raise HTTPException(404, "No such file.")
        return _send(found, _FRAME_HEADERS)

    outer.include_router(router)
    return outer
