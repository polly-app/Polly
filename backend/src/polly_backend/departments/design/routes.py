"""HTTP routes of design files, for the design editor (`web/src/office/design/designApi.ts`). All
need the token (they are added to the kit's router). A refusal answers a status and a plain
`detail` sentence the editor shows as it is: 422 for a refused change, 404 for something gone,
413 and 415 for a picture too big or not a picture, 503 when Chrome is missing."""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response

from ..errors import KitError, NotFound
from ..service import DepartmentService
from . import assets, chrome, figma_import, kit, ops
from .model import (
    USER,
    CommentStateBody,
    ExportBody,
    FigmaImportBody,
    NewCommentBody,
    OpsBody,
    ReplyBody,
)

_ASSET_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
}
# An SVG opened on its own runs nothing and loads nothing.
_SVG_HEADERS = {**_ASSET_HEADERS, "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"}


def _status(e: KitError) -> int:
    text = str(e)
    if isinstance(e, figma_import.FigmaError):
        return e.status
    if isinstance(e, NotFound):
        return 404
    if text == assets.TOO_BIG:
        return 413
    if text == assets.NOT_A_PICTURE:
        return 415
    if text in (chrome.MISSING, chrome.FAILED):
        return 503
    return 422


def refuse(e: KitError) -> HTTPException:
    return HTTPException(_status(e), str(e))


def make_router(svc: DepartmentService) -> APIRouter:
    router = APIRouter(tags=["designs"])

    def design(item_id: str):
        try:
            return kit.design_item(svc, item_id)
        except KitError as e:
            raise refuse(e) from e

    # --- Figma (before /designs/{item_id}, which would take "figma" for an item id) ----------------

    @router.get("/designs/figma")
    async def figma_settings() -> dict:
        """Whether a Figma access token is kept (never the token itself)."""
        return {"tokenSaved": bool(figma_import.saved_token())}

    @router.delete("/designs/figma/token")
    async def forget_figma_token() -> dict:
        figma_import.forget_token()
        return {"tokenSaved": bool(figma_import.saved_token())}

    @router.post("/designs/{item_id}/import/figma")
    async def import_figma(item_id: str, body: FigmaImportBody) -> dict:
        """A Figma file or layer into the design, as one batch: `{rev, pageId, nodeIds,
        warnings}`."""
        item = design(item_id)
        try:
            return await figma_import.import_figma(
                svc, item, body.url, USER, token=body.token or "", remember=body.remember, page_id=body.pageId
            )
        except KitError as e:
            raise refuse(e) from e

    @router.get("/designs/{item_id}")
    async def load(item_id: str) -> dict:
        """The design file: `{rev, doc, readOnly}`."""
        item = design(item_id)
        try:
            rev, doc = kit.files(svc).read(item)
        except KitError as e:
            raise HTTPException(404, str(e)) from e
        return {"rev": rev, "doc": doc, "readOnly": bool(kit.read_only(svc, item))}

    @router.post("/designs/{item_id}/ops")
    async def apply(item_id: str, body: OpsBody) -> dict:
        """Applies a batch whole or not at all; `{rev, ids}`. Everyone gets `design.ops`."""
        item = design(item_id)
        try:
            rev, ids, _ = kit.edit(svc, item, body.ops, USER, body.batchId)
        except ops.OpError as e:
            raise HTTPException(422, f"{str(e)[0].upper()}{str(e)[1:]}.") from e
        except KitError as e:
            raise refuse(e) from e
        return {"rev": rev, "ids": ids}

    @router.post("/designs/{item_id}/assets")
    async def upload(item_id: str, file: Annotated[UploadFile, File()]) -> dict:
        """A picture for the design (multipart, field `file`): `{asset, width, height, type}`."""
        item = design(item_id)

        async def chunks():
            while chunk := await file.read(1024 * 1024):
                yield chunk

        try:
            return await assets.save_stream(kit.dept_folder(svc, item), chunks())
        except KitError as e:
            raise refuse(e) from e

    @router.get("/design-assets/{dept_id}/{asset}")
    async def asset(dept_id: str, asset: str) -> FileResponse:
        """A picture of a studio's designs, by its content name only."""
        dept = svc.store.departments.get(dept_id)
        path = assets.path_of(svc.folder_of(dept), asset) if dept is not None else None
        if path is None:
            raise HTTPException(404, assets.NO_SUCH)
        ext = path.suffix.lstrip(".")
        headers = _SVG_HEADERS if ext == "svg" else _ASSET_HEADERS
        return FileResponse(path, media_type=assets.TYPES[ext], headers=headers)

    @router.post("/designs/{item_id}/export")
    async def export(item_id: str, body: ExportBody) -> Response:
        """The design (or one layer) as PNG, PDF, HTML with its CSS, or JSON."""
        item = design(item_id)
        try:
            data, media, name = await kit.export(svc, item, body.nodeId, body.format, body.scale)
        except KitError as e:
            raise refuse(e) from e
        safe = name.encode("ascii", "ignore").decode() or "design"
        return Response(
            data,
            media_type=media,
            headers={"Content-Disposition": f'attachment; filename="{safe}"', "X-Content-Type-Options": "nosniff"},
        )

    @router.post("/designs/{item_id}/restore")
    async def restore(item_id: str) -> dict:
        """A new version made from this one (older, or approved): `{itemId}`."""
        item = design(item_id)
        try:
            version = kit.restore(svc, item)
        except KitError as e:
            raise refuse(e) from e
        return {"itemId": version.id}

    # --- Comments ---------------------------------------------------------------------------------

    @router.get("/designs/{item_id}/comments")
    async def list_comments(item_id: str) -> list[dict]:
        item = design(item_id)
        return [c.model_dump() for c in kit.comments(svc).of(item.id)]

    @router.post("/designs/{item_id}/comments")
    async def add_comment(item_id: str, body: NewCommentBody) -> dict:
        item = design(item_id)
        try:
            _, doc = kit.files(svc).read(item)
            comment = kit.comments(svc).add(item, doc, USER, body.pageId, body.nodeId, body.x, body.y, body.text)
        except KitError as e:
            raise refuse(e) from e
        return comment.model_dump()

    def comment_of(comment_id: str):
        try:
            comment = kit.comments(svc).get(comment_id)
        except KitError as e:
            raise refuse(e) from e
        if comment.itemId not in svc.store.items:
            raise HTTPException(404, "That comment's design is gone.")
        return comment

    @router.post("/design-comments/{comment_id}/replies")
    async def reply(comment_id: str, body: ReplyBody) -> dict:
        comment = comment_of(comment_id)
        try:
            return kit.comments(svc).reply(comment.id, USER, body.text).model_dump()
        except KitError as e:
            raise refuse(e) from e

    @router.put("/design-comments/{comment_id}")
    async def set_state(comment_id: str, body: CommentStateBody) -> dict:
        comment = comment_of(comment_id)
        return kit.comments(svc).set_state(comment.id, body.state).model_dump()

    @router.delete("/design-comments/{comment_id}")
    async def remove(comment_id: str) -> dict:
        comment = comment_of(comment_id)
        kit.comments(svc).remove(comment.id)
        return {"ok": True}

    return router
