"""The agent engine, as the team service uses it (`gateway.AgentGateway`)."""

from ..agents.manager import AgentManager, NotFound
from ..agents.models import AgentRecord as EngineRecord
from ..agents.models import CreateAgent
from ..agents.models import Desk as EngineDesk
from .models import AgentRecord, AgentState


def _record(record: EngineRecord) -> AgentRecord:
    return AgentRecord.model_validate(record.wire())


class EngineGateway:
    def __init__(self, manager: AgentManager) -> None:
        self.manager = manager

    async def create_agent(self, record: AgentRecord) -> AgentRecord:
        desk = EngineDesk(level=record.desk.level, index=record.desk.index) if record.desk else None
        return _record(
            self.manager.create(
                CreateAgent(
                    name=record.name,
                    harness=record.harness,
                    appearance=record.appearance,
                    instructions=record.instructions,
                    role=record.role,
                    team_id=record.teamId,
                    desk=desk,
                )
            )
        )

    async def remove_agent(self, agent_id: str) -> None:
        try:
            await self.manager.remove(agent_id)
        except NotFound:
            pass

    async def prompt(self, agent_id: str, text: str) -> None:
        await self.manager.prompt(agent_id, text)

    async def cancel(self, agent_id: str) -> None:
        try:
            await self.manager.cancel(agent_id)
        except NotFound:
            pass

    async def set_state(
        self, agent_id: str, state: AgentState, current_task: str | None = None
    ) -> None:
        rt = self.manager.agents.get(agent_id)
        if rt is not None:
            self.manager.set_state(rt, state, task=current_task)

    def get_agent(self, agent_id: str) -> AgentRecord | None:
        rt = self.manager.agents.get(agent_id)
        return _record(rt.record) if rt else None

    def list_agents(self) -> list[AgentRecord]:
        return [_record(r) for r in self.manager.all()]
