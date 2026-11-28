"""HTTP routes of share links: an agent's share sheet (its link, what it carries, make or update
it, turn it off), and a link opened and added ("Add from link" and `polly://agent/<id>`)."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from ..marketplace.service import NotFound
from .models import AddedShared, AddShared, OpenedShare, OpenLink, ShareBody, ShareState
from .service import ShareError, SharingService


def make_router(svc: SharingService, require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["sharing"])

    def refused(e: Exception) -> HTTPException:
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    @router.get("/agents/{agent_id}/share", response_model_by_alias=True)
    async def state(agent_id: str) -> ShareState:
        try:
            return svc.state(agent_id)
        except ShareError as e:
            raise refused(e) from e

    @router.post("/agents/{agent_id}/share", response_model_by_alias=True)
    async def share(agent_id: str, body: ShareBody) -> ShareState:
        try:
            return await svc.share(agent_id, body.skills, body.look)
        except ShareError as e:
            raise refused(e) from e

    @router.delete("/agents/{agent_id}/share", response_model_by_alias=True)
    async def unshare(agent_id: str) -> ShareState:
        try:
            return await svc.unshare(agent_id)
        except ShareError as e:
            raise refused(e) from e

    @router.post("/shared/open", response_model_by_alias=True)
    async def open_link(body: OpenLink) -> OpenedShare:
        try:
            return await svc.open(body.link)
        except ShareError as e:
            raise refused(e) from e

    @router.post("/shared/add", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    async def add(body: AddShared) -> AddedShared:
        try:
            return await svc.add(body)
        except (ShareError, NotFound) as e:
            raise refused(e) from e

    return router
