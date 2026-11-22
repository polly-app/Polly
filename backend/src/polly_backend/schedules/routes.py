"""HTTP routes of schedules. Every route needs the token.

GET    /schedules?agentId=            every schedule, or one agent's
POST   /schedules                     a new schedule (`CreateSchedule`)
PATCH  /schedules/{id}                change name, message, timing, enabled
DELETE /schedules/{id}
POST   /schedules/{id}/run            send it now (waits for a busy agent like a timed run)
GET    /schedule-tools?agentId=       the agent tools (for the stdio tool server)
POST   /schedule-tools/{name}         one tool call by one agent

Changes go out over `/ws` as `schedule.updated { schedule }` and `schedule.removed { id, agentId }`.
"""

from collections.abc import Callable

from fastapi import APIRouter, Depends, HTTPException, status

from ..agents.manager import BadRequest, Conflict, NotFound
from . import tools
from .models import CreateSchedule, NewSchedule, Schedule, ToolCall, UpdateSchedule
from .service import ScheduleService


def _refuse(e: Exception) -> HTTPException:
    code = {
        NotFound: status.HTTP_404_NOT_FOUND,
        Conflict: status.HTTP_409_CONFLICT,
    }.get(type(e), status.HTTP_400_BAD_REQUEST)
    return HTTPException(code, str(e))


def make_router(svc: ScheduleService, require_token: Callable[..., None]) -> APIRouter:
    router = APIRouter(dependencies=[Depends(require_token)])

    @router.get("/schedules", response_model_by_alias=True)
    async def list_schedules(agentId: str | None = None) -> list[Schedule]:
        return svc.list(agentId)

    @router.post("/schedules", status_code=status.HTTP_201_CREATED, response_model_by_alias=True)
    async def create_schedule(body: CreateSchedule) -> Schedule:
        try:
            fields = body.model_dump(exclude={"agent_id"})
            return svc.add(body.agent_id, NewSchedule.model_validate(fields))
        except (NotFound, BadRequest) as e:
            raise _refuse(e) from e

    @router.patch("/schedules/{schedule_id}", response_model_by_alias=True)
    async def update_schedule(schedule_id: str, body: UpdateSchedule) -> Schedule:
        try:
            return svc.update(schedule_id, body)
        except (NotFound, BadRequest) as e:
            raise _refuse(e) from e

    @router.delete("/schedules/{schedule_id}")
    async def delete_schedule(schedule_id: str) -> dict:
        try:
            svc.remove(schedule_id)
        except NotFound as e:
            raise _refuse(e) from e
        return {"removed": schedule_id}

    @router.post("/schedules/{schedule_id}/run", response_model_by_alias=True)
    async def run_schedule(schedule_id: str) -> Schedule:
        try:
            return svc.run_now(schedule_id)
        except (NotFound, Conflict) as e:
            raise _refuse(e) from e

    @router.get("/schedule-tools")
    async def list_tools(agentId: str) -> list[dict]:
        return tools.tools_for(agentId)

    @router.post("/schedule-tools/{name}")
    async def call_tool(name: str, body: ToolCall) -> dict:
        """One tool call by one agent. The stdio tool server forwards calls here."""
        try:
            return {"ok": True, "result": tools.call_tool(svc, body.agent_id, name, body.args)}
        except tools.ToolError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e)) from e

    return router
