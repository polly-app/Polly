"""HTTP routes that work while the companion is off: its settings, consent, and "Delete my
companion data". Every other companion route sits behind `deps.require_companion_on`."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from . import computer
from .models import ConsentBody, SettingsPatch
from .service import CompanionError, CompanionService


def make_router(svc: CompanionService, require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["companion"])

    @router.get("/companion/settings")
    def get_settings() -> dict:
        return svc.wire()

    @router.put("/companion/settings")
    async def put_settings(patch: SettingsPatch) -> dict:
        try:
            await svc.update(patch)
        except CompanionError as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
        await computer.warm_if_ready(svc)  # M10: "Keep the brain ready"
        return svc.wire()

    @router.post("/companion/consent")
    async def consent(body: ConsentBody) -> dict:
        try:
            await svc.accept_consent(body.version)
        except CompanionError as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
        return svc.wire()

    @router.delete("/companion/data")
    async def delete_data() -> dict:
        failed = await svc.delete_data()
        return {**svc.wire(), "deleteFailed": failed} if failed else svc.wire()

    return router
