"""Schedules on the wire: a timed message Polly sends to an agent. camelCase there, like
`agents/models.py`.

A timing is one of:

    minutes   every `interval` minutes (15 to 720), from `at` (default 00:00) each day
    hours     every `interval` hours (1 to 24), from `at` (default 00:00) each day
    day       every day at `at`
    weekdays  Monday to Friday at `at`
    week      on `days` (0 = Monday .. 6 = Sunday) at `at`
    month     on `dayOfMonth` (the month's last day when it is shorter) at `at`

Times are the Mac's local time, "HH:MM" on the 24-hour clock."""

import re
from typing import Literal

from pydantic import Field, model_validator

from ..agents.models import Wire, new_id, now

Every = Literal["minutes", "hours", "day", "weekdays", "week", "month"]
Outcome = Literal["sent", "waited", "skipped", "failed"]
Source = Literal["user", "template", "agent"]

MIN_MINUTES = 15
MAX_MINUTES = 12 * 60
MAX_HOURS = 24
DEFAULT_AT = "09:00"
NAME_LIMIT = 60
MESSAGE_LIMIT = 4000

_HHMM = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


class Timing(Wire):
    every: Every
    interval: int = 1
    at: str | None = None
    days: list[int] = Field(default_factory=list)
    day_of_month: int | None = None

    @model_validator(mode="after")
    def _check(self) -> "Timing":
        if self.at is not None:
            at = self.at.strip()
            # "8:00" is read as "08:00".
            if re.fullmatch(r"\d:\d\d", at):
                at = "0" + at
            if not _HHMM.match(at):
                raise ValueError("`at` is a time like 08:00 (24-hour clock)")
            self.at = at
        if self.every == "minutes":
            if not MIN_MINUTES <= self.interval <= MAX_MINUTES:
                raise ValueError(f"every N minutes takes {MIN_MINUTES} to {MAX_MINUTES} minutes")
        elif self.every == "hours":
            if not 1 <= self.interval <= MAX_HOURS:
                raise ValueError(f"every N hours takes 1 to {MAX_HOURS} hours")
        else:
            self.interval = 1
            if self.at is None:
                self.at = DEFAULT_AT
        if self.every == "week":
            days = sorted(set(self.days))
            if not days or any(d < 0 or d > 6 for d in days):
                raise ValueError(
                    "a weekly schedule needs one or more days, 0 (Monday) to 6 (Sunday)"
                )
            self.days = days
        else:
            self.days = []
        if self.every == "month":
            if self.day_of_month is None:
                self.day_of_month = 1
            if not 1 <= self.day_of_month <= 31:
                raise ValueError("`dayOfMonth` is 1 to 31")
        else:
            self.day_of_month = None
        return self


class Schedule(Wire):
    id: str
    agent_id: str
    name: str
    message: str
    timing: Timing
    enabled: bool = True
    created_at: float = Field(default_factory=now)
    last_run_at: float | None = None
    next_run_at: float | None = None
    last_outcome: Outcome | None = None
    # Why, in words the user can act on (for "waited", "skipped" and "failed").
    last_detail: str = ""
    source: Source = "user"
    # Additive, live: a run is waiting for the agent to finish its turn.
    waiting: bool = False


class NewSchedule(Wire):
    name: str = Field(min_length=1, max_length=NAME_LIMIT)
    message: str = Field(min_length=1, max_length=MESSAGE_LIMIT)
    timing: Timing
    enabled: bool = True
    source: Source = "user"


class CreateSchedule(NewSchedule):
    """`POST /schedules`: a new schedule and the agent it is for."""

    agent_id: str


class UpdateSchedule(Wire):
    name: str | None = Field(default=None, min_length=1, max_length=NAME_LIMIT)
    message: str | None = Field(default=None, min_length=1, max_length=MESSAGE_LIMIT)
    timing: Timing | None = None
    enabled: bool | None = None


class ToolCall(Wire):
    """`POST /schedule-tools/{name}` from an agent's tool server."""

    agent_id: str
    args: dict = Field(default_factory=dict)


def new_schedule_id() -> str:
    return new_id("schedule")
