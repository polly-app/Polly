"""Follows the work during a call and makes news (voice-mode design, "Watcher and news").

It follows the agent on the call and, when that agent is the Chief, every agent the Chief hands
work to during the call: an agent that gets a message while the Chief is working on something is a
hand-off. Its events make news:

- **finished**: a followed agent's turn ends with a reply (cut down; the full text is in the chat).
  There is no time limit: a reply is told however late it comes.
- **needs you**: a followed agent asks for an approval or an answer; the options are numbered and
  carry their ids, so the voice can answer the one the boss chose.
- **stuck**: a followed agent got stuck.
- **handed off**: the Chief gave work to someone.

It also keeps what the page's work line and compact ask card show (`work()`, `ask()`).
"""

import time
from collections.abc import Callable
from typing import Any

from ..contract import Agent
from .memory import CallMemory
from .news import FINISHED, HANDED_OFF, NEEDS_YOU, STUCK, News
from .tools import shorten

BUSY = ("working", "needs_you")
DETAIL_LIMIT = 300


class Watcher:
    def __init__(
        self,
        service: Any,
        agent: Agent,
        memory: CallMemory,
        on_news: Callable[[News], None],
        on_change: Callable[[], None] = lambda: None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.service = service
        self.agent = agent
        self.memory = memory
        self.on_news = on_news
        self.on_change = on_change
        self.clock = clock
        self.is_chief = agent.role == "chief"
        self.followed: set[str] = {agent.id}
        self.names: dict[str, str] = {agent.id: agent.name}
        self.states: dict[str, str] = {}
        self.since: dict[str, float] = {}
        self.details: dict[str, str] = {}
        # Reply text per agent, gathered from the start of its turn (when that start was seen).
        self.parts: dict[str, list[str]] = {}
        # Open asks of followed agents, by id: what the page's compact card shows.
        self.asks: dict[str, dict] = {}

    def start(self) -> None:
        """Takes the agent's state as the call starts, and its asks already open."""
        current = self.service.get_agent(self.agent.id) or self.agent
        self.states[self.agent.id] = current.state
        if current.state in BUSY:
            self.since[self.agent.id] = self.clock()
            self.memory.working(self.agent.name, self.since[self.agent.id])
        for approval in self.service.pending_approvals():
            if approval.agentId == self.agent.id:
                self._ask(
                    approval.model_dump() if hasattr(approval, "model_dump") else dict(approval)
                )

    async def run(self) -> None:
        queue, unsubscribe = self.service.subscribe()
        try:
            while True:
                self.handle(await queue.get())
        finally:
            unsubscribe()

    # --- events --------------------------------------------------------------------------------

    def handle(self, event: dict) -> None:
        kind = event.get("type")
        if kind == "agent.message":
            self._message(event)
        elif kind == "agent.updated":
            self._updated(event.get("agent") or {})
        elif kind == "approval.requested":
            self._ask(event.get("approval") or {})
        elif kind == "approval.resolved":
            ask_id = event.get("approvalId") or event.get("id")
            if ask_id in self.asks:
                self.asks.pop(ask_id)
                self.memory.ask_closed(ask_id)
                self.on_change()
        elif kind == "agent.removed":
            agent_id = event.get("agentId") or event.get("id")
            if agent_id != self.agent.id and agent_id in self.followed:
                self.followed.discard(agent_id)
                self.on_change()

    def _message(self, event: dict) -> None:
        agent_id = event.get("agentId", "")
        role = event.get("role") or (event.get("message") or {}).get("role")
        if agent_id in self.followed:
            if role == "agent" and agent_id in self.parts:
                self.parts[agent_id].append(event.get("delta") or "")
                if event.get("done"):
                    self.parts[agent_id].append("\n")
            return
        if role == "user" and self.is_chief and self.states.get(self.agent.id) in BUSY:
            # Someone got a message while the Chief was at work: the Chief handed it out.
            name = self._name(agent_id)
            self.followed.add(agent_id)
            self.memory.handed_to(agent_id, name)
            self.on_news(News(HANDED_OFF, agent_id, f"{self.agent.name} handed work to {name}."))
            self.on_change()

    def _updated(self, wire: dict) -> None:
        agent_id = wire.get("id", "")
        if agent_id not in self.followed:
            return
        if wire.get("name"):
            self.names[agent_id] = wire["name"]
        state = wire.get("state", "")
        before = self.states.get(agent_id, "idle")
        self.states[agent_id] = state
        name = self._name(agent_id)
        if state in BUSY and before not in BUSY:
            self.parts[agent_id] = []
            self.since[agent_id] = self.clock()
            self.memory.working(name, self.since[agent_id])
        elif state not in BUSY and before in BUSY:
            self.since.pop(agent_id, None)
            self.memory.working(name, None)
            if state == "idle":
                reply = self._reply(agent_id)
                if reply:
                    text, _cut = shorten(reply)
                    self.on_news(
                        News(
                            FINISHED,
                            agent_id,
                            f"{name} finished. What {name} said: {text} The full text is in the chat.",
                        )
                    )
        if state == "stuck" and before != "stuck":
            detail = " ".join(str(wire.get("stateDetail") or wire.get("currentTask") or "").split())
            self.details[agent_id] = detail[:DETAIL_LIMIT]
            why = f": {detail[:DETAIL_LIMIT]}" if detail else "."
            self.on_news(
                News(STUCK, agent_id, f"{name} is stuck{why} The details are in the chat.")
            )
        self.on_change()

    def _reply(self, agent_id: str) -> str:
        parts = self.parts.pop(agent_id, None)
        if parts is not None:
            return "".join(parts).strip()
        # The turn began before the call: its whole reply is in the chat's last answer.
        answers = [
            m for m in self.service.history(agent_id) if m.role == "agent" and m.text.strip()
        ]
        return answers[-1].text.strip() if answers else ""

    def _ask(self, approval: dict) -> None:
        agent_id = approval.get("agentId") or approval.get("agent_id") or ""
        ask_id = approval.get("id", "")
        if agent_id not in self.followed or not ask_id or ask_id in self.asks:
            return
        name = self._name(agent_id)
        options = [
            {"id": str(o.get("id")), "label": str(o.get("label") or ""), "n": n}
            for n, o in enumerate(approval.get("options") or [], start=1)
        ]
        title = " ".join(str(approval.get("title") or "").split())
        detail, _ = shorten(str(approval.get("detail") or ""), DETAIL_LIMIT)
        self.asks[ask_id] = {
            "approvalId": ask_id,
            "agentId": agent_id,
            "who": name,
            "question": title,
            "detail": detail,
            "options": options,
        }
        self.memory.ask_opened(ask_id, f"{name}: {title}")
        listed = "; ".join(f'{o["n"]}. "{o["label"]}" (option_id {o["id"]})' for o in options)
        text = f"{name} is waiting for the boss. Ask (ask_id {ask_id}): {title}."
        if detail:
            text += f" Detail: {detail}"
        text += (
            f" Options: {listed}." if options else " It is a question: the boss answers in words."
        )
        self.on_news(News(NEEDS_YOU, agent_id, text, valid=lambda: ask_id in self.asks))
        self.on_change()

    # --- what the page shows -------------------------------------------------------------------

    def work(self) -> dict | None:
        """The card's work line: waiting for an answer, someone working (the agent on the call
        first), the agent on the call stuck, or nothing."""
        if self.asks:
            last = list(self.asks.values())[-1]
            return {"line": "waiting", "who": last["who"]}
        order = [self.agent.id, *[a for a in self.followed if a != self.agent.id]]
        for agent_id in order:
            if self.states.get(agent_id) in BUSY:
                return {
                    "line": "working",
                    "who": self._name(agent_id),
                    "since": self.since.get(agent_id),
                }
        if self.states.get(self.agent.id) == "stuck":
            return {
                "line": "stuck",
                "who": self.agent.name,
                "detail": self.details.get(self.agent.id, ""),
            }
        return None

    def ask(self) -> dict | None:
        return list(self.asks.values())[-1] if self.asks else None

    def _name(self, agent_id: str) -> str:
        if agent_id not in self.names:
            found = self.service.get_agent(agent_id)
            self.names[agent_id] = found.name if found else "someone"
        return self.names[agent_id]
