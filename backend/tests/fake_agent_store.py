"""In-memory stand-in for Stage 1's agent engine: agents, chat history, approvals and the
`/ws` event stream. The voice tests use it as their `AgentService`.

Each agent has a responder: a coroutine that runs one turn (reads the user's text, streams a
reply, may ask for approval). The Chief's responder drives a real ACP harness when one is
installed (see `acp_session.py`); everyone else gets the scripted one in `scripted.py`.
"""

import asyncio
import contextlib
import logging
import re
import time
import uuid
from collections.abc import Awaitable, Callable

from fastapi import APIRouter, Depends, HTTPException, WebSocket, status

from polly_backend.chief.contract import (
    Agent,
    AgentCreate,
    Approval,
    ApprovalOption,
    Decision,
    Desk,
    Message,
    MessageIn,
)

log = logging.getLogger("polly.chief.fake")

CHIEF_LEVEL = 27
DESKS_PER_FLOOR = 8


class Turn:
    """What a responder may do while it answers one message."""

    def __init__(self, store: "FakeAgentStore", agent_id: str, text: str) -> None:
        self.store = store
        self.agent_id = agent_id
        self.text = text
        self._message_id: str | None = None

    def activity(self, text: str) -> None:
        self.store.emit({"type": "agent.activity", "agentId": self.agent_id, "text": text})
        self.store.patch(self.agent_id, currentTask=text[:120])

    def chunk(self, text: str) -> None:
        """Appends to the reply being streamed (starting one if needed)."""
        if not text:
            return
        if self._message_id is None:
            self._message_id = self.store.begin_reply(self.agent_id)
        self.store.append_reply(self.agent_id, self._message_id, text)

    def end_message(self) -> None:
        if self._message_id is not None:
            self.store.end_reply(self.agent_id, self._message_id)
            self._message_id = None

    async def say(self, text: str, delay: float = 0.03) -> None:
        """Streams `text` a few words at a time, as one finished message."""
        words = re.findall(r"\S+\s*", text)
        for i in range(0, len(words), 3):
            self.chunk("".join(words[i : i + 3]))
            if delay:
                await asyncio.sleep(delay)
        self.end_message()

    async def ask(
        self,
        title: str,
        detail: str = "",
        options: list[ApprovalOption] | None = None,
        kind: str = "approval",
    ) -> Decision:
        """Raises an approval or a question and waits for the user's answer."""
        return await self.store.request_approval(self.agent_id, title, detail, options, kind)


Responder = Callable[[Turn], Awaitable[None]]


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "agent"


class FakeAgentStore:
    def __init__(self) -> None:
        self._agents: dict[str, Agent] = {}
        self._messages: dict[str, list[Message]] = {}
        self._approvals: dict[str, Approval] = {}
        self._waiting: dict[str, asyncio.Future[Decision]] = {}
        self._subscribers: set[asyncio.Queue[dict]] = set()
        self._turns: dict[str, asyncio.Task[None]] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._responders: dict[str, Responder] = {}
        self.default_responder: Responder | None = None
        self.sent: list[dict] = []

    # --- events -------------------------------------------------------------------------------

    def subscribe(self) -> tuple[asyncio.Queue[dict], Callable[[], None]]:
        queue: asyncio.Queue[dict] = asyncio.Queue()
        self._subscribers.add(queue)
        return queue, lambda: self._subscribers.discard(queue)

    def emit(self, event: dict) -> None:
        for queue in list(self._subscribers):
            queue.put_nowait(event)

    # --- agents -------------------------------------------------------------------------------

    def list_agents(self) -> list[Agent]:
        return list(self._agents.values())

    def get_agent(self, agent_id: str) -> Agent | None:
        return self._agents.get(agent_id)

    def _free_desk(self, role: str) -> Desk:
        if role == "chief":
            return Desk(level=CHIEF_LEVEL, index=0)
        taken = {(a.desk.level, a.desk.index) for a in self._agents.values()}
        n = 0
        while (1 + n // DESKS_PER_FLOOR, n % DESKS_PER_FLOOR) in taken:
            n += 1
        return Desk(level=1 + n // DESKS_PER_FLOOR, index=n % DESKS_PER_FLOOR)

    def create_agent(self, spec: AgentCreate, agent_id: str | None = None) -> Agent:
        if spec.role == "chief" and any(a.role == "chief" for a in self._agents.values()):
            raise ValueError("there is already a Chief of Staff")
        base = agent_id or f"agent-{_slug(spec.name)}"
        new_id, n = base, 2
        while new_id in self._agents:
            new_id, n = f"{base}-{n}", n + 1
        agent = Agent(
            id=new_id,
            name=spec.name,
            appearance=spec.appearance,
            harness=spec.harness,
            instructions=spec.instructions,
            role=spec.role,
            teamId=spec.teamId,
            desk=spec.desk or self._free_desk(spec.role),
        )
        self._agents[new_id] = agent
        self._messages[new_id] = []
        self.emit({"type": "agent.created", "agent": agent.model_dump()})
        return agent

    def remove_agent(self, agent_id: str) -> bool:
        agent = self._agents.get(agent_id)
        if agent is None:
            return False
        if agent.role == "chief":
            raise ValueError("the Chief of Staff cannot be removed")
        task = self._turns.pop(agent_id, None)
        if task:
            task.cancel()
        for approval in [a for a in self._approvals.values() if a.agentId == agent_id]:
            self._drop_approval(approval.id, "cancelled")
        del self._agents[agent_id]
        self._messages.pop(agent_id, None)
        self.emit({"type": "agent.removed", "agentId": agent_id})
        return True

    def patch(self, agent_id: str, **changes: object) -> None:
        agent = self._agents.get(agent_id)
        if agent is None:
            return
        updated = agent.model_copy(update=changes)
        if updated == agent:
            return
        self._agents[agent_id] = updated
        self.emit({"type": "agent.updated", "agent": updated.model_dump()})

    def set_responder(self, agent_id: str, responder: Responder) -> None:
        self._responders[agent_id] = responder

    # --- messages -----------------------------------------------------------------------------

    def history(self, agent_id: str) -> list[Message]:
        return list(self._messages.get(agent_id, []))

    def _message_event(self, m: Message, text: str | None = None) -> dict:
        return {
            "type": "agent.message",
            "agentId": m.agentId,
            "messageId": m.id,
            "role": m.role,
            "text": m.text if text is None else text,
            # The engine's name for the new text.
            "delta": m.text if text is None else text,
            "done": m.done,
        }

    def begin_reply(self, agent_id: str) -> str:
        m = Message(id=uuid.uuid4().hex, agentId=agent_id, role="agent", text="", done=False)
        self._messages.setdefault(agent_id, []).append(m)
        return m.id

    def _find(self, agent_id: str, message_id: str) -> Message | None:
        for m in reversed(self._messages.get(agent_id, [])):
            if m.id == message_id:
                return m
        return None

    def append_reply(self, agent_id: str, message_id: str, chunk: str) -> None:
        m = self._find(agent_id, message_id)
        if m is None:
            return
        m.text += chunk
        # Chunks carry only the new text; `done` closes the message.
        self.emit(self._message_event(m, chunk))

    def end_reply(self, agent_id: str, message_id: str) -> None:
        m = self._find(agent_id, message_id)
        if m is None or m.done:
            return
        m.done = True
        self.emit(self._message_event(m, ""))

    async def send_message(
        self, agent_id: str, text: str, files: list[str] | None = None, via: str = ""
    ) -> Message:
        agent = self._agents.get(agent_id)
        if agent is None:
            raise KeyError(agent_id)
        # What came in and how (voice mode passes `via="voice"` and the call's files).
        self.sent.append({"agentId": agent_id, "text": text, "files": list(files or []), "via": via})
        m = Message(id=uuid.uuid4().hex, agentId=agent_id, role="user", text=text)
        self._messages[agent_id].append(m)
        self.emit(self._message_event(m))
        previous = self._turns.get(agent_id)
        self._turns[agent_id] = asyncio.create_task(self._run_turn(agent_id, text, previous))
        return m

    async def _run_turn(
        self, agent_id: str, text: str, previous: asyncio.Task[None] | None
    ) -> None:
        if previous is not None:
            with contextlib.suppress(BaseException):
                await asyncio.shield(previous)
        lock = self._locks.setdefault(agent_id, asyncio.Lock())
        async with lock:
            if agent_id not in self._agents:
                return
            turn = Turn(self, agent_id, text)
            self.patch(agent_id, state="working", currentTask=text.strip().splitlines()[0][:120])
            responder = self._responders.get(agent_id) or self.default_responder
            try:
                if responder is None:
                    await turn.say("(No responder is attached to this agent.)", delay=0)
                else:
                    await responder(turn)
                turn.end_message()
                self.patch(agent_id, state="idle", currentTask="")
            except asyncio.CancelledError:
                turn.end_message()
                self.patch(agent_id, state="idle", currentTask="")
                raise
            except Exception as error:
                log.exception("turn failed for %s", agent_id)
                turn.end_message()
                turn.chunk(f"Something went wrong: {error}")
                turn.end_message()
                self.patch(agent_id, state="stuck", currentTask=str(error)[:120])

    async def cancel(self, agent_id: str) -> None:
        task = self._turns.get(agent_id)
        for approval in [a for a in self._approvals.values() if a.agentId == agent_id]:
            self._drop_approval(approval.id, "cancelled")
        if task and not task.done():
            task.cancel()
            with contextlib.suppress(BaseException):
                await task

    # --- approvals ----------------------------------------------------------------------------

    def pending_approvals(self) -> list[Approval]:
        return sorted(self._approvals.values(), key=lambda a: a.createdAt)

    async def request_approval(
        self,
        agent_id: str,
        title: str,
        detail: str = "",
        options: list[ApprovalOption] | None = None,
        kind: str = "approval",
    ) -> Decision:
        if options is None and kind == "approval":
            options = [
                ApprovalOption(id="allow", label="Allow", kind="allow"),
                ApprovalOption(id="deny", label="Deny", kind="deny"),
            ]
        approval = Approval(
            id=uuid.uuid4().hex,
            agentId=agent_id,
            kind="question" if kind == "question" else "approval",
            title=title,
            detail=detail,
            options=options or [],
            createdAt=time.time(),
        )
        future: asyncio.Future[Decision] = asyncio.get_running_loop().create_future()
        self._approvals[approval.id] = approval
        self._waiting[approval.id] = future
        before = self._agents[agent_id].state if agent_id in self._agents else "idle"
        self.patch(agent_id, state="needs_you")
        self.emit({"type": "approval.requested", "approval": approval.model_dump()})
        try:
            return await future
        finally:
            self._approvals.pop(approval.id, None)
            self._waiting.pop(approval.id, None)
            still = any(a.agentId == agent_id for a in self._approvals.values())
            if (
                not still
                and agent_id in self._agents
                and self._agents[agent_id].state == "needs_you"
            ):
                self.patch(agent_id, state="working" if before == "needs_you" else before)

    def _drop_approval(self, approval_id: str, decision: str) -> None:
        future = self._waiting.pop(approval_id, None)
        if self._approvals.pop(approval_id, None) is None:
            return
        if future and not future.done():
            future.set_result(Decision(decision=decision))
        self.emit({"type": "approval.resolved", "approvalId": approval_id, "decision": decision})

    def resolve_approval(
        self, approval_id: str, decision: str, text: str | None = None, by: str | None = None
    ) -> bool:
        approval = self._approvals.get(approval_id)
        future = self._waiting.get(approval_id)
        if approval is None or future is None or future.done():
            return False
        if approval.kind == "approval" and decision not in {o.id for o in approval.options}:
            raise ValueError(f"unknown option {decision!r}")
        future.set_result(Decision(decision=decision, text=text))
        self._approvals.pop(approval_id, None)
        self._waiting.pop(approval_id, None)
        event = {"type": "approval.resolved", "approvalId": approval_id, "decision": decision}
        if by:
            label = next((o.label for o in approval.options if o.id == decision), "")
            event.update(by=by, label=label)
        self.emit(event)
        return True

    # --- sockets ------------------------------------------------------------------------------

    def attach_socket(self, ws: WebSocket) -> Callable[[], None]:
        """Forwards every event to an accepted `/ws` socket. Returns the detach function."""
        queue, unsubscribe = self.subscribe()

        async def pump() -> None:
            with contextlib.suppress(Exception):
                while True:
                    await ws.send_json(await queue.get())

        task = asyncio.create_task(pump())

        def detach() -> None:
            unsubscribe()
            task.cancel()

        return detach


def build_router(store: FakeAgentStore, require_token: Callable[..., None]) -> APIRouter:
    """The contract's routes over the fake store."""
    router = APIRouter(dependencies=[Depends(require_token)])

    def must(agent_id: str) -> Agent:
        agent = store.get_agent(agent_id)
        if agent is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such agent")
        return agent

    @router.get("/agents")
    def list_agents() -> list[Agent]:
        return store.list_agents()

    @router.post("/agents", status_code=status.HTTP_201_CREATED)
    def create_agent(spec: AgentCreate) -> Agent:
        try:
            return store.create_agent(spec)
        except ValueError as error:
            raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error

    @router.delete("/agents/{agent_id}")
    def remove_agent(agent_id: str) -> dict:
        must(agent_id)
        try:
            store.remove_agent(agent_id)
        except ValueError as error:
            raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error
        return {"ok": True}

    @router.get("/agents/{agent_id}/messages")
    def messages(agent_id: str) -> list[Message]:
        must(agent_id)
        return store.history(agent_id)

    @router.post("/agents/{agent_id}/messages", status_code=status.HTTP_202_ACCEPTED)
    async def send_message(agent_id: str, body: MessageIn) -> Message:
        must(agent_id)
        return await store.send_message(agent_id, body.text)

    @router.post("/agents/{agent_id}/cancel")
    async def cancel(agent_id: str) -> dict:
        must(agent_id)
        await store.cancel(agent_id)
        return {"ok": True}

    @router.get("/approvals")
    def approvals() -> list[Approval]:
        return store.pending_approvals()

    @router.post("/approvals/{approval_id}")
    def resolve(approval_id: str, body: Decision) -> dict:
        try:
            ok = store.resolve_approval(approval_id, body.decision, body.text)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        if not ok:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "no such pending approval")
        return {"ok": True}

    return router
