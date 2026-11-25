"""Records of the department kit. Field names are camelCase because they travel as JSON to the
web page, like the team and app records.

A department kind is config (`DepartmentKind`, one file per kind in `kinds/`). A department is a
kind placed on a plot. A job asks a department for some results; each result is an item on the
department's canvas, reviewed by the user."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, Field, field_validator

# --- Config -------------------------------------------------------------------------------------

# The building looks the kit can draw. A new kind picks one; a new look is web work, not a kind.
Look = Literal["studio", "workshop"]
# Brand token names the web knows (`brand.ts`). The web maps a name to a colour per theme.
Accent = Literal["purple", "lilac", "blue", "lime", "yellow"]
# What a result is. A plain picture is a poster with one frame; the old "image" reads as "poster".
# A design is a file of screens on the UI Studio's design canvas (`design/`). "audio" (a piece of
# sound on its own) and "game" are no longer made: they stay readable so results saved before
# still load, but no job, composition or new version may be of them.
ItemKind = Literal["poster", "video", "clip", "audio", "game", "design"]
ITEM_KINDS: tuple[str, ...] = ("poster", "video", "clip", "audio", "game", "design")
RETIRED_KINDS: tuple[str, ...] = ("audio", "game")
# The kinds new work may be.
MADE_KINDS: tuple[str, ...] = tuple(k for k in ITEM_KINDS if k not in RETIRED_KINDS)
# How many of a kind are called, in a sentence ("3 videos").
PLURAL: dict[str, str] = {
    "poster": "posters",
    "video": "videos",
    "clip": "clips",
    "audio": "audio pieces",
    "game": "games",
    "design": "designs",
}


def item_kind(value: object) -> object:
    """Reads the old "image" kind as "poster"."""
    return "poster" if value == "image" else value


class InteriorFurniture(BaseModel):
    """The pieces a department's tower is furnished with (the web's furniture kit names)."""

    # Where each resident works: a desk with a monitor, or a work table.
    workplace: Literal["desk", "diningTable"] = "desk"
    # The seats facing the big wall screen.
    lounge: Literal["sofa", "leatherSofa"] = "sofa"
    # The shared table toward the front glass.
    table: Literal["meetingTable", "diningTable"] = "meetingTable"
    plant: Literal["tallPlant", "planter", "plant"] = "tallPlant"
    rug: Literal["rug", "rugAlt", "rugLarge"] = "rugLarge"
    storage: Literal["shelf", "bookcase", "credenza"] = "shelf"


class InteriorLook(BaseModel):
    """How the inside of a department's tower looks, over the office's theme. Colours are hex values
    for the interior's surface roles (the web's `palette.ts`: "wall", "sofa", "rug",
    "accentLobby", ...); roles left out keep the theme's colour. `halloween` is laid over the
    Halloween theme instead of `palette`."""

    palette: dict[str, str] = Field(default_factory=dict)
    halloween: dict[str, str] = Field(default_factory=dict)
    furniture: InteriorFurniture = Field(default_factory=InteriorFurniture)


class BuildingLook(BaseModel):
    model: Look = "studio"
    accent: Accent = "purple"
    # The words on the building's sign.
    sign: str
    # What the wall screen on each studio floor shows: the media wall, or the designs wall.
    wall: Literal["media", "designs"] = "media"
    # Inside its tower.
    interior: InteriorLook = Field(default_factory=InteriorLook)


class AllowedApp(BaseModel):
    """An app the residents may use by default, through the connected-apps grants."""

    app: str
    level: Literal["read", "write"] = "read"
    # Why, in a few words, for the confirm screen ("save approved pictures").
    why: str = ""


class ResidentSpec(BaseModel):
    name: str
    # What the resident does ("Art director"). Also the agent's title on the canvas.
    title: str
    harness: str = ""
    instructions: str = ""
    # The kind's tools this resident gets; None for all of them.
    tools: list[str] | None = None


class DepartmentKind(BaseModel):
    id: str
    name: str
    summary: str
    # What a Lead or the user can ask for, in a few words ("pictures"). Plural noun.
    makesWhat: str = "results"
    look: BuildingLook
    # The folder under `<data>/departments/` its files go in.
    workspace: str
    allowedApps: list[AllowedApp] = Field(default_factory=list)
    knowHow: str = ""
    residents: list[ResidentSpec]
    # Bumped when `residents` changes in a way the residents of an existing building must follow:
    # at start-up a building on an older roster lets its own residents go and hires the new ones.
    roster: int = 1
    # First names for residents hired on top of the kind's own when everyone is busy.
    spareNames: list[str] = Field(default_factory=list)
    # Names from the tool table (`tools.py`) its residents get. A tool that cannot run on this
    # Mac (its program is missing) is left out.
    tools: list[str] = Field(default_factory=list)
    # What a job's results are. When no resident makes a result, the kit makes it with the
    # maker for this kind (`makers.py`).
    itemKind: ItemKind = "poster"
    # Every kind of work it makes, and the sizes it offers.
    workKinds: list[ItemKind] = Field(default_factory=lambda: ["poster"])
    formats: list["Format"] = Field(default_factory=lambda: default_formats())
    trayActions: list[Literal["approve", "comment", "redo"]] = Field(
        default_factory=lambda: ["approve", "comment", "redo"]
    )
    # Bounds of a job's count.
    maxCount: int = 4
    # Part of every office: placed on its own at start-up when missing, and never moved out.
    builtIn: bool = False
    # Where a built-in kind goes, first free one first (plot ids as the web names them,
    # `web/src/office/departments/plots.ts`).
    homePlots: list[str] = Field(default_factory=list)


# --- State --------------------------------------------------------------------------------------

DepartmentStatus = Literal["starting", "ready", "removing"]
JobStatus = Literal["waiting_approval", "making", "review", "done", "failed", "cancelled"]
ItemState = Literal["making", "review", "approved", "commented", "redo", "failed"]


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def now() -> float:
    return time.time()


class Format(BaseModel):
    """A result's size in pixels and, for anything that plays, its length in seconds."""

    width: int
    height: int
    # None for a poster; at most the department's `maxSeconds`.
    seconds: float | None = None
    # A name to show ("Square"), "" for a custom size, and a short id ("square").
    name: str = ""
    id: str = ""

    @field_validator("width", "height", mode="before")
    @classmethod
    def _clamp_side(cls, v: object) -> int:
        return max(256, min(4096, int(v)))  # type: ignore[call-overload]

    @field_validator("seconds", mode="before")
    @classmethod
    def _positive(cls, v: object) -> float | None:
        if v is None:
            return None
        return max(0.5, float(v))  # type: ignore[arg-type]


def default_formats() -> list[Format]:
    return [
        Format(id="square", name="Square", width=1080, height=1080),
        Format(id="story", name="Story", width=1080, height=1920),
        Format(id="landscape", name="Landscape", width=1920, height=1080),
    ]


class JobInput(BaseModel):
    """Something a job starts from: a user's file, an earlier approved item, or a connected app's
    file."""

    source: Literal["upload", "item", "app"]
    # File name in the job's folder, an item id, or an app file id.
    ref: str
    # The name to show (the file's own name).
    name: str = ""


class NoteEdit(BaseModel):
    """A change the user made by hand on the timeline, for the maker to apply to the composition:
    split an element at the note's moment, delete it, move or trim it to a new start and end,
    or set a media element's speed or volume. Times are seconds into the item."""

    op: Literal["split", "delete", "move", "trim", "speed", "volume"]
    # The composition element's id.
    element: str = Field(min_length=1, max_length=120, pattern=r"^[A-Za-z_][\w:.-]*$")
    # move and trim: the new start and end, and where it was before.
    start: float | None = Field(default=None, ge=0)
    end: float | None = Field(default=None, ge=0)
    wasStart: float | None = Field(default=None, ge=0)
    wasEnd: float | None = Field(default=None, ge=0)
    # speed: playback rate (0.25..4); volume: 0..2 of the original.
    value: float | None = Field(default=None, ge=0, le=4)


class Note(BaseModel):
    """The user's feedback pinned to a moment and a spot of one item."""

    id: str = Field(default_factory=lambda: new_id("note"))
    itemId: str
    # Seconds into the item; None for a poster.
    at: float | None = None
    # The spot, as 0..1 of the frame's width and height.
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    # The end of the stretch of time the note is about (marked on the timeline), or None.
    to: float | None = None
    # The composition element there, from the render report, when known.
    element: str | None = None
    # Strokes drawn over the picture, each a list of [x, y] points as 0..1 of the frame.
    marks: list[list[list[float]]] = Field(default_factory=list)
    # A change made by hand on the timeline, or None for words alone.
    edit: NoteEdit | None = None
    # The earlier note this one reopens (it was marked dealt with, but is not), or "".
    reopens: str = ""
    # The frame's picture, a path inside the department's folder ("" when none could be made).
    still: str = ""
    text: str
    state: Literal["open", "dealt", "not_dealt"] = "open"
    # The maker's words when marking it ("moved the logo up", or why it was not done).
    reply: str = ""
    # The version made for it, once there is one.
    versionId: str = ""
    createdAt: float = Field(default_factory=now)


class RenderProgress(BaseModel):
    itemId: str
    # 0..1
    done: float
    # A render waiting for its turn shows "check" at 0.
    stage: Literal["check", "stills", "render", "file_checks"]


class DepartmentSettings(BaseModel):
    # Team Leads may send jobs that start at once, without the user saying yes first.
    teamsWithoutAsking: bool = False
    # The longest video or clip, in seconds.
    maxSeconds: float = 60
    formats: list[Format] = Field(default_factory=default_formats)


class ExtraResident(BaseModel):
    """A resident hired into a building on top of its kind's own, with the spec it works by.
    With a `teamId`, a team member whose work needs the studio: it sits on the team's floor in
    the tower and leaves with the team."""

    agentId: str
    spec: ResidentSpec
    teamId: str = ""


class Department(BaseModel):
    id: str = Field(default_factory=lambda: new_id("dept"))
    kindId: str
    plotId: str
    name: str
    status: DepartmentStatus = "starting"
    residentIds: list[str] = Field(default_factory=list)
    # The kind's `roster` its own residents were hired from (0: before rosters).
    roster: int = 0
    # Residents the user hired into the building from the marketplace, after the kind's own.
    extraResidents: list["ExtraResident"] = Field(default_factory=list)
    # The grants this department added for its residents (removed with it).
    grantIds: list[str] = Field(default_factory=list)
    settings: DepartmentSettings = Field(default_factory=DepartmentSettings)
    createdAt: float = Field(default_factory=now)


class JobFrom(BaseModel):
    kind: Literal["user", "team"]
    # The team id for a team job, "" for the user.
    id: str = ""
    # The team's name and the Lead who sent it, kept so the job still says who asked after the
    # team is gone.
    name: str = ""
    agentId: str = ""


class Job(BaseModel):
    id: str = Field(default_factory=lambda: new_id("job"))
    departmentId: str
    source: JobFrom = Field(alias="from", default_factory=lambda: JobFrom(kind="user"))
    brief: str
    count: int
    status: JobStatus = "making"
    # Why it failed or was cancelled, in plain words.
    reason: str = ""
    # True once the user said to take the items as they are.
    takenAsIs: bool = False
    # True once the Lead was told the outcome.
    reported: bool = False
    # What to make, when the job says; else the department's kind decides.
    workKind: ItemKind | None = None
    format: Format | None = None
    inputs: list[JobInput] = Field(default_factory=list)
    # The resident who makes it, start to finish ("" until one is picked).
    ownerId: str = ""
    # The owner's short plan: screens or scenes, format, style.
    plan: str = ""
    createdAt: float = Field(default_factory=now)
    updatedAt: float = Field(default_factory=now)

    model_config = {"populate_by_name": True}

    @field_validator("workKind", mode="before")
    @classmethod
    def _old_kind(cls, v: object) -> object:
        return item_kind(v)


class Item(BaseModel):
    id: str = Field(default_factory=lambda: new_id("item"))
    jobId: str
    departmentId: str
    kind: ItemKind = "poster"
    brief: str
    # The first version's id, shared by every version of one result.
    group: str = ""
    version: int = 1
    # The item this one replaces (a comment or a redo of it), or None for a first version.
    versionOf: str | None = None
    # File name inside the department's folder, "" until made.
    file: str = ""
    state: ItemState = "making"
    comment: str = ""
    # Why it failed, in plain words.
    reason: str = ""
    # Resident agent id, or "" when the studio made it without one.
    madeBy: str = ""
    # Paths inside the department's folder: the render report, the cover still (lists and
    # screens), "" until made.
    report: str = ""
    cover: str = ""
    # The ids of the notes on this item, oldest first.
    notes: list[str] = Field(default_factory=list)
    # A game's short controls help (games made before they were retired).
    help: str = ""
    # The maker's few words about the result when it was put up for review (a design's summary).
    summary: str = ""
    # The size and length it is made at.
    format: Format | None = None
    # When the user archived the result this version belongs to (every version carries it), or
    # None. An archived result is hidden from the studio's lists and screens until restored.
    archivedAt: float | None = None
    createdAt: float = Field(default_factory=now)
    updatedAt: float = Field(default_factory=now)

    @field_validator("kind", mode="before")
    @classmethod
    def _old_kind(cls, v: object) -> object:
        return item_kind(v)


# --- Request bodies -----------------------------------------------------------------------------


class PlaceBody(BaseModel):
    kindId: str
    plotId: str


class JobBody(BaseModel):
    brief: str = Field(min_length=1, max_length=2000)
    count: int = Field(default=1, ge=1, le=8)
    workKind: ItemKind | None = None
    format: Format | None = None
    # Earlier items to start from (their ids); uploads are added with `POST /jobs/{id}/inputs`.
    items: list[str] = Field(default_factory=list, max_length=8)

    @field_validator("workKind", mode="before")
    @classmethod
    def _old_kind(cls, v: object) -> object:
        return item_kind(v)


class HandoffBody(JobBody):
    """A job given straight to one resident: the one named, else a free one, else a new hire."""

    agentId: str = ""


class NoteBody(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    at: float | None = Field(default=None, ge=0)
    to: float | None = Field(default=None, ge=0)
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    # The element the user picked with Select (checked against the render report).
    element: str | None = Field(default=None, max_length=120)
    marks: list[list[list[float]]] = Field(default_factory=list, max_length=24)
    edit: NoteEdit | None = None


class NoteChange(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class CommentBody(BaseModel):
    # May be empty when the item has open notes: they are sent alone.
    text: str = Field(default="", max_length=2000)


class SettingsBody(BaseModel):
    teamsWithoutAsking: bool | None = None
    maxSeconds: float | None = Field(default=None, ge=1, le=600)


class ToolCall(BaseModel):
    session: str
    args: dict = Field(default_factory=dict)


def wire(model: BaseModel) -> dict:
    return model.model_dump(by_alias=True)


DepartmentKind.model_rebuild()


def members(dept: Department, kind: DepartmentKind) -> list[tuple[str, ResidentSpec]]:
    """Every resident of a building with its spec: the kind's own (by position), then the ones
    the user hired into it."""
    own = list(zip(dept.residentIds, kind.residents, strict=False))
    return own + [(e.agentId, e.spec) for e in dept.extraResidents]


def resident_ids(dept: Department) -> list[str]:
    return [*dept.residentIds, *(e.agentId for e in dept.extraResidents)]
