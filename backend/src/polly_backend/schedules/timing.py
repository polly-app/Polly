"""When a schedule runs: its slots in the Mac's local time. Pure (no clock of its own, no I/O).

A slot is one moment a timing names ("Tuesday 25 November, 08:00"). Times are worked out as
local wall-clock times and turned into timestamps, so a daily schedule stays at 08:00 across a
daylight-saving change. The web works out the same slots in `office/schedules/timing.ts`."""

import calendar
from datetime import date, datetime, timedelta

from .models import Timing

# How far to look for the next or previous slot (a monthly schedule on the 31st skips no month,
# but a search must end).
_SEARCH_DAYS = 400


def _hm(at: str | None) -> tuple[int, int]:
    h, m = (at or "00:00").split(":")
    return int(h), int(m)


def slots_on(timing: Timing, day: date) -> list[datetime]:
    """The timing's slots on one local day, earliest first (naive local datetimes)."""
    h, m = _hm(timing.at)
    start = datetime(day.year, day.month, day.day, h, m)
    every = timing.every
    if every in ("minutes", "hours"):
        step = timedelta(minutes=timing.interval if every == "minutes" else timing.interval * 60)
        end = datetime(day.year, day.month, day.day) + timedelta(days=1)
        out: list[datetime] = []
        t = start
        while t < end:
            out.append(t)
            t += step
        return out
    if every == "day":
        return [start]
    if every == "weekdays":
        return [start] if day.weekday() < 5 else []
    if every == "week":
        return [start] if day.weekday() in timing.days else []
    # month: the chosen day, or the month's last day when the month is shorter.
    last = calendar.monthrange(day.year, day.month)[1]
    return [start] if day.day == min(timing.day_of_month or 1, last) else []


def _local(ts: float) -> datetime:
    return datetime.fromtimestamp(ts)


def next_after(timing: Timing, ts: float) -> float | None:
    """The first slot strictly after `ts`, as a timestamp."""
    day = _local(ts).date()
    for i in range(_SEARCH_DAYS):
        for slot in slots_on(timing, day + timedelta(days=i)):
            at = slot.timestamp()
            if at > ts:
                return at
    return None


def last_at_or_before(timing: Timing, ts: float) -> float | None:
    """The latest slot at or before `ts`, as a timestamp."""
    day = _local(ts).date()
    for i in range(_SEARCH_DAYS):
        for slot in reversed(slots_on(timing, day - timedelta(days=i))):
            at = slot.timestamp()
            if at <= ts:
                return at
    return None


DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _clock(at: str | None) -> str:
    h, m = _hm(at)
    return f"{h}:{m:02d}"


def _ordinal(n: int) -> str:
    suffix = "th" if 11 <= n % 100 <= 13 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def describe(timing: Timing) -> str:
    """The timing as a plain sentence: "Every weekday at 8:00"."""
    every, n = timing.every, timing.interval
    if every in ("minutes", "hours"):
        unit = "minute" if every == "minutes" else "hour"
        head = f"Every {unit}" if n == 1 else f"Every {n} {unit}s"
        return head if timing.at in (None, "00:00") else f"{head} from {_clock(timing.at)}"
    at = _clock(timing.at)
    if every == "day":
        return f"Every day at {at}"
    if every == "weekdays":
        return f"Every weekday at {at}"
    if every == "week":
        days = timing.days
        if days == [5, 6]:
            return f"Weekends at {at}"
        if days == list(range(7)):
            return f"Every day at {at}"
        if days == list(range(5)):
            return f"Every weekday at {at}"
        names = [DAY_NAMES[d] for d in days]
        joined = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
        return f"Every {joined} at {at}"
    return f"On the {_ordinal(timing.day_of_month or 1)} of every month at {at}"
