"""HTTP routes of the marketplace. `main.py` mounts them behind the token."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from ..agents.manager import BadRequest, Conflict
from . import catalog
from .models import Catalog, Hire, Hired, Template
from .service import Marketplace, NotFound


def make_router(market: Marketplace, require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["marketplace"])

    @router.get("/marketplace", response_model_by_alias=True)
    def list_templates() -> Catalog:
        return catalog.catalog()

    @router.get("/marketplace/hired")
    def hired() -> dict[str, list[str]]:
        """Template id to the agents hired from it, so cards can say "In your office"."""
        return market.hired_from()

    @router.get("/marketplace/{template_id}", response_model_by_alias=True)
    def one(template_id: str) -> Template:
        t = catalog.find(template_id)
        if t is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        return t

    @router.post(
        "/marketplace/{template_id}/hire",
        status_code=status.HTTP_201_CREATED,
        response_model_by_alias=True,
    )
    async def hire(template_id: str, body: Hire) -> Hired:
        try:
            return await market.hire(template_id, body)
        except NotFound as e:
            raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e

    return router
