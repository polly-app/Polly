"""`/companion/local/*` and the native socket frames of Private Intelligence.

Every route needs the token and the companion on (`require_companion_on`), like every companion
route. Screen text never crosses these routes: the fill goes over the app's own socket.

| Route | Does |
| --- | --- |
| `GET /companion/local/status` | The mode, its models, sources, last build and the one problem |
| `PUT /companion/local/settings` | On or off, the model pick, sources, folders, build hour |
| `POST /companion/local/consent` | The mode's consent and the licences accepted |
| `POST /companion/local/download`, `DELETE` | Start or resume the downloads; cancel them |
| `POST /companion/local/repair` | Check every file again, download what is wrong |
| `POST /companion/local/build` | Build now |
| `POST /companion/local/request`, `POST /companion/local/request/reset` | A typed request; a new conversation |
| `GET /companion/local/memory` | People, projects and the counts (`q=` searches) |
| `GET /companion/local/memory/entities/{id}` | One entity's facts and where each came from |
| `PATCH`, `DELETE /companion/local/memory/facts/{id}` | Edit or delete a fact |
| `DELETE /companion/local/memory/entities/{id}` | Forget a person or project |
| `DELETE /companion/local/memory` | Delete the memory (the models stay) |
| `DELETE /companion/local` | Delete the models and the memory |

Frames from the app (`/companion/native`): `local.key {key}` (hex), `local.idle {idleSeconds,
onPower, thermal}`, `local.fill {id, app, bundle, window, field, around}` (answered with
`local.fill.draft`), `local.fill.applied {app, length, sha256}` (the action log)."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import time
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import Field

from ...agents.models import Wire
from .. import native
from ..deps import require_companion_on
from ..service import CompanionService
from . import ask as ask_mod
from . import fill as fill_mod
from .service import LocalError, LocalService
from .settings import ConsentBody, LocalPatch

log = logging.getLogger("polly.companion.local")

ERRORS_409 = {"companion-off", "consent-required", "licence-required", "models-missing", "mode-off", "memory-locked", "no-sources"}


class AskBody(Wire):
    text: str = Field(max_length=2000)


class FactBody(Wire):
    text: str = Field(min_length=3, max_length=500)


def _refuse(e: LocalError) -> HTTPException:
    code = str(e)
    return HTTPException(status.HTTP_409_CONFLICT if code in ERRORS_409 else status.HTTP_400_BAD_REQUEST, code)


def make_router(companion: CompanionService, require_token: Callable, publish: Callable[[dict], None] | None = None) -> APIRouter:
    from .. import local

    svc = LocalService(companion, publish=publish)
    local.service = svc
    install_frames(svc)
    companion.delete_hooks.append(svc.delete_all)
    companion.off_hooks.append(svc.companion_off)
    router = APIRouter(dependencies=[Depends(require_token), Depends(require_companion_on)], tags=["companion"])

    @router.get("/companion/local/status")
    def get_status() -> dict:
        return svc.status()

    @router.put("/companion/local/settings")
    async def put_settings(patch: LocalPatch) -> dict:
        try:
            await svc.update(patch)
        except LocalError as e:
            raise _refuse(e) from e
        return svc.status()

    @router.post("/companion/local/consent")
    async def post_consent(body: ConsentBody) -> dict:
        try:
            await svc.accept(body)
        except LocalError as e:
            raise _refuse(e) from e
        return svc.status()

    @router.post("/companion/local/download")
    async def post_download() -> dict:
        try:
            return await svc.start_download()
        except LocalError as e:
            raise _refuse(e) from e

    @router.delete("/companion/local/download")
    async def cancel_download() -> dict:
        await svc.cancel_download()
        return svc.status()

    @router.post("/companion/local/repair")
    async def post_repair() -> dict:
        try:
            return await svc.repair()
        except LocalError as e:
            raise _refuse(e) from e

    @router.post("/companion/local/build")
    async def post_build() -> dict:
        try:
            return svc.start_build(manual=True)
        except LocalError as e:
            raise _refuse(e) from e

    @router.delete("/companion/local/build")
    async def stop_build() -> dict:
        await svc.stop_build()
        return svc.status()

    @router.post("/companion/local/request")
    async def post_ask(body: AskBody) -> dict:
        if not svc.is_on:
            raise HTTPException(status.HTTP_409_CONFLICT, "mode-off")
        return await ask_mod.answer(svc, body.text)

    @router.post("/companion/local/request/reset")
    def reset_ask() -> dict:
        ask_mod.reset()
        return {"ok": True}

    def memory_or_409():
        mem = svc.ensure_memory()
        if mem is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "memory-locked")
        return mem

    @router.get("/companion/local/memory")
    def get_memory(q: str = "") -> dict:
        mem = memory_or_409()
        q = q.strip()[:100]
        return {
            "stats": mem.stats(),
            "people": mem.entities(("person",), q),
            "projects": mem.entities(("project", "organization", "place", "event"), q),
            "me": {"summary": mem.profile(1)[0], "style": mem.profile(1)[1]},
        }

    @router.get("/companion/local/memory/graph")
    def get_graph() -> dict:
        return memory_or_409().graph()

    @router.get("/companion/local/memory/entities/{entity_id}")
    def get_entity(entity_id: int) -> dict:
        mem = memory_or_409()
        row = mem.db.execute("SELECT id, type, name, emails, org FROM entities WHERE id = ? AND forgotten = 0", (entity_id,)).fetchone()
        if row is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "not-found")
        import json

        from .memory import graph

        return {
            "id": row[0],
            "type": row[1],
            "name": row[2],
            "emails": json.loads(row[3])[:5],
            "org": row[4],
            "summary": mem.profile(entity_id)[0],
            "links": [{"id": i, "name": n, "kind": k} for i, n, k in graph.neighbours(mem.db, entity_id, 8)],
            "facts": mem.facts_of(entity_id),
        }

    @router.patch("/companion/local/memory/facts/{fact_id}")
    async def patch_fact(fact_id: int, body: FactBody) -> dict:
        mem = memory_or_409()
        vec = None
        with contextlib.suppress(Exception):
            vec = (await svc.ensure_runtime().embed([body.text], "document"))[0]
        if not mem.edit_fact(fact_id, body.text.strip(), vec):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "not-found")
        return {"ok": True}

    @router.delete("/companion/local/memory/facts/{fact_id}")
    def delete_fact(fact_id: int) -> dict:
        if not memory_or_409().delete_fact(fact_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "not-found")
        return {"ok": True}

    @router.delete("/companion/local/memory/entities/{entity_id}")
    def forget(entity_id: int) -> dict:
        if not memory_or_409().forget(entity_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "not-found")
        return {"ok": True}

    @router.delete("/companion/local/memory")
    async def delete_memory() -> dict:
        await svc.delete_memory()
        return svc.status()

    @router.delete("/companion/local")
    async def delete_all() -> dict:
        await svc.delete_all()
        return svc.status()

    return router


# --- Frames from the app ----------------------------------------------------------------------


def install_frames(svc: LocalService) -> None:
    def on_key(message: dict[str, Any]) -> None:
        raw = str(message.get("key") or "")
        try:
            key = bytes.fromhex(raw)
        except ValueError:
            return
        svc.set_key(key)

    def on_idle(message: dict[str, Any]) -> None:
        svc.on_idle(message)

    async def fill(message: dict[str, Any]) -> None:
        fid = str(message.get("id") or "")[:64]
        try:
            got = await fill_mod.draft(svc, message)
        except Exception:
            log.exception("the fill failed")
            got = {"error": "model-failed"}
        bridge = native.bridge
        if bridge is not None:
            with contextlib.suppress(Exception):
                await bridge.emit({"type": "local.fill.draft", "id": fid, **got})

    def on_fill(message: dict[str, Any]) -> None:
        asyncio.ensure_future(fill(message))

    def on_applied(message: dict[str, Any]) -> None:
        from .. import computer as computer_mod

        comp = computer_mod.computer
        entry = {"t": round(time.time(), 3), "op": "fill", "app": str(message.get("app") or "")[:120], "outcome": str(message.get("outcome") or "ok")[:20]}
        if isinstance(message.get("length"), int):
            entry["length"] = message["length"]
        if isinstance(message.get("sha256"), str):
            entry["sha256"] = message["sha256"][:64]
        comp.log.path = svc.companion.store.root / "actions.jsonl"
        comp.log.add(entry)

    native.frame_handlers["local.key"] = on_key
    native.frame_handlers["local.idle"] = on_idle
    native.frame_handlers["local.fill"] = on_fill
    native.frame_handlers["local.fill.applied"] = on_applied
