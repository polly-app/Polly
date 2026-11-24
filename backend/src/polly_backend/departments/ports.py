"""What the kit needs from the rest of Polly, as small interfaces. `wiring.py` fills them from
the agent engine, the teams and connected apps; tests fill them with stand-ins."""

from collections.abc import Awaitable
from typing import Protocol


class Residents(Protocol):
    """The agent engine, as the kit uses it."""

    def hire(
        self, name: str, harness: str, instructions: str, department_id: str, title: str = ""
    ) -> str:
        """Adds an agent that works in the department. Returns its id."""
        ...

    async def remove(self, agent_id: str) -> None:
        """Stops and removes an agent. No error when it is already gone."""
        ...

    def prompt(self, agent_id: str, text: str) -> Awaitable[None] | None:
        """Gives the agent a message. The awaitable ends with its turn; None when it is gone."""
        ...

    def available(self, agent_id: str) -> bool:
        """True when the agent exists and its harness can run."""
        ...

    def current_turn(self, agent_id: str) -> Awaitable[None] | None:
        """The agent's turn running now (the one calling a tool), or None when it has none."""
        ...

    def busy(self, agent_id: str) -> bool:
        """True while the agent is in a turn."""
        ...

    def names(self) -> set[str]:
        """Every agent's name in the office, to keep a new hire's name unique."""
        ...

    def name(self, agent_id: str) -> str: ...


class Teams(Protocol):
    def lead_team(self, agent_id: str) -> tuple[str, str] | None:
        """(team id, team name) when the agent leads a team, else None."""
        ...

    def lead_of(self, team_id: str) -> str | None:
        """The team's Lead's agent id, or None when the team is gone."""
        ...

    def team_of(self, agent_id: str) -> tuple[str, str] | None:
        """(team id, team name) of the team the agent is on, or None."""
        ...


class AppGrants(Protocol):
    """Connected apps, through its "Interfaces for other stages"."""

    async def add_defaults(self, department_id: str, apps: list[tuple[str, str]]) -> list[str]:
        """Adds a team grant per (app, level) for the apps the user linked. Returns grant ids."""
        ...

    def remove(self, grant_ids: list[str]) -> None: ...
