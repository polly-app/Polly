"""The team service's view of the agent engine.

Merge point: Stage 1's engine implements this (or a thin adapter around it does). The team
service never starts a CLI itself."""

from typing import Protocol

from .models import AgentRecord, AgentState


class StudioSeats(Protocol):
    """The office's studios, as a team uses them: a member whose work needs a studio's tools
    sits on the team's floor in that studio's tower and works with its tools there."""

    def studio_name(self, kind_id: str) -> str | None:
        """The studio's name ("Media Studio") when one of this kind is in the office, else None."""
        ...

    def know_how(self, kind_id: str) -> str:
        """How the studio works, for the instructions of the member who joins it."""
        ...

    def seat(self, kind_id: str, agent_id: str, name: str, title: str, team_id: str) -> None:
        """Gives the agent the studio's tools and a place on the team's floor in its tower."""
        ...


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
