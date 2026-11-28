"""HTTP routes that work while the companion is off: its settings, consent, and "Delete my
companion data". Every other companion route sits behind `deps.require_companion_on`."""

import asyncio
from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from . import computer, native
from .models import ConsentBody, SettingsPatch
from .service import CompanionError, CompanionService


def loosens(patch: SettingsPatch, svc: CompanionService) -> str | None:
    """Why a token holder may not send this patch (it would widen what Polly may do), else None.
    Only the Mac app, over its own socket, turns computer use on (review-3, finding 18); mutes
    and the deny list may only grow over HTTP."""
    now = svc.settings
    if patch.computer_use is True:
        return "computer-use-only-from-the-app"
    if patch.deny_apps is not None:
        have = {n.strip().lower() for n in patch.deny_apps}
        if any(n.strip().lower() not in have for n in now.deny_apps):
            return "deny-list-only-grows"
    if patch.muted_kinds is not None and any(
        patch.muted_kinds.get(k, 0.0) < until for k, until in now.muted_kinds.items()
    ):
        return "mutes-only-grow"
    return None


def make_router(svc: CompanionService, require_token: Callable) -> APIRouter:
    def set_computer_use(message: dict) -> None:
        # Only `/companion/native` (per-launch secret) reaches this: the app asked the user first.
        if isinstance(message.get("on"), bool):
            asyncio.ensure_future(svc.update(SettingsPatch(computer_use=message["on"])))

    native.frame_handlers["set-computer-use"] = set_computer_use
    router = APIRouter(dependencies=[Depends(require_token)], tags=["companion"])

    @router.get("/companion/settings")
    def get_settings() -> dict:
        return svc.wire()

    @router.put("/companion/settings")
    async def put_settings(patch: SettingsPatch) -> dict:
        if (why := loosens(patch, svc)) is not None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, why)
        try:
            await svc.update(patch)
        except CompanionError as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
        await computer.warm_if_ready(svc)  # M10: "Keep the brain ready"
        return svc.wire()

    @router.get("/companion/brain-options")
    def brain_options(harness: str = "") -> dict:
        """What Settings › Companion offers for the brain on `harness` (empty: the brain's own):
        the models and effort levels the harness lists, and what the recommended pick is."""
        from .. import harness_setup, harnesses
        from . import brain

        hid = harness.strip() or brain.harness_for(svc.settings)
        h = harnesses.find(hid)
        if h is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "unknown-harness")
        models = harness_setup.models(h)
        efforts = harness_setup.efforts(h)
        model, effort = brain.recommended(h)

        def name(value: str, listed: list) -> str:
            if value == harness_setup.AUTO:
                return "the harness's default"
            return next((c.name for c in listed if c.value == value), value)

        return {
            "harness": h.id,
            "harnessName": h.name,
            "models": None if models is None else [c.model_dump(by_alias=True) for c in models],
            "efforts": [c.model_dump(by_alias=True) for c in efforts],
            "recommended": {
                "model": model,
                "modelName": name(model, models or []),
                "effort": effort,
                "effortName": name(effort, efforts),
                "office": h.id not in ("claude-code", "kiro") and h.id == harness_setup.harness_id(),
            },
        }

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
