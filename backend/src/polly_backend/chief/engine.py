"""The agent engine, as the Chief and the voice layer use it (`service.AgentService`)."""

import asyncio
import contextlib
from collections.abc import Callable

from ..agents.events import EventHub
from ..agents.manager import AgentManager, NotFound
from ..agents.models import Activity, AgentRecord, CreateAgent, Decide
from ..agents.models import Desk as EngineDesk
from .contract import Agent, AgentCreate, Approval, ApprovalOption, Message


def _agent(record: AgentRecord) -> Agent:
    return Agent.model_validate(record.wire())


class EngineService:
    def __init__(self, manager: AgentManager, hub: EventHub) -> None:
        self.manager = manager
        self.hub = hub

    def list_agents(self) -> list[Agent]:
        return [_agent(r) for r in self.manager.all()]

    def get_agent(self, agent_id: str) -> Agent | None:
        return next((_agent(r) for r in self.manager.all() if r.id == agent_id), None)

    def create_agent(self, spec: AgentCreate) -> Agent:
        desk = EngineDesk(level=spec.desk.level, index=spec.desk.index) if spec.desk else None
        return _agent(
            self.manager.create(
                CreateAgent(
                    name=spec.name,
                    harness=spec.harness,
                    appearance=spec.appearance,
                    instructions=spec.instructions,
                    role=spec.role,
                    team_id=spec.teamId,
                    desk=desk,
                )
            )
        )

    def remove_agent(self, agent_id: str) -> bool:
        try:
            self.manager.check_removable(agent_id)
        except NotFound:
            return False
        asyncio.get_running_loop().create_task(self.manager.remove(agent_id))
        return True

    def history(self, agent_id: str) -> list[Message]:
        return [
            Message(
                id=m.id,
                agentId=agent_id,
                role=m.role,
                text=m.text,
                done=not m.streaming,
                createdAt=m.ts,
            )
            for m in self.manager.transcript(agent_id).messages
        ]

    def pending_approvals(self) -> list[Approval]:
        return [
            Approval(
                id=a.id,
                agentId=a.agent_id,
                title=a.title,
                detail=a.detail,
                options=[
                    ApprovalOption(
                        id=o.id,
                        label=o.label,
                        kind="allow" if o.kind.startswith("allow") else "deny",
                    )
                    for o in a.options
                ],
                createdAt=a.ts,
            )
            for a in self.manager.pending_approvals()
        ]

    async def send_message(
        self, agent_id: str, text: str, files: list[str] | None = None, via: str = ""
    ) -> Message:
        message_id = self.manager.send(agent_id, text, files, via=via)
        return Message(id=message_id, agentId=agent_id, role="user", text=text)

    async def cancel(self, agent_id: str) -> None:
        await self.manager.cancel(agent_id)

    def resolve_approval(
        self, approval_id: str, decision: str, text: str | None = None, by: str | None = None
    ) -> bool:
        try:
            self.manager.decide(approval_id, Decide(decision=decision, text=text, by=by))
        except NotFound:
            return False
        return True

    # Voice mode (`call/`): reads and records that the plain service has no need of.

    def current_step(self, agent_id: str) -> str:
        try:
            return self.manager.current_step(agent_id)
        except NotFound:
            return ""

    def record_call(self, agent_id: str, entry: dict) -> None:
        """Keeps a voice call's start or end entry in the agent's conversation."""
        with contextlib.suppress(NotFound):
            self.manager.record_call(agent_id, Activity.model_validate(entry))

    def subscribe(self) -> tuple["asyncio.Queue[dict]", Callable[[], None]]:
        queue = self.hub.subscribe()
        return queue, lambda: self.hub.unsubscribe(queue)
