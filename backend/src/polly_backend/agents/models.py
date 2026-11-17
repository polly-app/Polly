"""The shared contract as pydantic models. Field names are camelCase on the wire."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Role = Literal["chief", "lead", "member"]
AgentState = Literal["idle", "working", "needs_you", "stuck", "offline"]
ActivityKind = Literal["tool", "plan", "thought", "file"]
ActivityStatus = Literal["pending", "running", "done", "failed"]
Decision = Literal["allow", "deny"]


def now() -> float:
    return time.time()


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


class Wire(BaseModel):
    """Base of everything sent to or received from the app: snake_case here, camelCase there."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")

    def wire(self) -> dict:
        return self.model_dump(by_alias=True)


class Desk(Wire):
    # Floor level and the 0-based index of the desk on that floor. Office floors are 1 to 25;
    # 27 is the top-floor office, where the Chief of Staff sits.
    level: int = Field(ge=1, le=27)
    index: int = Field(ge=0)


class AgentRecord(Wire):
    id: str
    name: str
    appearance: str = ""
    harness: str
    instructions: str = ""
    role: Role = "member"
    team_id: str | None = None
    # Additive: the department a resident works in (its `teamId` is the same id).
    department_id: str | None = None
    desk: Desk
    state: AgentState = "idle"
    current_task: str = ""
    # Additive: why the agent is stuck or offline, in words the user can act on.
    state_detail: str = ""


class CreateAgent(Wire):
    name: str = Field(min_length=1, max_length=60)
    # Empty: the default harness (see `harnesses.default_id`).
    harness: str = ""
    appearance: str = ""
    instructions: str = Field(default="", max_length=20000)
    role: Role = "member"
    team_id: str | None = None
    department_id: str | None = None
    desk: Desk | None = None


class UpdateAgent(Wire):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    appearance: str | None = None
    instructions: str | None = Field(default=None, max_length=20000)
    role: Role | None = None
    team_id: str | None = None
    desk: Desk | None = None


class SendMessage(Wire):
    text: str = Field(min_length=1, max_length=100000)


class Message(Wire):
    id: str
    role: Literal["user", "agent"]
    text: str
    streaming: bool = False
    ts: float = Field(default_factory=now)


class Activity(Wire):
    id: str
    kind: ActivityKind
    title: str
    status: ActivityStatus = "running"
    detail: str = ""
    files: list[str] = Field(default_factory=list)
    ts: float = Field(default_factory=now)


class ApprovalOption(Wire):
    id: str
    label: str
    # ACP's option kinds: allow_once, allow_always, reject_once, reject_always.
    kind: str


class Approval(Wire):
    id: str
    agent_id: str
    title: str
    detail: str = ""
    options: list[ApprovalOption] = Field(default_factory=list)
    ts: float = Field(default_factory=now)


class Decide(Wire):
    # "allow" or "deny"; or, additively, the id of one of the approval's own options.
    decision: str
    option_id: str | None = None
    # Free text for stages that resolve their own kinds of approval (a team sign-off's note).
    text: str | None = None


class Transcript(Wire):
    messages: list[Message] = Field(default_factory=list)
    activities: list[Activity] = Field(default_factory=list)
    files: list[str] = Field(default_factory=list)
    approvals: list[Approval] = Field(default_factory=list)
