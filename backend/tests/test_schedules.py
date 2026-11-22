"""Schedules without a server: timing slots, the scheduler on a fake clock, and the agent tools."""

import asyncio
from datetime import datetime
from pathlib import Path

import pytest
from pydantic import ValidationError

from polly_backend.schedules import timing as sched
from polly_backend.schedules import tools
from polly_backend.schedules.models import NewSchedule, Timing, UpdateSchedule
from polly_backend.schedules.service import ScheduleService, schedule_text
from polly_backend.schedules.store import ScheduleStore


def at(*parts: int) -> float:
    return datetime(*parts).timestamp()


def local(ts: float | None) -> datetime:
    assert ts is not None
    return datetime.fromtimestamp(ts)


# --- Slots -------------------------------------------------------------------------------------


def test_daily_and_weekday_slots() -> None:
    day = Timing(every="day", at="8:00")
    assert day.at == "08:00"
    assert local(sched.next_after(day, at(2026, 11, 24, 7, 59))) == datetime(2026, 11, 24, 8, 0)
    # Exactly on the slot is not "after" it.
    assert local(sched.next_after(day, at(2026, 11, 24, 8, 0))) == datetime(2026, 11, 25, 8, 0)

    weekdays = Timing(every="weekdays", at="08:00")
    friday = datetime(2026, 11, 27, 9, 0)
    assert friday.weekday() == 4
    assert local(sched.next_after(weekdays, friday.timestamp())) == datetime(2026, 11, 30, 8, 0)


def test_weekly_monthly_and_interval_slots() -> None:
    week = Timing(every="week", days=[4, 0, 0], at="17:30")
    assert week.days == [0, 4]
    tuesday = datetime(2026, 11, 24, 12, 0)
    assert local(sched.next_after(week, tuesday.timestamp())) == datetime(2026, 11, 27, 17, 30)

    # The 31st falls on the last day of a shorter month.
    month = Timing(every="month", day_of_month=31, at="09:00")
    assert local(sched.next_after(month, at(2027, 2, 1))) == datetime(2027, 2, 28, 9, 0)
    assert local(sched.next_after(month, at(2027, 2, 28, 10))) == datetime(2027, 3, 31, 9, 0)

    quarter = Timing(every="minutes", interval=15)
    assert local(sched.next_after(quarter, at(2026, 11, 24, 10, 7))) == datetime(
        2026, 11, 24, 10, 15
    )
    hours = Timing(every="hours", interval=3, at="08:00")
    assert [s.hour for s in sched.slots_on(hours, datetime(2026, 11, 24).date())] == [
        8,
        11,
        14,
        17,
        20,
        23,
    ]
    assert local(sched.next_after(hours, at(2026, 11, 24, 23, 30))) == datetime(2026, 11, 25, 8, 0)
    assert local(sched.last_at_or_before(hours, at(2026, 11, 24, 12, 0))) == datetime(
        2026, 11, 24, 11, 0
    )


def test_timings_read_as_sentences() -> None:
    assert sched.describe(Timing(every="weekdays", at="08:00")) == "Every weekday at 8:00"
    assert sched.describe(Timing(every="day", at="18:05")) == "Every day at 18:05"
    assert sched.describe(Timing(every="week", days=[0], at="09:00")) == "Every Monday at 9:00"
    assert (
        sched.describe(Timing(every="week", days=[1, 3], at="09:00"))
        == "Every Tuesday and Thursday at 9:00"
    )
    assert sched.describe(Timing(every="week", days=[5, 6], at="10:00")) == "Weekends at 10:00"
    assert (
        sched.describe(Timing(every="month", day_of_month=1)) == "On the 1st of every month at 9:00"
    )
    assert sched.describe(Timing(every="hours", interval=2)) == "Every 2 hours"
    assert sched.describe(Timing(every="hours", interval=1, at="09:00")) == "Every hour from 9:00"
    assert sched.describe(Timing(every="minutes", interval=30)) == "Every 30 minutes"


def test_bad_timings_are_refused() -> None:
    with pytest.raises(ValidationError):
        Timing(every="minutes", interval=5)
    with pytest.raises(ValidationError):
        Timing(every="week", days=[])
    with pytest.raises(ValidationError):
        Timing(every="day", at="25:00")
    with pytest.raises(ValidationError):
        Timing(every="month", day_of_month=32)
    # Camel case on the wire.
    assert Timing.model_validate({"every": "month", "dayOfMonth": 3}).day_of_month == 3


# --- The scheduler -----------------------------------------------------------------------------


class FakeStaff:
    def __init__(self) -> None:
        self.agents = {"agent-1": "Ava", "agent-2": "Ben"}
        self.sent: list[tuple[str, str]] = []
        self.busy_until: float = 0.0
        self.broken: str | None = None
        self.fails: str | None = None
        self.clock: Clock | None = None

    def exists(self, agent_id: str) -> bool:
        return agent_id in self.agents

    def name(self, agent_id: str) -> str:
        return self.agents[agent_id]

    def busy(self, agent_id: str) -> bool:
        return self.clock is not None and self.clock.now < self.busy_until

    def cannot_run(self, agent_id: str) -> str | None:
        return self.broken

    async def _turn(self) -> None:
        await asyncio.sleep(0)

    def send(self, agent_id: str, text: str):
        self.sent.append((agent_id, text))
        return self._turn()

    def failure(self, agent_id: str) -> str | None:
        return self.fails


class Clock:
    def __init__(self, now: float) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now

    async def sleep(self, seconds: float) -> None:
        self.now += seconds
        await asyncio.sleep(0)


def make(
    tmp_path: Path, now: float, staff: FakeStaff | None = None
) -> tuple[ScheduleService, FakeStaff, Clock, list[dict]]:
    staff = staff or FakeStaff()
    clock = Clock(now)
    staff.clock = clock
    events: list[dict] = []
    svc = ScheduleService(
        ScheduleStore(tmp_path), staff, events.append, clock=clock, sleep=clock.sleep
    )
    return svc, staff, clock, events


def quarter_hourly(**kw) -> NewSchedule:
    return NewSchedule(
        name="Check queue",
        message="Look at the queue.",
        timing=Timing(every="minutes", interval=15),
        **kw,
    )


async def run_due(svc: ScheduleService) -> int:
    tasks = svc.tick()
    if tasks:
        await asyncio.gather(*tasks)
    return len(tasks)


def test_a_fifteen_minute_schedule_fires_once_per_slot(tmp_path: Path) -> None:
    async def go() -> None:
        svc, staff, clock, events = make(tmp_path, at(2026, 11, 24, 10, 7))
        r = svc.add("agent-1", quarter_hourly())
        assert local(r.next_run_at) == datetime(2026, 11, 24, 10, 15)
        assert (
            events[-1]["type"] == "schedule.updated"
            and events[-1]["schedule"]["agentId"] == "agent-1"
        )

        assert await run_due(svc) == 0
        clock.now = at(2026, 11, 24, 10, 15, 3)
        assert await run_due(svc) == 1
        assert await run_due(svc) == 0  # the same slot never fires twice
        assert staff.sent == [
            ("agent-1", "Schedule: Check queue · Every 15 minutes\nLook at the queue.")
        ]
        r = svc.get(r.id)
        assert r.last_outcome == "sent" and local(r.next_run_at) == datetime(2026, 11, 24, 10, 30)

        clock.now = at(2026, 11, 24, 10, 30)
        assert await run_due(svc) == 1
        assert len(staff.sent) == 2

    asyncio.run(go())


def test_a_busy_agent_is_waited_for_then_skipped_past_the_limit(tmp_path: Path) -> None:
    async def go() -> None:
        svc, staff, clock, _ = make(tmp_path, at(2026, 11, 24, 10, 0))
        r = svc.add("agent-1", quarter_hourly())
        clock.now = at(2026, 11, 24, 10, 15)
        staff.busy_until = clock.now + 5 * 60
        await run_due(svc)
        r = svc.get(r.id)
        assert r.last_outcome == "waited" and "Waited 5 min for Ava" in r.last_detail
        assert len(staff.sent) == 1 and not r.waiting

        clock.now = at(2026, 11, 24, 10, 30)
        staff.busy_until = clock.now + 3 * 3600
        await run_due(svc)
        r = svc.get(r.id)
        assert r.last_outcome == "skipped" and "Ava was busy for 30 min" in r.last_detail
        assert len(staff.sent) == 1

    asyncio.run(go())


def test_an_agent_that_cannot_run_fails_with_the_reason(tmp_path: Path) -> None:
    async def go() -> None:
        svc, staff, clock, _ = make(tmp_path, at(2026, 11, 24, 10, 0))
        staff.broken = "Claude Code is not installed. Install it, or choose another harness."
        r = svc.add("agent-1", quarter_hourly())
        clock.now = at(2026, 11, 24, 10, 15)
        await run_due(svc)
        r = svc.get(r.id)
        assert r.last_outcome == "failed" and "not installed" in r.last_detail
        assert staff.sent == []

        # A turn that fails is reported too.
        staff.broken, staff.fails = None, "The model refused."
        svc.run_now(r.id)
        await asyncio.gather(*svc.running.values())
        r = svc.get(r.id)
        assert r.last_outcome == "failed" and r.last_detail == "The model refused."
        assert local(r.next_run_at) == datetime(2026, 11, 24, 10, 30)  # run now leaves the timing

    asyncio.run(go())


def test_missed_runs_catch_up_once_when_recent_and_skip_when_old(tmp_path: Path) -> None:
    async def go() -> None:
        svc, _staff, _clock, _ = make(tmp_path, at(2026, 11, 23, 12, 0))
        daily = svc.add(
            "agent-1",
            NewSchedule(
                name="Inbox", message="Triage my inbox.", timing=Timing(every="day", at="08:00")
            ),
        )
        svc.add(
            "agent-2",
            NewSchedule(
                name="Bills",
                message="Check bills.",
                timing=Timing(every="week", days=[1], at="09:00"),
            ),
        )
        await svc.close()

        # Polly is closed until Tuesday 15:00: the 8:00 daily is 7 h late (runs), the Tuesday
        # 9:00 weekly is 6 h late (runs); nothing runs twice.
        svc2, staff2, _clock2, _ = make(tmp_path, at(2026, 11, 24, 15, 0))
        assert await run_due(svc2) == 2
        assert sorted(a for a, _ in staff2.sent) == ["agent-1", "agent-2"]
        assert local(svc2.get(daily.id).next_run_at) == datetime(2026, 11, 25, 8, 0)
        assert await run_due(svc2) == 0
        await svc2.close()

        # Closed again until Thursday 22:00: the Thursday 8:00 slot is 14 h late, so it is skipped.
        svc3, staff3, _clock3, _ = make(tmp_path, at(2026, 11, 26, 22, 0))
        assert await run_due(svc3) == 0
        r = svc3.get(daily.id)
        assert r.last_outcome == "skipped" and "while Polly was closed" in r.last_detail
        assert local(r.next_run_at) == datetime(2026, 11, 27, 8, 0)
        assert staff3.sent == []

    asyncio.run(go())


def test_turning_off_and_on_and_editing(tmp_path: Path) -> None:
    async def go() -> None:
        svc, _staff, clock, _ = make(tmp_path, at(2026, 11, 24, 10, 0))
        r = svc.add("agent-1", quarter_hourly())
        svc.update(r.id, UpdateSchedule(enabled=False))
        assert svc.get(r.id).next_run_at is None
        clock.now = at(2026, 11, 24, 11, 0)
        assert await run_due(svc) == 0
        # Back on: from now, the missed slots are not sent.
        svc.update(r.id, UpdateSchedule(enabled=True, message="New words."))
        assert local(svc.get(r.id).next_run_at) == datetime(2026, 11, 24, 11, 15)
        assert await run_due(svc) == 0
        svc.update(r.id, UpdateSchedule(timing=Timing(every="day", at="18:00")))
        assert local(svc.get(r.id).next_run_at) == datetime(2026, 11, 24, 18, 0)
        assert "New words." in schedule_text(svc.get(r.id))

    asyncio.run(go())


def test_removing_an_agent_removes_its_schedules(tmp_path: Path) -> None:
    async def go() -> None:
        svc, _staff, _clock, events = make(tmp_path, at(2026, 11, 24, 10, 0))
        mine = svc.add("agent-1", quarter_hourly())
        other = svc.add("agent-2", quarter_hourly(source="template"))
        assert other.source == "template"
        svc.remove_for_agent("agent-1")
        assert [r.id for r in svc.list()] == [other.id]
        assert events[-1] == {
            "type": "schedule.removed",
            "id": mine.id,
            "scheduleId": mine.id,
            "agentId": "agent-1",
        }
        # And after a restart, schedules of agents that are gone are dropped.
        staff2 = FakeStaff()
        del staff2.agents["agent-2"]
        svc2, _, _, _ = make(tmp_path, at(2026, 11, 24, 10, 1), staff2)
        svc2.prune()
        assert svc2.list() == []

    asyncio.run(go())


def test_unknown_agents_and_too_many_schedules_are_refused(tmp_path: Path) -> None:
    from polly_backend.agents.manager import BadRequest, NotFound

    svc, _, _, _ = make(tmp_path, at(2026, 11, 24, 10, 0))
    with pytest.raises(NotFound):
        svc.add("agent-x", quarter_hourly())
    for _ in range(20):
        svc.add("agent-1", quarter_hourly())
    with pytest.raises(BadRequest):
        svc.add("agent-1", quarter_hourly())


# --- Agent tools -------------------------------------------------------------------------------


def test_agents_manage_only_their_own_schedules(tmp_path: Path) -> None:
    svc, _, _, _ = make(tmp_path, at(2026, 11, 24, 10, 0))
    theirs = svc.add("agent-2", quarter_hourly())

    added = tools.call_tool(
        svc,
        "agent-1",
        "add_schedule",
        {
            "name": "Morning inbox",
            "message": "Triage my inbox.",
            "timing": {"every": "weekdays", "at": "8:00"},
        },
    )["added"]
    assert added["when"] == "Every weekday at 8:00" and added["next"] == "Wed 25 Nov, 08:00"
    assert svc.get(added["id"]).source == "agent"

    listed = tools.call_tool(svc, "agent-1", "list_schedules", {})["schedules"]
    assert [r["id"] for r in listed] == [added["id"]]

    with pytest.raises(tools.ToolError, match="no schedule"):
        tools.call_tool(svc, "agent-1", "remove_schedule", {"id": theirs.id})
    with pytest.raises(tools.ToolError, match="no schedule"):
        tools.call_tool(svc, "agent-1", "update_schedule", {"id": theirs.id, "enabled": False})
    with pytest.raises(tools.ToolError, match="15"):
        tools.call_tool(
            svc,
            "agent-1",
            "add_schedule",
            {"name": "Spam", "message": "x", "timing": {"every": "minutes", "interval": 1}},
        )

    changed = tools.call_tool(
        svc,
        "agent-1",
        "update_schedule",
        {"id": added["id"], "timing": {"every": "day", "at": "07:30"}},
    )
    assert changed["updated"]["when"] == "Every day at 7:30"
    assert tools.call_tool(svc, "agent-1", "remove_schedule", {"id": added["id"]}) == {
        "removed": added["id"]
    }
    assert [r.id for r in svc.list()] == [theirs.id]


def test_saved_rhythms_from_before_the_rename_are_read_as_schedules(tmp_path) -> None:
    import json

    from polly_backend.schedules.store import ScheduleStore

    old = {
        "version": 1,
        "rhythms": [
            {
                "id": "r-1",
                "agentId": "agent-1",
                "name": "Morning",
                "message": "Triage.",
                "schedule": {"every": "weekdays", "at": "08:00"},
                "enabled": True,
                "createdAt": 1.0,
            }
        ],
    }
    (tmp_path / "rhythms.json").write_text(json.dumps(old))
    loaded = ScheduleStore(tmp_path).load()
    assert [s.name for s in loaded] == ["Morning"] and loaded[0].timing.every == "weekdays"
    assert (tmp_path / "schedules.json").exists() and not (tmp_path / "rhythms.json").exists()
