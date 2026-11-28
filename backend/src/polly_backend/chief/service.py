"""The small part of the agent engine that the Chief and the voice layer need.

`chief.engine.EngineService` satisfies it over the agent engine; tests use a stand-in.
"""

import asyncio
from collections.abc import Callable
from typing import Protocol

from .contract import Agent, AgentCreate, Approval, Message


class AgentService(Protocol):
    def list_agents(self) -> list[Agent]: ...

    def get_agent(self, agent_id: str) -> Agent | None: ...

    def create_agent(self, spec: AgentCreate) -> Agent: ...

    def remove_agent(self, agent_id: str) -> bool: ...

    def history(self, agent_id: str) -> list[Message]: ...

    def pending_approvals(self) -> list[Approval]: ...

    async def send_message(
        self, agent_id: str, text: str, files: list[str] | None = None, via: str = ""
    ) -> Message: ...

    async def cancel(self, agent_id: str) -> None: ...

    def resolve_approval(
        self, approval_id: str, decision: str, text: str | None = None, by: str | None = None
    ) -> bool: ...

    def subscribe(self) -> tuple["asyncio.Queue[dict]", Callable[[], None]]:
        """A queue of `/ws` events (dicts with a `type`) and the function that unsubscribes."""
        ...
