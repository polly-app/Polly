"""The team service's view of the agent engine.

Merge point: Stage 1's engine implements this (or a thin adapter around it does). The team
service never starts a CLI itself."""

from typing import Protocol

from .models import AgentRecord, AgentState


class AgentGateway(Protocol):
    async def create_agent(self, record: AgentRecord) -> AgentRecord:
        """Adds an agent (and announces `agent.created`). The record's id may be empty."""
        ...

    async def remove_agent(self, agent_id: str) -> None:
        """Stops and removes an agent (and announces `agent.removed`)."""
        ...

    async def prompt(self, agent_id: str, text: str) -> None:
        """Gives the agent a message and returns when its turn has ended."""
        ...

    async def cancel(self, agent_id: str) -> None:
        """Stops the agent's turn in progress, if any."""
        ...

    async def set_state(
        self, agent_id: str, state: AgentState, current_task: str | None = None
    ) -> None:
        """Sets what the agent shows (and announces `agent.updated`)."""
        ...

    def get_agent(self, agent_id: str) -> AgentRecord | None: ...

    def list_agents(self) -> list[AgentRecord]: ...
