"""Phone calls over HTTP: the setup (Settings › Phone and the card's inline setup), the calls,
what the user does with them, and the `polly-calls` tool server's calls."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import Field

from ..agents.models import AgentRecord, Wire
from .models import Approve, BriefEdit, Call, CallError, SetupUpdate, SetupView, TestCall, Voice
from .service import CallService
from .tools import TOOLS


class ToolCall(Wire):
    agent_id: str
    args: dict = Field(default_factory=dict)


def _bad(e: CallError) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))


def make_router(
    svc: CallService, require_token: Callable, record_of: Callable[[str], AgentRecord | None]
) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["calls"])

    # --- Setup ---

    @router.get("/calls/setup")
    async def get_setup() -> SetupView:
        svc.resume()
        return svc.setup.view()

    @router.put("/calls/setup")
    async def put_setup(body: SetupUpdate) -> SetupView:
        try:
            return await svc.save_setup(body)
        except CallError as e:
            raise _bad(e) from e

    @router.delete("/calls/setup")
    async def delete_setup() -> SetupView:
        return await svc.forget_setup()

    @router.get("/calls/voices")
    async def voices() -> list[Voice]:
        try:
            return await svc.voices()
        except CallError as e:
            raise _bad(e) from e

    @router.post("/calls/test")
    async def test_call(body: TestCall) -> Call:
        svc.resume()
        try:
            return await svc.test(body.to)
        except CallError as e:
            raise _bad(e) from e

    # --- Calls ---

    @router.get("/calls")
    async def list_calls() -> list[Call]:
        svc.resume()
        return svc.all()

    @router.get("/calls/{call_id}")
    async def get_call(call_id: str) -> Call:
        try:
            return svc.get(call_id)
        except CallError as e:
            raise HTTPException(status.HTTP_404_NOT_FOUND, str(e)) from e

    @router.patch("/calls/{call_id}")
    async def edit_call(call_id: str, body: BriefEdit) -> Call:
        try:
            return svc.edit(call_id, body)
        except CallError as e:
            raise _bad(e) from e

    async def act(work) -> Call:
        svc.resume()
        try:
            return await work
        except CallError as e:
            raise _bad(e) from e

    @router.post("/calls/{call_id}/approve")
    async def approve(call_id: str, body: Approve) -> Call:
        return await act(svc.approve(call_id, body.brief))

    @router.post("/calls/{call_id}/cancel")
    async def cancel(call_id: str) -> Call:
        try:
            return svc.cancel(call_id)
        except CallError as e:
            raise _bad(e) from e

    @router.post("/calls/{call_id}/end")
    async def end(call_id: str) -> Call:
        return await act(svc.end(call_id))

    @router.post("/calls/{call_id}/takeover")
    async def take_over(call_id: str) -> Call:
        return await act(svc.take_over(call_id))

    @router.post("/calls/{call_id}/retry")
    async def retry(call_id: str) -> Call:
        return await act(svc.retry(call_id))

    # --- The agents' tool server ---

    @router.get("/calls-tools")
    async def tools(agentId: str = "") -> list[dict]:
        return TOOLS

    @router.post("/calls-tools/{name}")
    async def run_tool(name: str, body: ToolCall) -> dict:
        svc.resume()
        record = record_of(body.agent_id)
        if record is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "There is no such agent.")
        try:
            if name == "place_call":
                return {"result": svc.place(record, body.args)}
            if name == "get_call":
                return {"result": svc.look(body.args)}
        except CallError as e:
            raise _bad(e) from e
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"There is no tool {name!r}.")

    return router
