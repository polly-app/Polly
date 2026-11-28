"""Records of the marketplace: the ready-made agents Polly offers, and what hiring one takes.
Field names are camelCase on the wire, like the agent records."""

from typing import Literal

from pydantic import Field

from ..agents.models import AgentProfile, AgentRecord, BannerPattern, ComputerAccess, Wire

Group = Literal["work", "life"]
Level = Literal["read", "write"]
# Brand accents the web knows (`brand.ts`), for a card's tint.
Accent = Literal["purple", "lilac", "blue", "lime", "yellow", "pink", "orange", "teal"]


class TemplateApp(Wire):
    """An app the agent is set up to use: its Composio slug, the level, and why."""

    app: str
    level: Level
    why: str


class TemplateSchedule(Wire):
    """A message sent to the agent at set times (see `schedules/`). `timing` is the schedules
    area's `Timing` as a dict, so the two areas only share the wire shape."""

    name: str
    message: str
    timing: dict
    # Ticked in the hire sheet at first.
    on: bool = True


class StudioSeat(Wire):
    """For an agent that works inside a studio building, with that studio's tools."""

    kind: Literal["ui-studio", "media-studio"]
    title: str
    tools: list[str] = Field(default_factory=list)


class Template(Wire):
    id: str
    version: int = 1
    group: Group
    category: str
    name: str
    title: str
    look: str
    accent: Accent = "blue"
    pattern: BannerPattern = "dither"
    profile: AgentProfile
    apps: list[TemplateApp] = Field(default_factory=list)
    computer: ComputerAccess = Field(default_factory=ComputerAccess)
    starters: list[str] = Field(default_factory=list)
    schedules: list[TemplateSchedule] = Field(default_factory=list)
    # "code": prefers a harness that edits code and runs commands (Claude Code, Codex...).
    harness_hint: Literal["any", "code"] = "any"
    # True when the agent works on a folder of the user's (a code repository).
    wants_folder: bool = False
    studio: StudioSeat | None = None
    # One line on where the agent sits, for the hire sheet ("Works in the UI Studio").
    where: str = "Works in the HQ"


class Category(Wire):
    id: str
    name: str
    group: Group


class Catalog(Wire):
    templates: list[Template]
    categories: list[Category]


class Hire(Wire):
    """What the user chose in the hire sheet. Anything left out takes the template's default."""

    name: str | None = Field(default=None, min_length=1, max_length=60)
    look: str | None = None
    harness: str | None = None
    folder: str | None = None
    # The apps ticked (slugs). None: every app the template lists.
    apps: list[str] | None = None
    # The schedules to add, on (by position in the template). None: all of them, the ones marked
    # `on` running and the rest paused.
    schedules: list[int] | None = None
    # Free instructions for the new agent (an agent shared with a link brings its own).
    instructions: str | None = Field(default=None, max_length=20000)


class Hired(Wire):
    agent: AgentRecord
    # Apps granted that are not linked yet: the agent asks to connect them on first use.
    to_link: list[str] = Field(default_factory=list)
    schedules: int = 0
