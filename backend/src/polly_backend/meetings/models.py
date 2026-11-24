"""Meeting records. Field names are camelCase on the wire, like the agent records.

A meeting's id is the office room's meeting id (16 hex characters), so the host's page and the
backend name the same meeting. The record is the host's: brief, what the host attached, the chat,
the asks and answers, the boards and the notes draft. Guests never reach it."""

import re
from typing import Literal

from pydantic import Field, field_validator

from ..agents.models import Wire, new_id, now

MEETING_ID = re.compile(r"^[0-9a-f]{16}$")
PEOPLE_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")

TITLE_LIMIT = 80
GOAL_LIMIT = 600
AGENDA_ITEMS = 12
AGENDA_ITEM_LIMIT = 120
CHAT_LIMIT = 1000
NAME_LIMIT = 40
ATTACHMENTS = 24
# Kept in the record (the office room keeps the last 200 for people who join).
CHAT_KEPT = 500
ASKS_KEPT = 200
BOARD_LIMIT = 200_000
NOTES_LIMIT = 100_000
SCREENS = 4
# meeting-notes
CAPTION_LIMIT = 500
CAPTIONS_KEPT = 5000
# The last ~10 minutes of captions reach the agent's meeting_context().
RECENT_SECONDS = 600
RECENT_LINES = 80
# A spoken segment (16 kHz 16-bit mono, 15 s) and a screen still, base64 in JSON.
SEGMENT_BYTES = 16_000 * 2 * 15
STILL_BYTES = 1_000_000

AttachmentKind = Literal["space", "memory", "files", "app"]
AskPolicy = Literal["everyone", "host"]
AskState = Literal["queued", "working", "answered", "failed"]


class Attachment(Wire):
    id: str = Field(default_factory=lambda: new_id("att"))
    kind: AttachmentKind
    ref: str
    label: str = ""
    # A second line for the list: a space's keeper, a folder's place.
    detail: str = ""


class ChatLine(Wire):
    # A presence id, or the agent's id for its answers.
    from_: str = Field(alias="from")
    name: str
    text: str
    at: float = Field(default_factory=now)
    # The ask this line is, when it is one.
    ask_id: str | None = None
    # Said out loud (meeting-agent-voice): a person's spoken question or the agent's spoken answer.
    voice: bool = False


class Ask(Wire):
    id: str = Field(default_factory=lambda: new_id("ask"))
    from_: str = Field(alias="from")
    name: str
    text: str
    at: float = Field(default_factory=now)
    answer: str = ""
    answered_at: float | None = None
    state: AskState = "queued"


class Board(Wire):
    screen: int
    board_id: str
    title: str
    # The template it uses (`boards.KINDS`), or None for free HTML.
    kind: str | None = None
    bytes: int = 0
    at: float = Field(default_factory=now)


class Person(Wire):
    id: str
    name: str


class Caption(Wire):
    """One line of speech (meeting-notes): who spoke, the words, when."""

    speaker: str
    name: str
    text: str
    at: float = Field(default_factory=now)


class ActionItem(Wire):
    n: int
    owner: str = ""
    text: str
    due: str = ""
    done: bool = False
    # Made into a task for one of the host's agents (after the host's OK).
    task_agent_id: str | None = None
    task_agent_name: str = ""
    task_at: float | None = None


NotesSource = Literal["agent", "draft", "record"]


class Notes(Wire):
    markdown: str
    space_id: str | None = None
    at: float = Field(default_factory=now)
    # Who wrote them: the agent at the end, its running draft, or the record alone.
    source: NotesSource = "agent"
    by: str = ""
    summary: str = ""
    decisions: list[str] = Field(default_factory=list)
    actions: list[ActionItem] = Field(default_factory=list)


class MeetingRecord(Wire):
    id: str
    title: str = ""
    goal: str = ""
    agenda: list[str] = Field(default_factory=list)
    agent_id: str | None = None
    agent_name: str = ""
    allow_changes: bool = False
    ask_policy: AskPolicy = "everyone"
    attachments: list[Attachment] = Field(default_factory=list)
    chat: list[ChatLine] = Field(default_factory=list)
    asks: list[Ask] = Field(default_factory=list)
    # What each screen shows now: at most one board per screen.
    boards: list[Board] = Field(default_factory=list)
    notes_draft: str = ""
    people: list[Person] = Field(default_factory=list)
    host_id: str = ""
    # What each screen shows, in words.
    screens: list[str] = Field(default_factory=lambda: ["Empty"] * SCREENS)
    started_at: float = Field(default_factory=now)
    ended_at: float | None = None
    # meeting-notes: everyone who was present at some point, the captions, every board put up,
    # whether an agent was ever brought in, and the notes.
    came: list[Person] = Field(default_factory=list)
    transcript: list[Caption] = Field(default_factory=list)
    board_log: list[Board] = Field(default_factory=list)
    had_agent: bool = False
    notes: Notes | None = None

    def summary(self) -> dict:
        return {
            "id": self.id,
            "title": self.title,
            "startedAt": self.started_at,
            "endedAt": self.ended_at,
            "agentId": self.agent_id,
            "agentName": self.agent_name,
            "people": [p.name for p in self.came],
            "notesSpaceId": self.notes.space_id if self.notes else None,
            "summary": self.notes.summary[:280] if self.notes else "",
            "actions": len(self.notes.actions) if self.notes else 0,
            "decisions": len(self.notes.decisions) if self.notes else 0,
            "captions": len(self.transcript),
        }


# --- Request bodies ----------------------------------------------------------------------------


def _clean(text: str, limit: int) -> str:
    one = " ".join(text.split())
    return one[:limit].strip()


class NewMeeting(Wire):
    id: str
    title: str = Field(default="", max_length=400)

    @field_validator("id")
    @classmethod
    def _id(cls, v: str) -> str:
        if not MEETING_ID.match(v):
            raise ValueError("A meeting id is 16 hex characters.")
        return v


class BriefBody(Wire):
    title: str | None = Field(default=None, max_length=400)
    goal: str | None = Field(default=None, max_length=4000)
    agenda: list[str] | None = Field(default=None, max_length=AGENDA_ITEMS)


class AttachBody(Wire):
    kind: AttachmentKind
    ref: str = Field(min_length=1, max_length=1000)
    label: str | None = Field(default=None, max_length=120)


class BringBody(Wire):
    agent_id: str = Field(min_length=1, max_length=80)


class SettingsBody(Wire):
    allow_changes: bool | None = None
    ask_policy: AskPolicy | None = None


class RoomBody(Wire):
    people: list[Person] = Field(default_factory=list, max_length=16)
    screens: list[str] = Field(default_factory=list, max_length=SCREENS)
    host_id: str = ""


class SayBody(Wire):
    """A person's chat line or ask: their presence id, name and words."""

    from_: str = Field(alias="from", min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=CHAT_LIMIT)


class CaptionBody(Wire):
    """A caption line the room passed back to the host's page."""

    speaker: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=CAPTION_LIMIT * 2)
    # Milliseconds, as on the page and in the room.
    at: float


class HearBody(Wire):
    """A spoken segment of one person's mic, 16 kHz 16-bit mono PCM in base64."""

    speaker: str = Field(min_length=1, max_length=40)
    name: str = Field(default="", max_length=200)
    pcm: str = Field(min_length=1, max_length=(SEGMENT_BYTES * 4) // 3 + 8)
    rate: int = 16_000


class TaskBody(Wire):
    agent_id: str = Field(min_length=1, max_length=80)


class StillBody(Wire):
    """One still of a shared screen, a JPEG in base64."""

    screen: int = Field(ge=1, le=SCREENS)
    image: str = Field(min_length=1, max_length=(STILL_BYTES * 4) // 3 + 8)
    mime: Literal["image/jpeg", "image/png"] = "image/jpeg"
    # What the screen shows, in words ("Theo's shared screen").
    shows: str = Field(default="", max_length=200)
    from_: str = Field(default="", alias="from", max_length=40)
    name: str = Field(default="", max_length=200)


class ToolCall(Wire):
    meeting_id: str
    agent_id: str
    args: dict = Field(default_factory=dict)

