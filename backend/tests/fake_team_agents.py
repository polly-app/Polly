"""A stand-in for the agent engine, so teams can be built and shown before Stage 1 merges.

DELETE AT MERGE. It holds agents in memory, serves the contract's `/agents` and `/approvals`
routes, and "runs" a team agent with a short script that calls the real team tools: the fake
Lead splits the goal and delivers, fake members do their tasks. No model is involved."""

import asyncio
import os
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from polly_backend.teams.hub import EventHub
from polly_backend.teams.models import (
    AgentRecord,
    AgentState,
    DecisionBody,
    MessageBody,
    new_id,
    now,
)
from polly_backend.teams.service import NotFound, TeamError, TeamService

ToolCaller = Callable[[str, str, dict[str, Any]], Any]


class FakeAgentGateway:
    """Implements `AgentGateway` with scripted agents."""

    def __init__(self, hub: EventHub, delay: float | None = None) -> None:
        self.hub = hub
        self.agents: dict[str, AgentRecord] = {}
        # Seconds a fake agent "works" on a step, so the page has something to show.
        self.delay = float(os.environ.get("POLLY_FAKE_DELAY", "1.5")) if delay is None else delay
        self.tools: ToolCaller | None = None  # set once the team service exists
        self._turns: dict[str, asyncio.Task] = {}
        # Goals a fake Lead has already asked a sign-off for (a real agent remembers by itself).
        self._asked: set[tuple[str, str]] = set()

    # --- AgentGateway ------------------------------------------------------------------------

    async def create_agent(self, record: AgentRecord) -> AgentRecord:
        agent = record.model_copy(update={"id": record.id or new_id("agent")})
        self.agents[agent.id] = agent
        self.hub.publish({"type": "agent.created", "agent": agent.model_dump()})
        return agent

    async def remove_agent(self, agent_id: str) -> None:
        if self.agents.pop(agent_id, None) is not None:
            self.hub.publish({"type": "agent.removed", "id": agent_id})

    async def set_state(
        self, agent_id: str, state: AgentState, current_task: str | None = None
    ) -> None:
        agent = self.agents.get(agent_id)
        if agent is None:
            return
        agent.state = state
        if current_task is not None:
            agent.currentTask = current_task
        self.hub.publish({"type": "agent.updated", "agent": agent.model_dump()})

    def get_agent(self, agent_id: str) -> AgentRecord | None:
        return self.agents.get(agent_id)

    def list_agents(self) -> list[AgentRecord]:
        return list(self.agents.values())

    async def cancel(self, agent_id: str) -> None:
        turn = self._turns.pop(agent_id, None)
        if turn is not None:
            turn.cancel()

    async def prompt(self, agent_id: str, text: str) -> None:
        agent = self.agents.get(agent_id)
        if agent is None:
            raise RuntimeError(f"no agent {agent_id}")
        self._say(agent_id, "user", text)
        turn = asyncio.get_running_loop().create_task(self._turn(agent, text))
        self._turns[agent_id] = turn
        try:
            await turn
        except asyncio.CancelledError:
            turn.cancel()
            raise
        finally:
            if self._turns.get(agent_id) is turn:
                del self._turns[agent_id]
            if agent_id in self.agents and self.agents[agent_id].state == "working":
                await self.set_state(agent_id, "idle", "")

    # --- the scripts -------------------------------------------------------------------------

    def _say(self, agent_id: str, role: str, text: str) -> None:
        message = {"id": new_id("m"), "role": role, "text": text, "streaming": False, "ts": now()}
        self.hub.publish({"type": "agent.message", "agentId": agent_id, "message": message})

    def _call(self, agent_id: str, name: str, **args: Any) -> Any:
        assert self.tools is not None
        activity = {
            "id": new_id("act"),
            "kind": "tool",
            "title": name,
            "status": "done",
            "detail": "",
            "files": [],
            "ts": now(),
        }
        self.hub.publish({"type": "agent.activity", "agentId": agent_id, "activity": activity})
        return self.tools(agent_id, name, args)

    async def _turn(self, agent: AgentRecord, text: str) -> None:
        if self.tools is None or agent.teamId is None:
            await asyncio.sleep(self.delay)
            self._say(agent.id, "agent", "Noted.")
            return
        try:
            if agent.role == "lead":
                await self._lead_turn(agent, text)
            else:
                await self._member_turn(agent, text)
        except TeamError as e:
            self._say(agent.id, "agent", f"I could not do that: {e}")

    async def _lead_turn(self, agent: AgentRecord, text: str) -> None:
        await self.set_state(agent.id, "working", "Planning the work")
        await asyncio.sleep(self.delay)
        board = self._call(agent.id, "list_team")
        team, tasks = board["team"], board["tasks"]
        members = [p for p in board["people"] if p["role"] == "member"]
        if team["status"] in ("delivered", "kept"):
            return
        if not tasks:
            # Split the goal: one piece per member, taken from what the team delivers.
            pieces = [d for d in team["deliverables"] if "summary of what was done" not in d] or [
                team["goal"]
            ]
            for i, member in enumerate(members):
                piece = pieces[i % len(pieces)]
                title = (
                    f"{member['title'] or 'Work'}: {piece}" if len(pieces) < len(members) else piece
                )
                self._call(
                    agent.id,
                    "assign_task",
                    member=member["name"],
                    title=title[:90],
                    detail=f"Part of: {team['goal']}",
                )
                await asyncio.sleep(self.delay / 3)
            self._say(agent.id, "agent", f"I split the goal into {len(members)} tasks.")
            return
        if any(t["status"] != "done" for t in tasks):
            self._say(agent.id, "agent", "Noted. Waiting for the open tasks.")
            return
        if team["status"] == "needs_you":
            return  # still waiting for the user's answer
        if team["signoffs"] and (agent.id, team["goal"]) not in self._asked:
            self._asked.add((agent.id, team["goal"]))
            await self.set_state(agent.id, "needs_you", "Waiting for your sign-off")
            self._call(
                agent.id,
                "request_signoff",
                question=team["signoffs"][0],
                detail="All tasks are done and checked.",
            )
            return
        await self.set_state(agent.id, "working", "Putting the hand-over together")
        await asyncio.sleep(self.delay)
        lines = "\n".join(f"- {t['title']} ({t['owner']}): {t['result']}" for t in tasks)
        self._call(
            agent.id,
            "deliver",
            summary=f"{len(tasks)} tasks done by {len(members)} people for: {team['goal']}",
            result=f"What the team produced:\n{lines}",
        )
        self._say(agent.id, "agent", "Delivered.")

    async def _member_turn(self, agent: AgentRecord, text: str) -> None:
        board = self._call(agent.id, "list_team")
        mine = [
            t
            for t in board["tasks"]
            if t["ownerId"] == agent.id and t["status"] in ("todo", "doing")
        ]
        if not mine:
            await asyncio.sleep(self.delay / 3)
            self._say(agent.id, "agent", "Got it.")
            return
        for i, task in enumerate(mine):
            await self.set_state(agent.id, "working", task["title"])
            self._call(agent.id, "update_task", task_id=task["id"], status="doing")
            await asyncio.sleep(self.delay * (1.5 + (sum(map(ord, agent.id)) % 3)))
            if i == 0:
                others = [
                    p for p in board["people"] if p["role"] == "member" and p["id"] != agent.id
                ]
                if others and sum(map(ord, agent.id)) % 2 == 0:
                    self._call(
                        agent.id,
                        "message_teammate",
                        to=others[0]["name"],
                        text=f'Heads up: I am covering "{task["title"]}".',
                    )
            self._call(
                agent.id,
                "report_result",
                task_id=task["id"],
                result=f'(Fake agent) Finished "{task["title"]}".',
            )
        self._say(agent.id, "agent", "Done with my tasks.")


def make_router(
    gateway: FakeAgentGateway, service: TeamService, require_token: Callable
) -> APIRouter:
    """The contract's agent routes, served by the fake."""
    router = APIRouter(dependencies=[Depends(require_token)], tags=["fake agents"])

    @router.get("/agents")
    async def list_agents() -> list[AgentRecord]:
        return gateway.list_agents()

    @router.post("/agents")
    async def create_agent(record: AgentRecord) -> AgentRecord:
        return await gateway.create_agent(record.model_copy(update={"id": ""}))

    @router.delete("/agents/{agent_id}")
    async def delete_agent(agent_id: str) -> dict:
        if service.team_of(agent_id) is not None:
            raise HTTPException(409, "This agent is on a team. Dismiss the team instead.")
        await gateway.remove_agent(agent_id)
        return {"ok": True}

    @router.post("/agents/{agent_id}/messages")
    async def message_agent(agent_id: str, body: MessageBody) -> dict:
        if gateway.get_agent(agent_id) is None:
            raise HTTPException(404, "There is no such agent.")
        service.notify_direct_message(agent_id, body.text)
        asyncio.get_running_loop().create_task(gateway.prompt(agent_id, body.text))
        return {"ok": True}

    @router.post("/agents/{agent_id}/cancel")
    async def cancel_agent(agent_id: str) -> dict:
        await gateway.cancel(agent_id)
        return {"ok": True}

    @router.post("/approvals/{approval_id}")
    async def decide(approval_id: str, body: DecisionBody) -> dict:
        try:
            return service.resolve_signoff(approval_id, body.decision, body.note).model_dump()
        except NotFound as e:
            raise HTTPException(404, str(e)) from e

    return router
