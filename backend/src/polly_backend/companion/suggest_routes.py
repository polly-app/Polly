"""Proactive suggestions: the routes the tablet and the Mac app's reader use.

- `GET /companion/suggest/adapters`: each adapter's `spec` (where to look, what to extract, the plain
  line for its Settings switch) and whether the user turned it on. The Mac app's generic reader
  takes its orders from this and nothing else.
- `GET /companion/suggest/todos`, `DELETE /companion/suggest/todos/{id}`: the accepted to-dos.
- `POST /companion/suggest/fact`: the same as a `fact` frame on the native socket, but only while
  `POLLY_COMPANION_FAKE` is on (a browser demo and tests with no Mac).

Cards and their buttons do not use HTTP: facts come in and cards go out over the native socket
(`suggest.py`), so a process that only holds the token cannot press Apply. Every route here sits
behind `require_companion_on`."""

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import APIRouter, Body, Depends, HTTPException, status

from . import adapters, context
from .deps import require_companion_on
from .service import CompanionService
from .suggest import engine


def make_router(svc: CompanionService, require_token: Callable) -> APIRouter:
    engine.bind(svc)
    problems = adapters.load_sites(svc.store.root / "sites")
    router = APIRouter(dependencies=[Depends(require_token), Depends(require_companion_on)], tags=["companion"])

    @router.get("/companion/suggest/adapters")
    def list_adapters() -> dict:
        on = set(svc.settings.proactive_apps)
        return {
            "adapters": [{**a.spec(), "enabled": a.id in on} for a in adapters.all_adapters()],
            "siteProblems": problems,
            # The same rules the snapshot op gets, so the reader skips a deny-listed app or a private window.
            "read": context.request_args(svc.settings, "never"),
        }

    @router.get("/companion/suggest/todos")
    def list_todos() -> dict:
        return {"todos": engine.todos.list()}

    @router.delete("/companion/suggest/todos/{todo_id}")
    async def delete_todo(todo_id: str) -> dict:
        if not engine.todos.remove(todo_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such to-do")
        await engine.emit_todos()
        return {"todos": engine.todos.list()}

    @router.post("/companion/suggest/fact")
    async def post_fact(fact: Annotated[dict[str, Any], Body()]) -> dict:
        if not svc.fake:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "not found")
        return {"result": await engine.on_fact(fact)}

    return router
