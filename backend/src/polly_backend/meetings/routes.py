"""HTTP routes of meetings: the host's page (record, brief, context, the agent, the room, chat and
asks, the end) and the `polly-meeting` tool server's calls. Async, so every event goes out on the
hub from its own loop."""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from .models import (
    AttachBody,
    BriefBody,
    BringBody,
    CaptionBody,
    HearBody,
    NewMeeting,
    RoomBody,
    SayBody,
    SettingsBody,
    StillBody,
    TaskBody,
    ToolCall,
)
from .service import Forbidden, MeetingError, MeetingService, NotFoundError
from .tools import ToolError, call, tools_list


def make_router(svc: MeetingService, require_token: Callable) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)], tags=["meetings"])

    def refused(e: Exception) -> HTTPException:
        if isinstance(e, NotFoundError):
            return HTTPException(status.HTTP_404_NOT_FOUND, str(e))
        if isinstance(e, Forbidden):
            return HTTPException(status.HTTP_403_FORBIDDEN, str(e))
        return HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    @router.post("/meetings")
    async def open_meeting(body: NewMeeting) -> dict:
        try:
            return svc.wire(svc.open(body.id, body.title))
        except MeetingError as e:
            raise refused(e) from e

    @router.get("/meetings")
    async def meetings(past: int = 0) -> list[dict]:
        return svc.past() if past else svc.summaries()

    @router.get("/meetings/{meeting_id}")
    async def meeting(meeting_id: str) -> dict:
        try:
            return svc.wire(svc.get(meeting_id))
        except MeetingError as e:
            raise refused(e) from e

    @router.put("/meetings/{meeting_id}/brief")
    async def brief(meeting_id: str, body: BriefBody) -> dict:
        try:
            return svc.wire(svc.set_brief(meeting_id, body))
        except MeetingError as e:
            raise refused(e) from e

    @router.get("/meetings/{meeting_id}/context-options")
    async def options(meeting_id: str) -> dict:
        try:
            svc.get(meeting_id)
        except MeetingError as e:
            raise refused(e) from e
        return await svc.options()

    @router.post("/meetings/{meeting_id}/attachments")
    async def attach(meeting_id: str, body: AttachBody) -> dict:
        try:
            return svc.wire(await svc.attach(meeting_id, body))
        except MeetingError as e:
            raise refused(e) from e

    @router.delete("/meetings/{meeting_id}/attachments/{attachment_id}")
    async def detach(meeting_id: str, attachment_id: str) -> dict:
        try:
            return svc.wire(svc.detach(meeting_id, attachment_id))
        except MeetingError as e:
            raise refused(e) from e

    @router.post("/meetings/{meeting_id}/agent")
    async def bring(meeting_id: str, body: BringBody) -> dict:
        try:
            return svc.wire(await svc.bring(meeting_id, body.agent_id))
        except MeetingError as e:
            raise refused(e) from e

    @router.delete("/meetings/{meeting_id}/agent")
    async def remove(meeting_id: str) -> dict:
        try:
            return svc.wire(await svc.remove(meeting_id))
        except MeetingError as e:
            raise refused(e) from e

    @router.put("/meetings/{meeting_id}/settings")
    async def settings(meeting_id: str, body: SettingsBody) -> dict:
        try:
            return svc.wire(svc.settings(meeting_id, body))
        except MeetingError as e:
            raise refused(e) from e

    @router.put("/meetings/{meeting_id}/room")
    async def room(meeting_id: str, body: RoomBody) -> dict:
        try:
            svc.room(meeting_id, body)
        except MeetingError as e:
            raise refused(e) from e
        return {"ok": True}

    @router.post("/meetings/{meeting_id}/chat")
    async def chat(meeting_id: str, body: SayBody) -> dict:
        try:
            svc.chat(meeting_id, body.from_, body.name, body.text)
        except MeetingError as e:
            raise refused(e) from e
        return {"ok": True}

    @router.post("/meetings/{meeting_id}/asks")
    async def ask(meeting_id: str, body: SayBody) -> dict:
        try:
            return svc.ask(meeting_id, body.from_, body.name, body.text)
        except MeetingError as e:
            raise refused(e) from e

    @router.post("/meetings/{meeting_id}/end")
    async def end(meeting_id: str) -> dict:
        try:
            return svc.wire(await svc.end(meeting_id))
        except MeetingError as e:
            raise refused(e) from e

    # --- meeting-notes ----------------------------------------------------------------------------

    @router.post("/meetings/{meeting_id}/hear")
    async def hear(meeting_id: str, body: HearBody) -> dict:
        try:
            return await svc.hear(meeting_id, body)
        except MeetingError as e:
            raise refused(e) from e

    @router.post("/meetings/{meeting_id}/captions")
    async def captions(meeting_id: str, body: CaptionBody) -> dict:
        try:
            return svc.caption(meeting_id, body).wire()
        except MeetingError as e:
            raise refused(e) from e

    @router.post("/meetings/{meeting_id}/actions/{n}/task")
    async def task(meeting_id: str, n: int, body: TaskBody) -> dict:
        try:
            return svc.wire(svc.task(meeting_id, n, body.agent_id))
        except MeetingError as e:
            raise refused(e) from e

    @router.post("/meetings/{meeting_id}/still")
    async def still(meeting_id: str, body: StillBody) -> dict:
        try:
            return svc.still(meeting_id, body)
        except MeetingError as e:
            raise refused(e) from e

    @router.get("/meetings/{meeting_id}/boards/{board_id}")
    async def board(meeting_id: str, board_id: str) -> dict:
        try:
            return {"html": svc.board_html(meeting_id, board_id)}
        except MeetingError as e:
            raise refused(e) from e

    @router.delete("/meetings/{meeting_id}")
    async def delete(meeting_id: str) -> dict:
        try:
            svc.delete(meeting_id)
        except MeetingError as e:
            raise refused(e) from e
        return {"ok": True}

    @router.get("/meeting-tools")
    async def tools(meetingId: str = "") -> list[dict]:
        return tools_list()

    @router.post("/meeting-tools/{name}")
    async def run_tool(name: str, body: ToolCall) -> dict:
        try:
            return {"result": call(svc, body.meeting_id, body.agent_id, name, body.args)}
        except ToolError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    return router
