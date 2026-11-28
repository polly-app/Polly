"""The shared contract as pydantic models. Field names are camelCase on the wire."""

import time
import uuid
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from ..attachments import FileRef

Role = Literal["chief", "lead", "member"]
# "companion": the notch companion's hidden brain (`companion/brain.py`). A normal agent in the
# engine that never shows in the staff list, the snapshot or the office's events.
Kind = Literal["staff", "companion"]
AgentState = Literal["idle", "working", "needs_you", "stuck", "offline"]
# `card`: something the agent put in the chat with the `polly-ui` tools (a table, a chart, a choice).
ActivityKind = Literal["tool", "plan", "thought", "file", "card", "call"]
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
    # Floor level and the 0-based index of the desk on that floor. Office floors are 1 and up,
    # past the named floors 26, 27 and 28 (see `floors.py`); 27 is the top-floor office, where
    # the Chief of Staff sits.
    level: int = Field(ge=1)
    index: int = Field(ge=0)


class Helper(Wire):
    """A colleague the agent goes to: by title ("QA Engineer") or name, and for what."""

    who: str = Field(min_length=1, max_length=80)
    when: str = Field(default="", max_length=300)


class AgentProfile(Wire):
    """What the agent is and how it works, in parts the user edits one by one. Turned into the
    session preamble with the free `instructions`."""

    summary: str = Field(default="", max_length=400)
    how_it_works: list[str] = Field(default_factory=list, max_length=30)
    always: list[str] = Field(default_factory=list, max_length=30)
    never: list[str] = Field(default_factory=list, max_length=30)
    helpers: list[Helper] = Field(default_factory=list, max_length=20)
    # When it goes to the user rather than a colleague.
    ask_user: str = Field(default="", max_length=600)


BrowserUse = Literal["off", "ask"]


class ComputerAccess(Wire):
    """What the agent may drive: its own cloud computer, and the user's browser and desktop
    (only ever after asking)."""

    cloud: bool = True
    browser: BrowserUse = "off"
    desktop: BrowserUse = "off"


BannerColor = Literal["purple", "lilac", "blue", "lime", "yellow", "pink", "orange", "teal"]
BannerPattern = Literal["dither", "grid", "waves", "rings", "stripes"]


class Banner(Wire):
    """The agent's colour and the animated pattern on its banner and chat header."""

    color: BannerColor = "blue"
    pattern: BannerPattern = "dither"


# The parts of a profile a template sets; `edited` names the ones the user changed.
PROFILE_PARTS = (
    "title",
    "summary",
    "howItWorks",
    "always",
    "never",
    "helpers",
    "askUser",
    "starters",
)


class AgentRecord(Wire):
    id: str
    name: str
    appearance: str = ""
    harness: str
    instructions: str = ""
    role: Role = "member"
    # Additive: "companion" for the notch companion's hidden brain. Never set through the API.
    kind: Kind = "staff"
    team_id: str | None = None
    # Additive: the department a resident works in (its `teamId` is the same id).
    department_id: str | None = None
    desk: Desk
    state: AgentState = "idle"
    current_task: str = ""
    # Additive: why the agent is stuck or offline, in words the user can act on.
    state_detail: str = ""
    # Additive: the user's choices among the harness's session options (model, reasoning level,
    # mode...), by option id. Applied whenever a session starts; cleared when the harness changes.
    options: dict[str, str | bool] = Field(default_factory=dict)
    # Additive: the folder the user chose for the agent to work in, or "" for its own folder
    # (a folder of its own in Polly's data folder).
    folder: str = ""
    # Additive, live (not saved): the folder the agent works in now, whichever it is.
    work_folder: str = ""
    # Additive, live (not saved): when the last message in its chat was written (epoch seconds),
    # 0 for none. Clients put the people talked to most recently first.
    last_chat_at: float = 0.0
    # Additive: what it is ("QA Engineer"), how it works, and its first-message ideas.
    title: str = ""
    profile: AgentProfile = Field(default_factory=AgentProfile)
    starters: list[str] = Field(default_factory=list)
    access: ComputerAccess = Field(default_factory=ComputerAccess)
    banner: Banner = Field(default_factory=Banner)
    # Additive: the marketplace template it was hired from ("" for none), that template's version
    # then, and the profile parts the user has changed since (`PROFILE_PARTS`).
    template_id: str = ""
    template_version: int = 0
    edited: list[str] = Field(default_factory=list)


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
    # A folder to work in; "" for a folder of its own; left out for the default in Settings.
    folder: str | None = None
    title: str = Field(default="", max_length=60)
    profile: AgentProfile | None = None
    starters: list[str] = Field(default_factory=list, max_length=6)
    access: ComputerAccess | None = None
    banner: Banner | None = None
    template_id: str = ""
    template_version: int = 0


class UpdateAgent(Wire):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    # A new harness starts a new session; the conversation stays, the option choices are cleared.
    harness: str | None = None
    appearance: str | None = None
    instructions: str | None = Field(default=None, max_length=20000)
    role: Role | None = None
    team_id: str | None = None
    desk: Desk | None = None
    # A new folder ("" for the agent's own) starts a new session there; the conversation stays.
    folder: str | None = None
    title: str | None = Field(default=None, max_length=60)
    profile: AgentProfile | None = None
    starters: list[str] | None = Field(default=None, max_length=6)
    access: ComputerAccess | None = None
    banner: Banner | None = None
    template_id: str | None = None
    template_version: int | None = None
    edited: list[str] | None = None


class FolderSettings(Wire):
    """Where new agents work, and the folders chosen lately (newest first)."""

    default_folder: str = ""
    recent_folders: list[str] = Field(default_factory=list)


class SetDefaultFolder(Wire):
    default_folder: str = ""


class ConfigChoice(Wire):
    value: str
    name: str
    description: str = ""
    # The harness's own grouping of choices ("Anthropic", "OpenAI"), when it has one.
    group: str = ""


class ConfigOption(Wire):
    """One of a session's settings, as the harness offers it over ACP: a model, a reasoning level,
    a mode. `category` is ACP's hint (`model`, `thought_level`, `mode`, `model_config` or other)."""

    id: str
    name: str
    description: str = ""
    category: str = ""
    kind: Literal["select", "boolean"] = "select"
    value: str | bool
    choices: list[ConfigChoice] = Field(default_factory=list)


class AgentOptions(Wire):
    """What `GET /agents/{id}/options` answers: the harness and its options for this agent."""

    harness: str
    # None: not known yet (no session has started since the backend did, and none was asked for).
    options: list[ConfigOption] | None


class SetOption(Wire):
    value: str | bool


class SendMessage(Wire):
    # Empty only when files are attached.
    text: str = Field(default="", max_length=100000)
    # Ids of files uploaded with `POST /agents/{id}/files` (`attachments.FileRef.id`).
    files: list[str] = Field(default_factory=list)


class ImageRef(Wire):
    """An image the agent showed, saved under the backend's data folder and served by
    `GET /agents/{id}/images/{name}`; never sent inline."""

    name: str
    mime: str


class Message(Wire):
    id: str
    role: Literal["user", "agent"]
    text: str
    streaming: bool = False
    ts: float = Field(default_factory=now)
    images: list[ImageRef] = Field(default_factory=list)
    # Files the user attached (`GET /agents/{id}/files/{fileId}`).
    files: list[FileRef] = Field(default_factory=list)
    # Additive: how a user message came in, when not typed: "voice" (passed on by the voice).
    via: str = ""


class FileDiff(Wire):
    """One file an edit step changed. `old` is None for a new file. Both sides are clipped
    (`truncated`)."""

    path: str
    old: str | None = None
    new: str = ""
    truncated: bool = False


class Location(Wire):
    path: str
    line: int | None = None


class PlanEntry(Wire):
    content: str
    # ACP's plan entry status and priority.
    status: str = "pending"
    priority: str = "medium"


class CallLine(Wire):
    """One line of a voice call, kept under the call's end entry: what the boss said or what the
    voice said. Text only, cut short."""

    role: Literal["you", "agent"]
    text: str
    ts: float = Field(default_factory=now)


class Activity(Wire):
    id: str
    kind: ActivityKind
    title: str
    status: ActivityStatus = "running"
    # The step as plain text, for readers that draw no structure (and older clients).
    detail: str = ""
    files: list[str] = Field(default_factory=list)
    ts: float = Field(default_factory=now)
    # Additive: what kind of tool a `tool` step is, as the harness says over ACP (read, edit,
    # delete, move, search, execute, think, fetch, switch_mode, other), or "".
    tool: str = ""
    # Additive, structured: what the chat draws when it can.
    diffs: list[FileDiff] = Field(default_factory=list)
    # A shell step: the command and what it printed (`truncated` when the output was cut).
    command: str = ""
    output: str = ""
    truncated: bool = False
    locations: list[Location] = Field(default_factory=list)
    # The tool's raw input as JSON, clipped; None when the harness sent none.
    input: Any = None
    # A plan's entries.
    entries: list[PlanEntry] = Field(default_factory=list)
    # A `card` step: what to draw (`polly_backend.ui.cards`).
    card: dict[str, Any] | None = None
    # A `call` entry (voice mode): `title` is "started" or "ended"; the end one has the call's
    # length and its lines.
    minutes: int | None = None
    lines: list[CallLine] = Field(default_factory=list)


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
    # What the harness said the tool call is, as structured fields (ACP `kind`, and the tool's
    # own name from `_meta` when it gives one). Only the hidden agents' approver reads them; they
    # are never sent or saved.
    tool_kind: str | None = Field(default=None, exclude=True)
    tool_name: str = Field(default="", exclude=True)


class Decide(Wire):
    # "allow" or "deny"; or, additively, the id of one of the approval's own options.
    decision: str
    option_id: str | None = None
    # Free text for stages that resolve their own kinds of approval (a team sign-off's note).
    text: str | None = None
    # Additive: who answered, when not a click: "voice".
    by: str | None = None


class Transcript(Wire):
    messages: list[Message] = Field(default_factory=list)
    activities: list[Activity] = Field(default_factory=list)
    files: list[str] = Field(default_factory=list)
    approvals: list[Approval] = Field(default_factory=list)
