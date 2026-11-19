"""All agents: the staff list, their sessions, turns, approvals and state.

Every change is published on the event hub (see the contract in the Stage 1 design) and the
staff and conversations are saved through `StaffStore`.
"""

import asyncio
import contextlib
import logging
import shutil
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

from .. import harnesses
from .events import EventHub
from .models import (
    Activity,
    AgentRecord,
    AgentState,
    Approval,
    CreateAgent,
    Decide,
    Desk,
    Message,
    Transcript,
    UpdateAgent,
    new_id,
)
from .session import AcpSession, AgentError
from .store import StaffStore

log = logging.getLogger("polly.agents")

# Desks handed out per floor before the next floor is used. The office lays a floor out itself:
# a desk index it does not have falls back to its own placement.
DESKS_PER_FLOOR = 12
MAX_LEVEL = 25
# How long a cancelled turn may take to wind down before the process is stopped.
CANCEL_GRACE = 8.0
TASK_LINE = 90


class NotFound(Exception):
    pass


class Conflict(Exception):
    """The request is understood but not allowed now (a second Chief, firing a team member)."""


class BadRequest(Exception):
    pass


def _one_line(text: str) -> str:
    line = " ".join(text.split())
    return line if len(line) <= TASK_LINE else line[: TASK_LINE - 1] + "…"


class _Runtime:
    """What one agent has while the backend runs: its conversation, session and pending work.
    It is also the `SessionSink` of its session."""

    def __init__(self, manager: "AgentManager", record: AgentRecord, transcript: Transcript) -> None:
        self.manager = manager
        self.record = record
        self.transcript = transcript
        self.session: AcpSession | None = None
        self.lock = asyncio.Lock()
        self.turn: asyncio.Task[None] | None = None
        self.waiting: dict[str, asyncio.Future[str | None]] = {}
        self.cancelled = False
        self.dirty = False

    # --- SessionSink ---------------------------------------------------------------------------

    def message(self, message: Message) -> None:
        previous = next((m.text for m in reversed(self.transcript.messages) if m.id == message.id), "")
        _upsert(self.transcript.messages, message)
        self.dirty = True
        self.manager.hub.publish(
            {
                "type": "agent.message",
                "agentId": self.record.id,
                "message": message.wire(),
                # Additive, for clients that stitch chunks: the new text only, and whether it is over.
                "messageId": message.id,
                "role": message.role,
                "delta": message.text.removeprefix(previous),
                "done": not message.streaming,
            }
        )

    def activity(self, activity: Activity) -> None:
        _upsert(self.transcript.activities, activity)
        # A file counts once the step that names it is done (a denied write made nothing).
        if activity.status == "done":
            for path in activity.files:
                if path not in self.transcript.files:
                    self.transcript.files.append(path)
        self.dirty = True
        self.manager.hub.publish({"type": "agent.activity", "agentId": self.record.id, "activity": activity.wire()})

    async def approve(self, approval: Approval) -> str | None:
        # A stage may answer some requests itself (the Chief's own tools are always allowed).
        for decide in self.manager.auto_approvers:
            chosen = decide(self.record, approval)
            if chosen is not None:
                return chosen
        future: asyncio.Future[str | None] = asyncio.get_running_loop().create_future()
        self.waiting[approval.id] = future
        self.transcript.approvals.append(approval)
        self.manager.approvals[approval.id] = self
        self.manager.hub.publish({"type": "approval.requested", "approval": approval.wire()})
        self.manager.set_state(self, "needs_you")
        try:
            return await future
        finally:
            self.waiting.pop(approval.id, None)
            self.manager.approvals.pop(approval.id, None)
            self.transcript.approvals = [a for a in self.transcript.approvals if a.id != approval.id]
            if not self.waiting and self.record.state == "needs_you":
                self.manager.set_state(self, "working")


def _upsert(items: list, item) -> None:
    for i in range(len(items) - 1, -1, -1):
        if items[i].id == item.id:
            items[i] = item.model_copy()
            return
    items.append(item.model_copy())


class AgentManager:
    def __init__(self, hub: EventHub, store: StaffStore) -> None:
        self.hub = hub
        self.store = store
        self.agents: dict[str, _Runtime] = {}
        self.approvals: dict[str, _Runtime] = {}
        # Extension points for the other stages (the Chief, teams). All optional.
        # Extra MCP servers for an agent's session (items of ACP's `mcp_servers`).
        self.mcp_providers: list[Callable[[AgentRecord], list[Any]]] = []
        # Called with (agent id, text) when the user sends an agent a message.
        self.message_listeners: list[Callable[[str, str], None]] = []
        # Asked first about every permission request: return an option id to answer it without
        # the user, or None to let the user decide.
        self.auto_approvers: list[Callable[[AgentRecord, Approval], str | None]] = []
        # Asked about `POST /approvals/{id}` ids this manager does not know (a team sign-off):
        # return True when handled.
        self.approval_resolvers: list[Callable[[str, Decide], bool]] = []
        # Approvals other stages hold (team sign-offs), as wire dicts, for listings and `hello`.
        self.approval_sources: list[Callable[[], list[dict]]] = []
        # Asked before an agent is removed through the API: return a reason to refuse, or None.
        self.removal_guards: list[Callable[[AgentRecord], str | None]] = []
        for record in store.load_agents():
            record.state, record.state_detail = self._resting_state(record.harness)
            record.current_task = ""
            self.agents[record.id] = _Runtime(self, record, store.load_transcript(record.id))

    # --- Reading -------------------------------------------------------------------------------

    def all(self) -> list[AgentRecord]:
        return [rt.record for rt in self.agents.values()]

    def pending_approvals(self) -> list[Approval]:
        return [a for rt in self.agents.values() for a in rt.transcript.approvals]

    def transcript(self, agent_id: str) -> Transcript:
        return self._get(agent_id).transcript

    def snapshot(self) -> dict:
        return {
            "type": "hello",
            "agents": [a.wire() for a in self.all()],
            "approvals": self.approvals_wire(),
        }

    def approvals_wire(self) -> list[dict]:
        """Every pending approval as sent to the app: the agents' own, then other stages'."""
        own = [a.wire() for a in self.pending_approvals()]
        return own + [a for source in self.approval_sources for a in source()]

    def _get(self, agent_id: str) -> _Runtime:
        rt = self.agents.get(agent_id)
        if rt is None:
            raise NotFound(f"no agent {agent_id!r}")
        return rt

    # --- Hire, change, fire --------------------------------------------------------------------

    def create(self, body: CreateAgent) -> AgentRecord:
        harness = body.harness or harnesses.default_id()
        if harnesses.find(harness) is None:
            raise BadRequest(f"unknown harness {body.harness!r}")
        if body.role == "chief" and any(rt.record.role == "chief" for rt in self.agents.values()):
            raise Conflict("There is already a Chief of Staff.")
        state, detail = self._resting_state(harness)
        record = AgentRecord(
            id=new_id("agent"),
            name=body.name.strip(),
            appearance=body.appearance,
            harness=harness,
            instructions=body.instructions,
            role=body.role,
            team_id=body.team_id,
            department_id=body.department_id,
            desk=body.desk or self._free_desk(),
            state=state,
            state_detail=detail,
        )
        self.agents[record.id] = _Runtime(self, record, Transcript())
        self._save()
        self.hub.publish({"type": "agent.created", "agent": record.wire()})
        return record

    def update(self, agent_id: str, body: UpdateAgent) -> AgentRecord:
        rt = self._get(agent_id)
        changes = body.model_dump(exclude_unset=True)
        if "desk" in changes and body.desk is not None:
            rt.record.desk = body.desk
            changes.pop("desk")
        for key, value in changes.items():
            # `teamId: null` clears the team; null for anything else means "leave it".
            if value is not None or key == "team_id":
                setattr(rt.record, key, value)
        self._save()
        self._publish_updated(rt)
        return rt.record

    def check_removable(self, agent_id: str) -> None:
        """Raises `Conflict` when the user may not fire this agent (the Chief; a team member)."""
        record = self._get(agent_id).record
        for guard in self.removal_guards:
            reason = guard(record)
            if reason:
                raise Conflict(reason)

    async def remove(self, agent_id: str) -> None:
        rt = self._get(agent_id)
        del self.agents[agent_id]
        await self._halt(rt)
        self.store.forget(agent_id)
        self._save()
        # `agentId` is an additive alias of `id`.
        self.hub.publish({"type": "agent.removed", "id": agent_id, "agentId": agent_id})

    def discard(self, agent_id: str) -> None:
        """Drops an agent that has not run since the backend started (no session to stop)."""
        if self.agents.pop(agent_id, None) is not None:
            self.store.forget(agent_id)
            self._save()

    def _free_desk(self) -> Desk:
        taken = {(rt.record.desk.level, rt.record.desk.index) for rt in self.agents.values()}
        for level in range(1, MAX_LEVEL + 1):
            for index in range(DESKS_PER_FLOOR):
                if (level, index) not in taken:
                    return Desk(level=level, index=index)
        return Desk(level=MAX_LEVEL, index=len(taken))

    def _resting_state(self, harness_id: str) -> tuple[AgentState, str]:
        h = harnesses.find(harness_id)
        if h is None:
            return "offline", f"Polly does not know the harness {harness_id!r}."
        if shutil.which(h.requires, path=harnesses.search_path()) is None:
            return "offline", f"{h.name} is not installed (`{h.requires}` was not found)."
        return "idle", ""

    # --- Turns ---------------------------------------------------------------------------------

    def send(self, agent_id: str, text: str) -> str:
        """Records the user's message and runs the turn in the background. Messages sent while
        the agent works wait their turn."""
        rt = self._get(agent_id)
        message = Message(id=new_id("msg"), role="user", text=text)
        rt.message(message)
        for listener in self.message_listeners:
            try:
                listener(agent_id, text)
            except Exception:
                log.exception("a message listener failed")
        self._start_turn(rt, text)
        return message.id

    def _start_turn(self, rt: _Runtime, text: str) -> asyncio.Task[None]:
        task = asyncio.create_task(self._turn(rt, text))
        task.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
        return task

    def prompt(self, agent_id: str, text: str) -> Awaitable[None]:
        """For other stages (a Lead handing work to a member): sends `text` as a message and
        returns an awaitable that finishes when the agent's turn ends."""
        rt = self._get(agent_id)
        rt.message(Message(id=new_id("msg"), role="user", text=text))
        return self._start_turn(rt, text)

    async def _turn(self, rt: _Runtime, text: str) -> None:
        async with rt.lock:
            if rt.record.id not in self.agents:
                return
            rt.cancelled = False
            rt.turn = asyncio.current_task()
            self.set_state(rt, "working", task=_one_line(text))
            workspace = self.store.workspace(rt.record.id)
            before = _scan(workspace)
            try:
                session = await self._session(rt, workspace)
                first = session.prompts_sent == 0
                await session.prompt(self._preamble(rt.record) + text if first else text)
                self.set_state(rt, "idle", task="")
            except asyncio.CancelledError:
                self.set_state(rt, "idle", task="")
            except AgentError as e:
                log.warning("agent %s: %s", rt.record.id, e)
                await self._drop_session(rt)
                self.set_state(rt, "idle" if rt.cancelled else "stuck", task="", detail="" if rt.cancelled else str(e))
                if not rt.cancelled:
                    self._record_failure(rt, str(e))
            except Exception as e:
                log.exception("agent %s turn failed", rt.record.id)
                await self._drop_session(rt)
                self.set_state(rt, "stuck", task="", detail=f"Something went wrong: {e}")
                self._record_failure(rt, f"Something went wrong: {e}")
            finally:
                rt.turn = None
                self._report_new_files(rt, workspace, before)
                self._save_transcript(rt)

    def _record_failure(self, rt: _Runtime, reason: str) -> None:
        """Keeps why a turn failed in the conversation, as a failed step. The agent's `stuck` state
        is not saved, so after a restart this is the only trace of it: without it the message just
        sits there unanswered."""
        rt.activity(Activity(id=new_id("act"), kind="tool", title="Could not answer", status="failed", detail=reason))

    async def _session(self, rt: _Runtime, workspace: Path) -> AcpSession:
        if rt.session is not None and rt.session.alive:
            return rt.session
        await self._drop_session(rt)
        h = harnesses.find(rt.record.harness)
        if h is None:
            raise AgentError(f"Polly does not know the harness {rt.record.harness!r}.")
        if shutil.which(h.requires, path=harnesses.search_path()) is None:
            raise AgentError(f"{h.name} is not installed (`{h.requires}` was not found).")
        servers = [server for provide in self.mcp_providers for server in provide(rt.record)]
        session = AcpSession(rt.record.id, h, workspace, rt, mcp_servers=servers)
        await session.start()
        rt.session = session
        return session

    async def _drop_session(self, rt: _Runtime) -> None:
        if rt.session is not None:
            session, rt.session = rt.session, None
            with contextlib.suppress(Exception):
                await session.stop()

    @staticmethod
    def _preamble(record: AgentRecord) -> str:
        """ACP has no system prompt, so a session's first prompt says who the agent is."""
        lines = [f"You are {record.name}, a member of staff in the user's office in Polly."]
        if record.instructions.strip():
            lines += ["Your standing instructions:", record.instructions.strip()]
        lines += ["Work in the current folder unless told otherwise.", "", "The user says:", ""]
        return "\n".join(lines)

    def _report_new_files(self, rt: _Runtime, workspace: Path, before: dict[str, float]) -> None:
        """Lists files that appeared or changed in the workspace during the turn and that no
        tool call already named (a shell command made them)."""
        changed = [p for p, mtime in _scan(workspace).items() if before.get(p) != mtime]
        fresh = [p for p in sorted(changed) if p not in rt.transcript.files]
        if fresh:
            names = ", ".join(Path(p).name for p in fresh[:3]) + ("…" if len(fresh) > 3 else "")
            rt.activity(Activity(id=new_id("act"), kind="file", title=f"Files: {names}", status="done", files=fresh))

    async def cancel(self, agent_id: str) -> None:
        rt = self._get(agent_id)
        rt.cancelled = True
        self._resolve_all(rt, None)
        if rt.turn is None:
            return
        if rt.session is not None:
            with contextlib.suppress(Exception):
                await rt.session.cancel()
        asyncio.create_task(self._enforce_cancel(rt, rt.turn))

    async def _enforce_cancel(self, rt: _Runtime, turn: asyncio.Task[None]) -> None:
        """An agent that ignores `session/cancel` is stopped; its next message starts it afresh."""
        await asyncio.wait({turn}, timeout=CANCEL_GRACE)
        if not turn.done():
            await self._drop_session(rt)
            turn.cancel()

    # --- Approvals -----------------------------------------------------------------------------

    def decide(self, approval_id: str, body: Decide) -> None:
        rt = self.approvals.get(approval_id)
        approval = next((a for a in rt.transcript.approvals if a.id == approval_id), None) if rt else None
        if rt is None or approval is None:
            if any(resolve(approval_id, body) for resolve in self.approval_resolvers):
                return
            raise NotFound(f"no pending approval {approval_id!r}")
        # `decision` is "allow" or "deny", or the id of one of the approval's options.
        option_id = body.option_id or (body.decision if body.decision not in ("allow", "deny") else None)
        option = next((o for o in approval.options if o.id == option_id), None) if option_id else None
        if option_id and option is None:
            raise BadRequest(f"approval {approval_id!r} has no option {option_id!r}")
        decision = body.decision if option is None else ("deny" if option.kind.startswith("reject") else "allow")
        wanted = ("allow_once", "allow_always") if decision == "allow" else ("reject_once", "reject_always")
        if option is None:
            ranked = sorted((o for o in approval.options if o.kind in wanted), key=lambda o: wanted.index(o.kind))
            option = ranked[0] if ranked else None
        # An agent that offers no way to say no is told the request was cancelled.
        self._resolve(rt, approval_id, option.id if option else None, decision)

    def _resolve(self, rt: _Runtime, approval_id: str, option_id: str | None, decision: str) -> None:
        future = rt.waiting.get(approval_id)
        if future is None or future.done():
            return
        future.set_result(option_id)
        self.hub.publish(
            {
                "type": "approval.resolved",
                "id": approval_id,
                "approvalId": approval_id,  # additive alias of `id`
                "agentId": rt.record.id,
                "decision": decision,
            }
        )

    def _resolve_all(self, rt: _Runtime, option_id: str | None) -> None:
        for approval_id in list(rt.waiting):
            self._resolve(rt, approval_id, option_id, "cancelled")

    # --- State and saving ----------------------------------------------------------------------

    def set_state(self, rt: _Runtime, state: AgentState, *, task: str | None = None, detail: str = "") -> None:
        record = rt.record
        new_task = record.current_task if task is None else task
        if (record.state, record.current_task, record.state_detail) == (state, new_task, detail):
            return
        record.state, record.current_task, record.state_detail = state, new_task, detail
        self._publish_updated(rt)

    def _publish_updated(self, rt: _Runtime) -> None:
        if rt.record.id in self.agents:
            self.hub.publish({"type": "agent.updated", "agent": rt.record.wire()})

    def _save(self) -> None:
        try:
            self.store.save_agents(self.all())
        except OSError:
            log.exception("could not save the staff")

    def _save_transcript(self, rt: _Runtime) -> None:
        if not rt.dirty or rt.record.id not in self.agents:
            return
        try:
            self.store.save_transcript(rt.record.id, rt.transcript)
            rt.dirty = False
        except OSError:
            log.exception("could not save a conversation")

    async def _halt(self, rt: _Runtime) -> None:
        rt.cancelled = True
        self._resolve_all(rt, None)
        await self._drop_session(rt)
        if rt.turn is not None:
            rt.turn.cancel()

    async def shutdown(self) -> None:
        """Stops every agent process (the backend is exiting)."""
        for rt in list(self.agents.values()):
            self._save_transcript(rt)
            await self._halt(rt)


_SKIP_DIRS = {".git", "node_modules", ".venv", "__pycache__"}
_SCAN_LIMIT = 5000


def _scan(root: Path) -> dict[str, float]:
    """Path to modification time for the files under `root` (bounded, skipping tool folders)."""
    out: dict[str, float] = {}
    stack = [root]
    while stack and len(out) < _SCAN_LIMIT:
        folder = stack.pop()
        try:
            entries = list(folder.iterdir())
        except OSError:
            continue
        for entry in entries:
            try:
                if entry.is_symlink():
                    continue
                if entry.is_dir():
                    if entry.name not in _SKIP_DIRS:
                        stack.append(entry)
                elif entry.is_file():
                    out[str(entry)] = entry.stat().st_mtime
            except OSError:
                continue
    return out
