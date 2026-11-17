"""The shared agent contract, as Stage 2 reads it (see the stage2-command-center spec).

Stage 1 owns the real models under `polly_backend.agents`. When it merges, import them from
there and delete this file's duplicates. Field names are camelCase on purpose: they are the
JSON the web surfaces read.
"""

import time
from typing import Literal

from pydantic import BaseModel, Field

Role = Literal["chief", "lead", "member"]
State = Literal["idle", "working", "needs_you", "stuck", "offline"]


class Desk(BaseModel):
    level: int
    index: int


class Agent(BaseModel):
    id: str
    name: str
    # A character id from the web catalog. Empty: the web picks one from the agent id.
    appearance: str = ""
    harness: str = ""
    instructions: str = ""
    role: Role = "member"
    teamId: str | None = None
    desk: Desk
    state: State = "idle"
    currentTask: str = ""


class AgentCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    appearance: str = ""
    harness: str = ""
    instructions: str = ""
    role: Role = "member"
    teamId: str | None = None
    desk: Desk | None = None


class MessageIn(BaseModel):
    text: str = Field(min_length=1)


class Message(BaseModel):
    id: str
    agentId: str
    role: Literal["user", "agent"]
    text: str
    done: bool = True
    createdAt: float = Field(default_factory=time.time)


class ApprovalOption(BaseModel):
    id: str
    label: str
    kind: Literal["allow", "deny", "other"] = "other"


class Approval(BaseModel):
    """Something an agent is waiting on the user for. A `question` has no options and is
    answered with free text."""

    id: str
    agentId: str
    kind: Literal["approval", "question"] = "approval"
    title: str
    detail: str = ""
    options: list[ApprovalOption] = Field(default_factory=list)
    createdAt: float = Field(default_factory=time.time)


class Decision(BaseModel):
    # An option id of the approval (or "allow" / "deny"); "answer" for a question.
    decision: str
    text: str | None = None
