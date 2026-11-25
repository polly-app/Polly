"""Space records. Field names are camelCase on the wire, like the agent records.

A space is kept by an owner: an agent (`kind: agent`), or a team or a department (`kind: group`).
An owner may keep several, one per purpose; one of them is its main space, the one the office
screens and the chat show for it. Spaces made before an owner could keep several have the owner's
id as their own id; newer ones are `<owner id>-<6 hex>`."""

from typing import Any, Literal

from pydantic import Field

from ..agents.models import Wire, now

SpaceKind = Literal["agent", "group"]

# What one space may hold, and what is kept of its past.
HTML_LIMIT = 300_000
TITLE_LIMIT = 80
NOTE_LIMIT = 200
STATE_LIMIT = 64_000
EDITS_LIMIT = 40
SUMMARY_LIMIT = 160
HIGHLIGHT_LIMIT = 40
HIGHLIGHTS = 4
VERSIONS_KEPT = 20
HISTORY_KEPT = 30
SPACES_PER_OWNER = 12


class Highlight(Wire):
    """A number that matters, marked in the page with `data-stat`: shown on the office screens."""

    label: str
    value: str


class SpaceChange(Wire):
    version: int
    at: float = Field(default_factory=now)
    # The agent that made the change ("" for Polly itself).
    by: str = ""
    note: str = ""


class SpaceMeta(Wire):
    id: str
    kind: SpaceKind
    owner_id: str
    # The owner's main space: exactly one of an owner's spaces, the first it made unless the user
    # picked another.
    main: bool = False
    title: str = ""
    summary: str = ""
    highlights: list[Highlight] = Field(default_factory=list)
    version: int = 0
    created_at: float = Field(default_factory=now)
    updated_at: float = Field(default_factory=now)
    updated_by: str = ""
    # Characters of HTML.
    size: int = 0
    # Newest first.
    history: list[SpaceChange] = Field(default_factory=list)


class Space(SpaceMeta):
    html: str = ""
    # What the user typed, ticked or picked in the page (`Polly.state`).
    state: dict[str, Any] = Field(default_factory=dict)


class Edit(Wire):
    find: str = Field(min_length=1)
    replace: str = ""


class SpacePatch(Wire):
    """A change the user makes to a space from the tablet: a new title, or making it the main one."""

    title: str | None = None
    main: bool | None = None


class StateBody(Wire):
    state: dict[str, Any]


class ScreenChoice(Wire):
    """A space screen's choice: a space id, "" for nothing, or None for automatic."""

    space_id: str | None = None


class ToolCall(Wire):
    agent_id: str
    args: dict = Field(default_factory=dict)
