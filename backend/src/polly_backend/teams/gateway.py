"""The team service's view of the agent engine (`engine.EngineGateway` is the real one; tests
pass a fake). The team service never starts a CLI itself."""

from pathlib import Path
from typing import Protocol

from .models import AgentRecord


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

    async def prompt(
        self, agent_id: str, text: str, saved: str | None = None, files: list[Path] | None = None
    ) -> str:
        """Gives the agent a message and returns, when its turn has ended, the last thing it
        said in that turn ("" for nothing). `saved` is what its own chat keeps instead of the
        text. `files` are files the user attached in the team chat, for the agent's folder."""
        ...

    async def cancel(self, agent_id: str) -> None:
        """Stops the agent's turn in progress, if any."""
        ...

    def busy(self, agent_id: str) -> bool:
        """A turn is running or waiting to run."""
        ...

    def get_agent(self, agent_id: str) -> AgentRecord | None: ...

    def list_agents(self) -> list[AgentRecord]: ...

    def show_card(self, agent_id: str, card: dict) -> str | None:
        """Puts a card in the agent's chat (a team proposal in the Chief's). Returns its id."""
        ...

    def update_card(self, agent_id: str, card_id: str, card: dict) -> None:
        """Redraws a card shown before (the proposal was approved)."""
        ...

    def grant_apps(self, agent_id: str, apps: list[str]) -> list[str]:
        """Lets the agent use these connected apps. Returns the ones granted."""
        ...

    def make_space(self, owner_id: str, html: str, title: str, by: str) -> str | None:
        """Makes a shared space for the team `owner_id`. Returns its id, or None without spaces."""
        ...
