"""Records of the team feature. Field names are camelCase because they travel as JSON to the
web page and follow the shared agent contract (`teamId`, `currentTask`).

A team is a group chat: a Lead and members who talk in one shared chat, tag each other with
@Name, say what they did and what the next one should do. The Lead routes the work and reports
back to the Chief of Staff. A team has at most one routine, and shared spaces (one of them main)."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, Field

from ..attachments import FileRef
from ..schedules.models import Timing

MAX_MEMBERS = 6

Role = Literal["chief", "lead", "member"]
AgentState = Literal["idle", "working", "needs_you", "stuck", "offline"]
# quiet: nobody is working. working: someone is. needs_you: someone asked the user (@You).
# paused: the agents talked a long while without the user, so they wait for a word. stuck: an
# agent could not run.
TeamStatus = Literal["quiet", "working", "needs_you", "paused", "stuck"]
# message: someone said something. system: Polly says what happened (made, renamed, paused).
# routine: the team's routine came round. report: the Lead's report to the Chief of Staff.
PostKind = Literal["message", "system", "routine", "report"]
AppLevel = Literal["read", "write"]

# The user is not an agent: posts by the user, and mentions of the user, carry this id.
USER = "user"
# Polly itself, for system posts and the routine.
POLLY = "polly"
ROUTINE = "routine"


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def now() -> float:
    return time.time()


class Desk(BaseModel):
    level: int
    index: int


class AgentRecord(BaseModel):
    """The shared agent contract."""

    id: str
    name: str
    appearance: str = ""
    harness: str = "claude-code"
    instructions: str = ""
    role: Role = "member"
    title: str = ""
    teamId: str | None = None
    desk: Desk | None = None
    state: AgentState = "idle"
    currentTask: str = ""
    # Why the agent is stuck or offline, in words the user can act on.
    stateDetail: str = ""


class ProposedMember(BaseModel):
    name: str
    role: Literal["lead", "member"] = "member"
    # What the person is on the team, in two or three words: "Researcher", "Inbox".
    title: str = ""
    # What they do, in one short line, for the proposal card and the members list.
    about: str = ""
    harness: str = "claude-code"
    instructions: str = ""
    # Where the person works: "" for the HQ, or the id of a studio kind ("media-studio",
    # "ui-studio") whose tools the work needs. They sit on the team's floor in that studio's
    # tower. The Lead works in the HQ, unless every member works in the same studio: then the
    # Lead works there too.
    studio: str = ""
    # The connected apps recommended for them (slugs, as `apps/catalog.py`). Each one left on the
    # card is granted to them when the team is made.
    apps: list[str] = Field(default_factory=list)


class RoutineDraft(BaseModel):
    """One routine for the whole team: a message that comes into the team chat on a schedule,
    for the people it names (the Lead when it names nobody)."""

    name: str
    message: str
    timing: Timing
    # Names (or ids) of who acts on it. Empty: the Lead.
    who: list[str] = Field(default_factory=list)


class TeamRoutine(BaseModel):
    name: str
    message: str
    timing: Timing
    # Agent ids of who acts on it.
    who: list[str] = Field(default_factory=list)
    enabled: bool = True
    nextRunAt: float | None = None
    lastRunAt: float | None = None
    # A plain sentence for the timing: "Every weekday at 10:00".
    when: str = ""


class ProposalDraft(BaseModel):
    """What a caller may send. Only the goal is required; the drafter fills the rest."""

    goal: str
    name: str | None = None
    members: list[ProposedMember] | None = None
    # Only when the work really needs something done on a schedule.
    routine: RoutineDraft | None = None


class ProposalEdit(BaseModel):
    """A change on the card. `routine` sent as null removes it."""

    goal: str | None = None
    name: str | None = None
    members: list[ProposedMember] | None = None
    routine: RoutineDraft | None = None


class Proposal(BaseModel):
    id: str = Field(default_factory=lambda: new_id("proposal"))
    goal: str
    name: str
    members: list[ProposedMember]
    routine: RoutineDraft | None = None
    status: Literal["pending", "approved", "rejected"] = "pending"
    teamId: str | None = None
    createdAt: float = Field(default_factory=now)
    # The card in the Chief's chat that shows this proposal: whose chat, and which step.
    cardAgentId: str | None = None
    cardId: str | None = None


class TeamPerson(BaseModel):
    id: str
    name: str
    role: Literal["lead", "member"]
    title: str = ""
    about: str = ""
    # "" for the HQ, else the studio kind whose tower the person sits in (see ProposedMember).
    studio: str = ""
    apps: list[str] = Field(default_factory=list)


class Team(BaseModel):
    id: str = Field(default_factory=lambda: new_id("team"))
    name: str
    goal: str
    floor: int
    leadId: str
    memberIds: list[str]
    # The Lead first.
    people: list[TeamPerson]
    status: TeamStatus = "quiet"
    routine: TeamRoutine | None = None
    # The Lead's last report to the Chief of Staff, in short.
    summary: str = ""
    createdAt: float = Field(default_factory=now)
    # When the last post came, for ordering the list.
    lastAt: float = Field(default_factory=now)


class Post(BaseModel):
    """One message in a team's chat."""

    id: str = Field(default_factory=lambda: new_id("post"))
    teamId: str
    # An agent id, USER, POLLY or ROUTINE.
    fromId: str
    kind: PostKind = "message"
    text: str
    # Who the post tags: agent ids, and USER when it asks the user.
    mentions: list[str] = Field(default_factory=list)
    at: float = Field(default_factory=now)
    # Files the user attached (`GET /teams/{id}/files/{fileId}`).
    files: list[FileRef] = Field(default_factory=list)


class Snapshot(BaseModel):
    proposals: list[Proposal]
    teams: list[Team]
    posts: list[Post]


class ToolCall(BaseModel):
    agentId: str
    args: dict = Field(default_factory=dict)


class PostBody(BaseModel):
    # Empty only when files are attached.
    text: str = ""
    # Ids of files uploaded with `POST /teams/{id}/files`.
    files: list[str] = Field(default_factory=list)


class TeamEdit(BaseModel):
    name: str | None = None
    goal: str | None = None


class RoutineBody(BaseModel):
    name: str
    message: str
    timing: Timing
    who: list[str] = Field(default_factory=list)
    enabled: bool = True


class MemberBody(BaseModel):
    name: str


class RoutineToggle(BaseModel):
    enabled: bool
