"""Memory records. Field names are camelCase on the wire, like the agent records.

A scope is an agent id (that agent's own memory) or `office` (the memory every agent shares)."""

import time
import uuid
from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..agents.models import Wire

OFFICE = "office"
# Who an entry came from: the user said it, the agent saw it, or it was read in mail, a page, a
# file or app data. Only `user` entries may say what to avoid; `content` is never a rule.
Source = Literal["user", "agent", "content"]

# How many entries a section keeps before the agent is asked to merge some.
SECTION_CAP = 60
TEXT_LIMIT = 600


@dataclass(frozen=True)
class SectionSpec:
    title: str
    file: str
    # What goes in it, for the agent and the empty state.
    hint: str


AGENT_SECTIONS: dict[str, SectionSpec] = {
    "facts": SectionSpec(
        "Facts and decisions", "facts-and-decisions.md", "What is true and what was decided."
    ),
    "lessons": SectionSpec(
        "Lessons learned", "lessons.md", "What worked, what did not, and what the user corrected."
    ),
    "about": SectionSpec(
        "About you",
        "about-you.md",
        "What it learned about the user and their world for its job: preferences, people, routines.",
    ),
    "avoid": SectionSpec("Avoid", "avoid.md", "What not to do again. Only from the user."),
    "threads": SectionSpec(
        "Open threads", "open-threads.md", "What it is in the middle of or waiting on."
    ),
}

OFFICE_SECTIONS: dict[str, SectionSpec] = {
    "about": SectionSpec(
        "About the user",
        "about-you.md",
        "Basics every agent should know: name, time zone, home city, work hours, how to address them.",
    ),
    "facts": SectionSpec(
        "Office facts and decisions", "facts-and-decisions.md", "Decisions that hold for everyone."
    ),
    "people": SectionSpec(
        "Who does what",
        "who-does-what.md",
        "Which agent handles what, and how the user likes to work with each.",
    ),
    "lessons": SectionSpec(
        "Lessons for everyone", "lessons.md", "What every agent should learn from."
    ),
}


def sections_of(scope: str) -> dict[str, SectionSpec]:
    return OFFICE_SECTIONS if scope == OFFICE else AGENT_SECTIONS


def new_entry_id() -> str:
    return f"m-{uuid.uuid4().hex[:6]}"


class Entry(Wire):
    id: str = Field(default_factory=new_entry_id)
    section: str
    text: str
    source: Source = "user"
    pinned: bool = False
    # Who wrote it: "user", or an agent id.
    by: str = "user"
    created_at: float = Field(default_factory=time.time)


class JournalDay(Wire):
    day: str
    lines: list[str] = Field(default_factory=list)


class Section(Wire):
    key: str
    title: str
    hint: str
    entries: list[Entry] = Field(default_factory=list)


class Memory(Wire):
    scope: str
    # The folder on disk, for "Show in Finder".
    path: str
    sections: list[Section]
    journal: list[JournalDay] = Field(default_factory=list)


class NewEntry(Wire):
    section: str
    text: str = Field(min_length=1, max_length=TEXT_LIMIT)
    pinned: bool = False
    source: Source = "user"


class ChangeEntry(Wire):
    text: str | None = Field(default=None, min_length=1, max_length=TEXT_LIMIT)
    pinned: bool | None = None
    section: str | None = None
