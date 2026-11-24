"""Records of the team feature. Field names are camelCase because they travel as JSON to the
web page and follow the shared agent contract (`teamId`, `currentTask`)."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, Field

MAX_MEMBERS = 6

Role = Literal["chief", "lead", "member"]
AgentState = Literal["idle", "working", "needs_you", "stuck", "offline"]
TeamStatus = Literal["working", "needs_you", "stuck", "delivered", "kept"]
TaskStatus = Literal["todo", "doing", "blocked", "done"]
MessageKind = Literal[
    "goal", "message", "assignment", "result", "direct_notice", "nudge", "signoff"
]

# The user is not an agent: messages from or to the user carry this id.
USER = "user"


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
    teamId: str | None = None
    desk: Desk | None = None
    state: AgentState = "idle"
    currentTask: str = ""
    # Why the agent is stuck or offline, in words the user can act on.
    stateDetail: str = ""


class ProposedMember(BaseModel):
    name: str
    role: Literal["lead", "member"] = "member"
    # What the person does on the team, for example "Researcher".
    title: str = ""
    harness: str = "claude-code"
    instructions: str = ""
    # Where the person works: "" for the HQ, or the id of a studio kind ("media-studio",
    # "ui-studio") whose tools the work needs. They sit on the team's floor in that studio's
    # tower. The Lead works in the HQ, unless every member works in the same studio: then the
    # Lead works there too.
    studio: str = ""


class ProposalDraft(BaseModel):
    """What a caller may send. Only the goal is required; the drafter fills the rest."""

    goal: str
    name: str | None = None
    members: list[ProposedMember] | None = None
    deliverables: list[str] | None = None
    signoffs: list[str] | None = None


class ProposalEdit(BaseModel):
    goal: str | None = None
    name: str | None = None
    members: list[ProposedMember] | None = None
    deliverables: list[str] | None = None
    signoffs: list[str] | None = None


class Proposal(BaseModel):
    id: str = Field(default_factory=lambda: new_id("proposal"))
    goal: str
    name: str
    members: list[ProposedMember]
    deliverables: list[str]
    signoffs: list[str]
    status: Literal["pending", "approved", "rejected"] = "pending"
    teamId: str | None = None
    createdAt: float = Field(default_factory=now)


class TeamPerson(BaseModel):
    id: str
    name: str
    role: Literal["lead", "member"]
    title: str = ""
    # "" for the HQ, else the studio kind whose tower the person sits in (see ProposedMember).
    studio: str = ""


class Team(BaseModel):
    id: str = Field(default_factory=lambda: new_id("team"))
    name: str
    goal: str
    floor: int
    leadId: str
    memberIds: list[str]
    people: list[TeamPerson]
    deliverables: list[str]
    signoffs: list[str]
    status: TeamStatus = "working"
    # Goals so far: 1 for the first, 2 after a follow-up. Tasks belong to a round.
    round: int = 1
    summary: str = ""
    result: str = ""
    createdAt: float = Field(default_factory=now)


class Task(BaseModel):
    id: str = Field(default_factory=lambda: new_id("task"))
    teamId: str
    round: int = 1
    title: str
    detail: str = ""
    ownerId: str
    status: TaskStatus = "todo"
    note: str = ""
    result: str = ""
    updatedAt: float = Field(default_factory=now)


class TeamMessage(BaseModel):
    id: str = Field(default_factory=lambda: new_id("msg"))
    teamId: str
    fromId: str
    toId: str
    kind: MessageKind = "message"
    text: str
    at: float = Field(default_factory=now)


class Signoff(BaseModel):
    """A question for the user. Sent as the contract's `approval.requested`."""

    id: str = Field(default_factory=lambda: new_id("signoff"))
    teamId: str
    agentId: str
    title: str
    detail: str = ""
    decision: str | None = None
    ts: float = Field(default_factory=now)


class Snapshot(BaseModel):
    proposals: list[Proposal]
    teams: list[Team]
    tasks: list[Task]
    messages: list[TeamMessage]
    signoffs: list[Signoff]


class ToolCall(BaseModel):
    agentId: str
    args: dict = Field(default_factory=dict)


class GoalBody(BaseModel):
    goal: str


class DecisionBody(BaseModel):
    decision: str
    note: str = ""


class MessageBody(BaseModel):
    text: str
