"""A shared agent's package, and the records of share links. Field names are camelCase on the
wire, like the agent records.

The package is all another office gets: the agent's look, what it is and how it works, its
instructions, its starter questions, the apps it uses (by name: never a sign-in), its schedules
and its skills. Never its memory, chats, files, folder, Vault items or app sign-ins. A package that
comes in is read with these same limits, so a link cannot bring in more than Polly would send."""

import re
from typing import Literal

from pydantic import Field, field_validator

from ..agents.models import AgentProfile, Banner, Wire
from ..marketplace.models import Hired
from ..schedules.models import MESSAGE_LIMIT, NAME_LIMIT
from ..skills.models import BODY_LIMIT, DESCRIPTION_LIMIT, valid_name

FORMAT = "polly-agent"
VERSION = 1
APPS_LIMIT = 20
SCHEDULES_LIMIT = 10
SKILLS_LIMIT = 20
SKILL_FILES_LIMIT = 30
SKILL_FILE_CHARS = 100_000

_APP = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")
_LOOK = re.compile(r"^[A-Za-z0-9_.-]{0,80}$")
_PATH = re.compile(r"^(?!/)(?!.*(^|/)\.\.?(/|$))[A-Za-z0-9 _.@+-]+(/[A-Za-z0-9 _.@+-]+){0,5}$")


class SharedAgentPart(Wire):
    name: str = Field(min_length=1, max_length=60)
    title: str = Field(default="", max_length=60)
    look: str = Field(default="", max_length=80)
    banner: Banner = Field(default_factory=Banner)
    profile: AgentProfile = Field(default_factory=AgentProfile)
    instructions: str = Field(default="", max_length=20000)
    starters: list[str] = Field(default_factory=list, max_length=6)
    # Whether it may use a cloud computer of its own. The user's browser and desktop are never
    # shared: an added agent starts with them off.
    cloud: bool = True
    harness_hint: Literal["any", "code"] = "any"

    @field_validator("look")
    @classmethod
    def _look(cls, v: str) -> str:
        return v if _LOOK.match(v) else ""

    @field_validator("starters")
    @classmethod
    def _starters(cls, v: list[str]) -> list[str]:
        return [s.strip()[:300] for s in v if s.strip()]


class SharedApp(Wire):
    app: str
    level: Literal["read", "write"] = "read"
    why: str = Field(default="", max_length=300)

    @field_validator("app")
    @classmethod
    def _app(cls, v: str) -> str:
        if not _APP.match(v):
            raise ValueError("not an app name")
        return v


class SharedSchedule(Wire):
    name: str = Field(min_length=1, max_length=NAME_LIMIT)
    message: str = Field(min_length=1, max_length=MESSAGE_LIMIT)
    timing: dict


class SharedSkill(Wire):
    name: str
    description: str = Field(min_length=1, max_length=DESCRIPTION_LIMIT)
    body: str = Field(default="", max_length=BODY_LIMIT)
    # Its text files beside SKILL.md, by path in its folder.
    files: dict[str, str] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not valid_name(v):
            raise ValueError("not a skill name")
        return v

    @field_validator("files")
    @classmethod
    def _files(cls, v: dict[str, str]) -> dict[str, str]:
        if len(v) > SKILL_FILES_LIMIT:
            raise ValueError("too many files")
        for path, text in v.items():
            if not _PATH.match(path) or path == "SKILL.md" or len(text) > SKILL_FILE_CHARS:
                raise ValueError(f"not a skill file: {path!r}")
        return v


class Package(Wire):
    format: Literal["polly-agent"] = FORMAT
    version: Literal[1] = VERSION
    shared_at: float = 0.0
    agent: SharedAgentPart
    apps: list[SharedApp] = Field(default_factory=list, max_length=APPS_LIMIT)
    schedules: list[SharedSchedule] = Field(default_factory=list, max_length=SCHEDULES_LIMIT)
    skills: list[SharedSkill] = Field(default_factory=list, max_length=SKILLS_LIMIT)


class ShareLink(Wire):
    """A link this office made, kept beside the data: the key lets it change or turn off the
    link and never leaves this computer."""

    agent_id: str
    id: str
    link: str
    key: str
    created_at: float
    updated_at: float
    # The skills chosen to go with it; None: every skill the agent has.
    skills: list[str] | None = None
    # The character the office shows it as, when it has none of its own set.
    look: str = ""


class SkillChoice(Wire):
    name: str
    description: str
    # On for every agent in the office (it may be the office's, not this agent's).
    everyone: bool = False
    files: int = 0


class ShareState(Wire):
    """An agent's share sheet: its link, if any, and what a link carries now."""

    link: str | None = None
    created_at: float = 0.0
    updated_at: float = 0.0
    package: Package
    skills: list[SkillChoice] = Field(default_factory=list)
    chosen: list[str] = Field(default_factory=list)
    # What stays out, in words ("scripts/x.bin in pdf-forms is not a text file").
    left_out: list[str] = Field(default_factory=list)


class ShareBody(Wire):
    # The skills to send with it; None: every skill the agent has.
    skills: list[str] | None = None
    # The character the office shows it as (picked by the page when it has no look of its own).
    look: str | None = Field(default=None, max_length=80)


class OpenLink(Wire):
    link: str = Field(min_length=1, max_length=500)


class OpenedSkill(Wire):
    name: str
    description: str
    files: int = 0
    # A skill of that name is already in the office (the same one, or another).
    taken: bool = False


class OpenedShare(Wire):
    """A link, opened: what the agent comes with, for the review before adding it."""

    id: str
    link: str
    created_at: float = 0.0
    updated_at: float = 0.0
    # As a marketplace template, for the same review sheet.
    template: dict
    instructions: str = ""
    skills: list[OpenedSkill] = Field(default_factory=list)
    # Schedules whose timing this Polly cannot read; they are left out.
    dropped_schedules: int = 0


class AddShared(Wire):
    link: str = Field(min_length=1, max_length=500)
    name: str | None = Field(default=None, min_length=1, max_length=60)
    # The skills to add with it (by name); None: all of them.
    skills: list[str] | None = None


class AddedShared(Hired):
    # The skills given to the new agent, by their names here.
    skills: list[str] = Field(default_factory=list)
