"""The agent routes of the shared contract. `main.py` mounts them behind `require_token`."""

import re

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import FileResponse

from .. import attachments
from .manager import AgentManager, BadRequest, Conflict, NotFound
from .models import (
    AgentOptions,
    AgentRecord,
    CreateAgent,
    Decide,
    FolderSettings,
    Message,
    SendMessage,
    SetDefaultFolder,
    SetOption,
    Transcript,
    UpdateAgent,
)

# Saved image names: a content hash and a known extension (`session.save_image`).
_IMAGE_NAME = re.compile(r"[0-9a-f]{24}\.(png|jpg|gif|webp)")


def build_router(manager: AgentManager) -> APIRouter:
    router = APIRouter()

    def missing(e: NotFound) -> HTTPException:
        return HTTPException(status.HTTP_404_NOT_FOUND, str(e))

    @router.get("/agents", response_model_by_alias=True)
    def list_agents() -> list[AgentRecord]:
        return manager.all()

    @router.post("/agents", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    def create_agent(body: CreateAgent) -> AgentRecord:
        try:
            return manager.create(body)
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e

    @router.patch("/agents/{agent_id}", response_model_by_alias=True)
    async def update_agent(agent_id: str, body: UpdateAgent) -> AgentRecord:
        try:
            manager.require_staff(agent_id)
            if body.harness is not None:
                await manager.change_harness(agent_id, body.harness)
            if body.folder is not None:
                await manager.change_folder(agent_id, body.folder)
            return manager.update(agent_id, body)
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e

    @router.get("/settings/folders", response_model_by_alias=True)
    def folder_settings() -> FolderSettings:
        """Where new agents work (`defaultFolder`, "" for a folder of their own) and the folders
        chosen lately, for quick picks."""
        return manager.folder_settings()

    @router.put("/settings/folders", response_model_by_alias=True)
    def set_default_folder(body: SetDefaultFolder) -> FolderSettings:
        try:
            return manager.set_default_folder(body.default_folder)
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    @router.get("/agents/{agent_id}/options", response_model_by_alias=True)
    async def agent_options(agent_id: str, start: bool = True) -> AgentOptions:
        """The model, reasoning level, mode and other settings the agent's harness offers. Starts
        the agent's session when it is not running, so the first call can take a few seconds;
        `?start=false` answers at once with the last ones seen (or null)."""
        try:
            manager.require_staff(agent_id)
            return await manager.options(agent_id, start)
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    @router.put("/agents/{agent_id}/options/{option_id}", response_model_by_alias=True)
    async def set_agent_option(agent_id: str, option_id: str, body: SetOption) -> AgentOptions:
        try:
            manager.require_staff(agent_id)
            return await manager.set_option(agent_id, option_id, body.value)
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    @router.delete("/agents/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_agent(agent_id: str) -> Response:
        try:
            manager.require_staff(agent_id)
            manager.check_removable(agent_id)
            await manager.remove(agent_id)
        except NotFound as e:
            raise missing(e) from e
        except Conflict as e:
            raise HTTPException(status.HTTP_409_CONFLICT, str(e)) from e
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @router.get("/agents/{agent_id}/transcript", response_model_by_alias=True)
    def transcript(agent_id: str) -> Transcript:
        try:
            manager.require_staff(agent_id)
            return manager.transcript(agent_id)
        except NotFound as e:
            raise missing(e) from e

    @router.get("/agents/{agent_id}/images/{name}")
    def image(agent_id: str, name: str) -> FileResponse:
        """An image the agent showed in its chat (`Message.images`)."""
        if (
            agent_id not in manager.agents
            or manager.agents[agent_id].record.kind != "staff"
            or not _IMAGE_NAME.fullmatch(name)
        ):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such image")
        path = manager.store.images_dir(agent_id) / name
        if not path.is_file():
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such image")
        return FileResponse(path, headers={"Cache-Control": "private, max-age=31536000, immutable"})

    @router.get("/agents/{agent_id}/messages", response_model_by_alias=True)
    def messages(agent_id: str) -> list[Message]:
        """The conversation's messages only (the transcript has the activity and files too)."""
        try:
            manager.require_staff(agent_id)
            return manager.transcript(agent_id).messages
        except NotFound as e:
            raise missing(e) from e

    @router.delete("/agents/{agent_id}/messages")
    async def clear_messages(agent_id: str) -> dict:
        """Clears the conversation: the agent forgets it and starts fresh with the next message."""
        try:
            manager.require_staff(agent_id)
            await manager.clear(agent_id)
        except NotFound as e:
            raise missing(e) from e
        return {"cleared": True}

    @router.post("/agents/{agent_id}/messages", status_code=status.HTTP_202_ACCEPTED)
    async def send_message(agent_id: str, body: SendMessage) -> dict:
        try:
            manager.require_staff(agent_id)
            return {"messageId": manager.send(agent_id, body.text, body.files)}
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    @router.post("/agents/{agent_id}/files", status_code=status.HTTP_201_CREATED)
    async def upload(agent_id: str, request: Request, name: str = "file") -> dict:
        """A file the user attaches in the agent's chat: the request's body is the file, `name`
        its name. A message then names it by the returned id (`SendMessage.files`)."""
        data = await request.body()
        try:
            ref = manager.save_file(agent_id, name, data, request.headers.get("content-type", ""))
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        return ref.model_dump()

    @router.get("/agents/{agent_id}/files/{file_id}")
    def attached(agent_id: str, file_id: str) -> FileResponse:
        """A file the user attached in the agent's chat (`Message.files`)."""
        path = manager.inbox.path(agent_id, file_id) if agent_id in manager.agents else None
        if path is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such file")
        ref = attachments.ref_of(path)
        return FileResponse(path, media_type=ref.mime, filename=ref.name)

    @router.post("/agents/{agent_id}/cancel", status_code=status.HTTP_202_ACCEPTED)
    async def cancel(agent_id: str) -> dict:
        try:
            manager.require_staff(agent_id)
            await manager.cancel(agent_id)
        except NotFound as e:
            raise missing(e) from e
        return {"ok": True}

    @router.get("/approvals")
    def approvals() -> list[dict]:
        return manager.approvals_wire()

    @router.post("/approvals/{approval_id}")
    async def decide(approval_id: str, body: Decide) -> dict:
        try:
            manager.decide(approval_id, body)
        except NotFound as e:
            raise missing(e) from e
        except BadRequest as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e
        return {"ok": True}

    return router
