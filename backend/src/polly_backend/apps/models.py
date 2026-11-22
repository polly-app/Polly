"""Records of the connected-apps feature. Field names are camelCase because they travel as
JSON to the web page, like the team records."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, Field

AppState = Literal["not_linked", "linking", "linked", "error"]
# What a grant allows. Write includes read.
Level = Literal["read", "write"]
# What an action is. `ask` is always-ask: sending, deleting, and anything not recognised.
ActionClass = Literal["read", "write", "ask"]
Scope = Literal["project", "always"]
SubjectKind = Literal["agent", "team"]
# connect: the app is not linked. permit: no grant covers the call. confirm: an always-ask action.
AskKind = Literal["connect", "permit", "confirm"]


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def now() -> float:
    return time.time()


class App(BaseModel):
    slug: str
    name: str
    # What kind of app it is ("Mail", "Calendar"), for grouping a long list.
    group: str = ""
    state: AppState = "not_linked"
    # The linked account, when Composio names it.
    account: str | None = None
    # Why linking failed, in plain words.
    error: str | None = None
    # While linking: the sign-in page, and whether the backend opened it in the user's browser.
    linkUrl: str | None = None
    opened: bool = False


class Subject(BaseModel):
    """Who a grant is for: one agent, or a team (every member without a grant of their own)."""

    kind: SubjectKind
    id: str


class Grant(BaseModel):
    id: str = Field(default_factory=lambda: new_id("grant"))
    subject: Subject
    app: str
    level: Level
    scope: Scope = "always"
    createdAt: float = Field(default_factory=now)


class OnceUse(BaseModel):
    """An "allow once" answer. Kept in memory only, for the Access screen: it never allows a
    second call."""

    id: str = Field(default_factory=lambda: new_id("once"))
    agentId: str
    app: str
    action: str
    # What was allowed, in plain words ("Send email").
    summary: str = ""
    createdAt: float = Field(default_factory=now)
    # When the call ran. None: the answer came after the agent stopped waiting, so it is kept
    # for that agent's next identical call.
    usedAt: float | None = None


class NewGrant(BaseModel):
    subject: Subject
    app: str
    level: Level
    scope: Scope = "always"


class TeamDefault(BaseModel):
    app: str
    # None removes the team's default for the app.
    level: Level | None = None


class TeamDefaults(BaseModel):
    defaults: list[TeamDefault]


class GrantList(BaseModel):
    grants: list[Grant]
    once: list[OnceUse]


class AppsSettings(BaseModel):
    hasKey: bool
    # Where the key comes from: "env", "file", "fake" or None.
    source: str | None
    # True when the stand-in client is in use (`POLLY_APPS_FAKE=1`).
    fake: bool = False


class AppsSettingsUpdate(BaseModel):
    # Omitted: keep the stored key. Empty string: forget it.
    apiKey: str | None = None


class AskField(BaseModel):
    """One labelled part of what an action will do ("To", "Subject", "Message")."""

    label: str
    text: str


class AppAsk(BaseModel):
    """An app ask, with the structure the tablet shows. The plain approval (title, detail,
    options) is built from it by `asks.approval_wire`."""

    id: str = Field(default_factory=lambda: new_id("appask"))
    agentId: str
    agentName: str
    kind: AskKind
    app: str
    appName: str
    action: str
    actionName: str
    actionClass: ActionClass
    title: str
    detail: str = ""
    fields: list[AskField] = Field(default_factory=list)
    # Who "for this project" covers, for the option's hint ("everyone on Launch").
    projectName: str = ""
    # True once the user pressed "Connect now" on this ask.
    connecting: bool = False
    # Why the sign-in this ask started did not finish, if it did not.
    linkError: str | None = None
    ts: float = Field(default_factory=now)


class ToolCall(BaseModel):
    # The calling agent's session token (see `wiring.session_for`), never an agent id.
    session: str
    args: dict = Field(default_factory=dict)
    callId: str | None = None
