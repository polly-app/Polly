"""Schedules: keeping them, and sending each one's message to its agent when it is due.

The scheduler is one loop (`run_forever`) that wakes at least every `TICK` seconds and looks for
schedules whose `nextRunAt` has come. A schedule's next slot is worked out and saved before its
message goes, so a slot is never sent twice, even across a crash.

- A busy agent is waited for (its turn ends, then the message goes), for at most `WAIT_LIMIT`;
  after that the run is skipped and says why.
- A slot missed while Polly was closed (or the Mac asleep) runs once when Polly is back, if the
  miss is recent: within the timing's own interval and at most `CATCH_UP_LIMIT`. Older misses
  are skipped and the schedule moves on to its next slot.
- An agent whose harness cannot run gets no message; the run fails with the reason.

The message reaches the agent as a chat message whose first line is `Schedule: <name> · <when>`
(see `schedule_text`), so the agent, and the chat, can tell it from something the user typed."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import datetime
from typing import Protocol

from ..agents.manager import BadRequest, Conflict, NotFound
from . import timing as sched
from .models import NewSchedule, Outcome, Schedule, UpdateSchedule, new_schedule_id
from .store import ScheduleStore

log = logging.getLogger("polly.schedules")

TICK = 20.0
# How long a run waits for a busy agent before it is skipped.
WAIT_LIMIT = 30 * 60.0
# How often a waiting run looks again.
WAIT_POLL = 2.0
# The oldest missed slot that still runs when Polly comes back.
CATCH_UP_LIMIT = 12 * 3600.0
MAX_PER_AGENT = 20
HEADER = "Schedule: "


class Staff(Protocol):
    """What the schedules need from the agent engine (`wiring.EngineStaff` is the real one)."""

    def exists(self, agent_id: str) -> bool: ...
    def name(self, agent_id: str) -> str: ...
    def busy(self, agent_id: str) -> bool: ...
    def cannot_run(self, agent_id: str) -> str | None: ...
    def send(self, agent_id: str, text: str) -> Awaitable[None]: ...
    def failure(self, agent_id: str) -> str | None: ...


def schedule_text(schedule: Schedule) -> str:
    """What the agent receives: a header line naming the schedule, then the message."""
    return (
        f"{HEADER}{schedule.name} · {sched.describe(schedule.timing)}\n{schedule.message.strip()}"
    )


_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def when(ts: float) -> str:
    """ "Tue 25 Nov, 08:00" in local time."""
    d = datetime.fromtimestamp(ts)
    return f"{_DAYS[d.weekday()]} {d.day} {_MONTHS[d.month - 1]}, {d.hour:02d}:{d.minute:02d}"


def _span(seconds: float) -> str:
    minutes = max(1, round(seconds / 60))
    if minutes < 60:
        return f"{minutes} min"
    h, m = divmod(minutes, 60)
    return f"{h} h {m:02d} min" if m else f"{h} h"


class ScheduleService:
    def __init__(
        self,
        store: ScheduleStore,
        staff: Staff,
        publish: Callable[[dict], None],
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.store = store
        self.staff = staff
        self.publish = publish
        self.clock = clock
        self.sleep = sleep
        self.wait_limit = WAIT_LIMIT
        self.wait_poll = WAIT_POLL
        self.schedules: dict[str, Schedule] = {}
        # Runs under way (waiting for the agent, or its turn), by schedule id.
        self.running: dict[str, asyncio.Task[None]] = {}
        for r in store.load():
            if r.enabled and r.next_run_at is None:
                r.next_run_at = sched.next_after(r.timing, self.clock())
            if not r.enabled:
                r.next_run_at = None
            # Nothing is waiting when the file is read back.
            r.waiting = False
            self.schedules[r.id] = r

    # --- Reading -------------------------------------------------------------------------------

    def list(self, agent_id: str | None = None) -> list[Schedule]:
        out = [r for r in self.schedules.values() if agent_id is None or r.agent_id == agent_id]
        return sorted(out, key=lambda r: r.created_at)

    def get(self, schedule_id: str) -> Schedule:
        r = self.schedules.get(schedule_id)
        if r is None:
            raise NotFound(f"no schedule {schedule_id!r}")
        return r

    # --- Changes -------------------------------------------------------------------------------

    def add(self, agent_id: str, body: NewSchedule) -> Schedule:
        """Saves a new schedule and plans its first run. Raises `NotFound` for an unknown agent and
        `BadRequest` past `MAX_PER_AGENT`."""
        if not self.staff.exists(agent_id):
            raise NotFound(f"no agent {agent_id!r}")
        if len(self.list(agent_id)) >= MAX_PER_AGENT:
            raise BadRequest(
                f"An agent can have at most {MAX_PER_AGENT} schedules. Remove one first."
            )
        r = Schedule(
            id=new_schedule_id(),
            agent_id=agent_id,
            name=body.name.strip(),
            message=body.message.strip(),
            timing=body.timing,
            enabled=body.enabled,
            created_at=self.clock(),
            source=body.source,
        )
        if not r.name or not r.message:
            raise BadRequest("A schedule needs a name and a message.")
        r.next_run_at = sched.next_after(r.timing, self.clock()) if r.enabled else None
        self.schedules[r.id] = r
        self._changed(r)
        return r

    def update(self, schedule_id: str, body: UpdateSchedule) -> Schedule:
        r = self.get(schedule_id)
        if body.name is not None:
            if not body.name.strip():
                raise BadRequest("A schedule needs a name.")
            r.name = body.name.strip()
        if body.message is not None:
            if not body.message.strip():
                raise BadRequest("A schedule needs a message.")
            r.message = body.message.strip()
        reschedule = False
        if body.timing is not None and body.timing != r.timing:
            r.timing = body.timing
            reschedule = True
        if body.enabled is not None and body.enabled != r.enabled:
            r.enabled = body.enabled
            reschedule = True
        if reschedule:
            # From now on: turning a schedule back on does not send the slots it was off for.
            r.next_run_at = sched.next_after(r.timing, self.clock()) if r.enabled else None
        self._changed(r)
        return r

    def remove(self, schedule_id: str) -> None:
        r = self.get(schedule_id)
        self._drop(r)
        self._save()

    def remove_for_agent(self, agent_id: str) -> None:
        """Removes every schedule of an agent (it was removed)."""
        gone = [r for r in self.schedules.values() if r.agent_id == agent_id]
        for r in gone:
            self._drop(r)
        if gone:
            self._save()

    def prune(self) -> None:
        """Removes the schedules of agents that did not come back after a restart."""
        for agent_id in {r.agent_id for r in self.schedules.values()}:
            if not self.staff.exists(agent_id):
                self.remove_for_agent(agent_id)

    def run_now(self, schedule_id: str) -> Schedule:
        """Sends the schedule's message now (waiting for the agent if it is busy). Its timing
        does not move. Raises `Conflict` while a run of it is still under way."""
        r = self.get(schedule_id)
        if schedule_id in self.running:
            raise Conflict(f"“{r.name}” is already running.")
        self._start(r.id, manual=True)
        return r

    def _drop(self, r: Schedule) -> None:
        self.schedules.pop(r.id, None)
        task = self.running.pop(r.id, None)
        if task is not None and not task.done():
            task.cancel()
        self.publish(
            {"type": "schedule.removed", "id": r.id, "scheduleId": r.id, "agentId": r.agent_id}
        )

    def _changed(self, r: Schedule) -> None:
        self._save()
        if r.id in self.schedules:
            self.publish({"type": "schedule.updated", "schedule": r.wire()})

    def _save(self) -> None:
        try:
            self.store.save(self.list())
        except OSError:
            log.exception("could not save the schedules")

    # --- Scheduling ----------------------------------------------------------------------------

    def tick(self) -> list[asyncio.Task[None]]:
        """Starts the runs that are due now. Returns them (tests await them)."""
        now = self.clock()
        started: list[asyncio.Task[None]] = []
        for r in list(self.schedules.values()):
            if not r.enabled or r.next_run_at is None or r.next_run_at > now:
                continue
            due = sched.last_at_or_before(r.timing, now) or r.next_run_at
            due = max(due, r.next_run_at)
            after = sched.next_after(r.timing, due)
            grace = min(CATCH_UP_LIMIT, (after - due) if after else CATCH_UP_LIMIT)
            # Moved on (and saved) before anything is sent: this slot is spent either way.
            r.next_run_at = sched.next_after(r.timing, now)
            if now - due > grace:
                self._finish(r, "skipped", f"Missed {when(due)} while Polly was closed.")
            elif r.id in self.running:
                # The last run is still waiting for the agent: it stands for this slot too.
                self._changed(r)
            else:
                self._changed(r)
                started.append(self._start(r.id, manual=False))
        return started

    def seconds_to_next(self) -> float:
        soonest = min(
            (r.next_run_at for r in self.schedules.values() if r.enabled and r.next_run_at),
            default=None,
        )
        if soonest is None:
            return TICK
        return max(0.5, min(TICK, soonest - self.clock()))

    async def run_forever(self) -> None:
        while True:
            try:
                self.tick()
            except Exception:
                log.exception("the schedule scheduler failed a tick")
            await asyncio.sleep(self.seconds_to_next())

    async def close(self) -> None:
        tasks = [t for t in self.running.values() if not t.done()]
        for t in tasks:
            t.cancel()
        self.running.clear()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)

    # --- One run -------------------------------------------------------------------------------

    def _start(self, schedule_id: str, manual: bool) -> asyncio.Task[None]:
        task = asyncio.get_running_loop().create_task(self._run(schedule_id, manual))
        self.running[schedule_id] = task

        def done(t: asyncio.Task[None]) -> None:
            if self.running.get(schedule_id) is t:
                self.running.pop(schedule_id, None)
            if not t.cancelled() and t.exception() is not None:
                log.error("a schedule run failed", exc_info=t.exception())

        task.add_done_callback(done)
        return task

    def _finish(self, r: Schedule, outcome: Outcome, detail: str = "") -> None:
        r.waiting = False
        r.last_outcome = outcome
        r.last_detail = detail
        self._changed(r)

    async def _run(self, schedule_id: str, manual: bool) -> None:
        r = self.schedules.get(schedule_id)
        if r is None:
            return
        agent_id = r.agent_id
        if not self.staff.exists(agent_id):
            self._finish(r, "skipped", "The agent it was for is gone.")
            return
        reason = self.staff.cannot_run(agent_id)
        if reason:
            self._finish(r, "failed", reason)
            return
        name = self.staff.name(agent_id)
        began = self.clock()
        waited = False
        while self.staff.busy(agent_id):
            if not waited:
                waited = True
                r.waiting = True
                self._changed(r)
            if self.clock() - began >= self.wait_limit:
                self._finish(
                    r,
                    "skipped",
                    f"{name} was busy for {_span(self.wait_limit)}, so this run was skipped.",
                )
                return
            await self.sleep(self.wait_poll)
        # Read again: it may have been changed, turned off or removed while waiting.
        r = self.schedules.get(schedule_id)
        if r is None:
            return
        if not self.staff.exists(agent_id) or (not manual and not r.enabled):
            if r.waiting:
                r.waiting = False
                self._changed(r)
            return
        if waited:
            reason = self.staff.cannot_run(agent_id)
            if reason:
                self._finish(r, "failed", reason)
                return
        r.last_run_at = self.clock()
        if waited:
            self._finish(
                r, "waited", f"Waited {_span(r.last_run_at - began)} for {name} to finish."
            )
        else:
            self._finish(r, "sent")
        turn = self.staff.send(agent_id, schedule_text(r))
        await turn
        failure = self.staff.failure(agent_id)
        r = self.schedules.get(schedule_id)
        if failure and r is not None:
            self._finish(r, "failed", failure)
