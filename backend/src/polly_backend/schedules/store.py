"""Schedules on disk: `schedules.json` in Polly's data folder, written whole through a temp file.

Schedules were called rhythms before 2026-11-22: a `rhythms.json` is read once (its `schedule`
field is now `timing`) and saved as `schedules.json`."""

import logging
from pathlib import Path

from ..agents.store import _read_json, _write_json
from .models import Schedule

log = logging.getLogger("polly.schedules")


class ScheduleStore:
    def __init__(self, root: Path) -> None:
        self.path = root / "schedules.json"

    def load(self) -> list[Schedule]:
        raw = _read_json(self.path)
        old = self.path.with_name("rhythms.json")
        if raw is None and old.exists():
            raw = _read_json(old)
            if isinstance(raw, dict):
                raw = {
                    "version": 1,
                    "schedules": [
                        _renamed(r) for r in raw.get("rhythms", []) if isinstance(r, dict)
                    ],
                }
                _write_json(self.path, raw)
                old.unlink(missing_ok=True)
        items = raw.get("schedules", []) if isinstance(raw, dict) else []
        out: list[Schedule] = []
        for item in items:
            try:
                out.append(Schedule.model_validate(item))
            except ValueError:
                log.warning("dropped a schedule that could not be read")
        return out

    def save(self, schedules: list[Schedule]) -> None:
        _write_json(self.path, {"version": 1, "schedules": [r.wire() for r in schedules]})


def _renamed(item: dict) -> dict:
    """A saved rhythm as a schedule: its `schedule` (when it runs) is now `timing`."""
    out = dict(item)
    if "schedule" in out and "timing" not in out:
        out["timing"] = out.pop("schedule")
    return out
