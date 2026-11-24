"""The general agents every office starts with in the HQ, next to the Chief of Staff (the
studios hire their own). Made once: an office that already has HQ staff, or had them made
before, is left as it is, so letting them go is final."""

from pathlib import Path

from ..agents.manager import AgentManager
from ..agents.models import CreateAgent

MARKER = "starting-staff"

STAFF = ("Rhea", "Sam", "Elio")
TITLE = "Generalist"
INSTRUCTIONS = """\
You are a general agent in the Polly HQ. You take on whatever the boss or the Chief of Staff \
gives you: research, writing, planning, analysis, spreadsheets and code. Do the work yourself in \
your work folder, check it, and report back plainly with what you did and where the result is. \
Design work (web and mobile screens) belongs to the UI Studio and media work (posters, videos, \
audio, games) to the Media Studio: say so, and the Chief of Staff hands it over."""


def _hq_staff(manager: AgentManager) -> list:
    return [
        r
        for r in manager.all()
        if r.role == "member" and r.kind != "companion" and not r.department_id and not r.team_id
    ]


def ensure_starting_staff(manager: AgentManager, harness: str) -> list[str]:
    """Hires the starting HQ staff once. Answers the new agents' ids."""
    marker = Path(manager.store.root) / MARKER
    if marker.exists():
        return []
    made: list[str] = []
    if not _hq_staff(manager):
        taken = {r.name.lower() for r in manager.all()}
        for name in STAFF:
            if name.lower() in taken:
                continue
            record = manager.create(
                CreateAgent(name=name, harness=harness, instructions=INSTRUCTIONS, title=TITLE)
            )
            made.append(record.id)
    marker.write_text("The starting HQ staff were made.\n")
    return made
