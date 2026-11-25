"""A stand-in for the agent engine, for the team tests. It holds agents in memory and "runs" a
team agent with a script: a function of the agent and the prompt it got that returns what the
agent says (and may call the real team tools on the way, as a real agent would). No model is
involved."""

import asyncio
from collections.abc import Callable
from typing import Any

from polly_backend.teams.hub import EventHub
from polly_backend.teams.models import AgentRecord, new_id

ToolCaller = Callable[[str, str, dict[str, Any]], Any]
# (agent, prompt) -> reply. "NO_REPLY" (the default) says nothing.
Script = Callable[[AgentRecord, str], str]


def silent(_agent: AgentRecord, _text: str) -> str:
    return "NO_REPLY"


class FakeAgentGateway:
    """Implements `AgentGateway` with scripted agents."""

    def __init__(self, hub: EventHub, script: Script = silent) -> None:
        self.hub = hub
        self.agents: dict[str, AgentRecord] = {}
        self.script = script
        self.tools: ToolCaller | None = None  # set once the team service exists
        # Every prompt: (agent id, text, what its own chat keeps).
        self.prompts: list[tuple[str, str, str | None]] = []
        self.files: list[tuple[str, list]] = []
        self.spaces: list[dict] = []
        self.cards: dict[str, dict] = {}
        self.grants: dict[str, list[str]] = {}
        self.busy_ids: set[str] = set()
        self.fail: set[str] = set()

    # --- AgentGateway ------------------------------------------------------------------------

    async def create_agent(self, record: AgentRecord) -> AgentRecord:
        agent = record.model_copy(update={"id": record.id or new_id("agent")})
        self.agents[agent.id] = agent
        self.hub.publish({"type": "agent.created", "agent": agent.model_dump()})
        return agent

    async def remove_agent(self, agent_id: str) -> None:
        if self.agents.pop(agent_id, None) is not None:
            self.hub.publish({"type": "agent.removed", "id": agent_id})

    def get_agent(self, agent_id: str) -> AgentRecord | None:
        return self.agents.get(agent_id)

    def list_agents(self) -> list[AgentRecord]:
        return list(self.agents.values())

    async def cancel(self, agent_id: str) -> None:
        pass

    def busy(self, agent_id: str) -> bool:
        return agent_id in self.busy_ids

    async def prompt(self, agent_id: str, text: str, saved: str | None = None, files=None) -> str:
        agent = self.agents.get(agent_id)
        if agent is None:
            raise RuntimeError(f"no agent {agent_id}")
        self.prompts.append((agent_id, text, saved))
        self.files.append((agent_id, list(files or [])))
        if agent_id in self.fail:
            raise RuntimeError("the harness is not signed in")
        await asyncio.sleep(0)
        return self.script(agent, text)

    def show_card(self, agent_id: str, card: dict) -> str | None:
        if agent_id not in self.agents:
            return None
        card_id = new_id("card")
        self.cards[card_id] = {**card, "agentId": agent_id}
        return card_id

    def update_card(self, agent_id: str, card_id: str, card: dict) -> None:
        self.cards[card_id] = {**card, "agentId": agent_id}

    def grant_apps(self, agent_id: str, apps: list[str]) -> list[str]:
        self.grants[agent_id] = list(apps)
        return list(apps)

    def make_space(self, owner_id: str, html: str, title: str, by: str) -> str | None:
        self.spaces.append({"owner": owner_id, "html": html, "title": title, "by": by})
        return f"{owner_id}-board"

    # --- for scripts ---------------------------------------------------------------------------

    def call(self, agent_id: str, tool: str, **args: Any) -> Any:
        assert self.tools is not None
        return self.tools(agent_id, tool, args)
