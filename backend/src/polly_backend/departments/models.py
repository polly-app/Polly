"""Records of the department kit. Field names are camelCase because they travel as JSON to the
web page, like the team and app records.

A department kind is config (`DepartmentKind`, one file per kind in `kinds/`). A department is a
kind placed on a plot. A job asks a department for some results; each result is an item on the
department's canvas, reviewed by the user."""

import time
import uuid
from typing import Literal

from pydantic import BaseModel, Field

# --- Config -------------------------------------------------------------------------------------

# The building looks the kit can draw. A new kind picks one; a new look is web work, not a kind.
Look = Literal["studio", "workshop"]
# Brand token names the web knows (`brand.ts`). The web maps a name to a colour per theme.
Accent = Literal["purple", "lilac", "blue", "lime", "yellow"]
ItemKind = Literal["image", "video"]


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
    # Who leads: jobs are handed to the first resident with `takesJobs`.
    takesJobs: bool = False
    # Who makes things: comments and redos go to the maker of the item, else to this one.
    makes: bool = False
    harness: str = ""
    instructions: str = ""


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
    # Names from the tool table (`tools.py`) its residents get. A tool that cannot run on this
    # Mac (its program is missing) is left out.
    tools: list[str] = Field(default_factory=list)
    # What a job's results are. When no resident makes a result, the kit makes it with the
    # maker for this kind (`makers.py`).
    itemKind: ItemKind = "image"
    trayActions: list[Literal["approve", "comment", "redo"]] = Field(
        default_factory=lambda: ["approve", "comment", "redo"]
    )
    # Bounds of a job's count.
    maxCount: int = 4


# --- State --------------------------------------------------------------------------------------

DepartmentStatus = Literal["starting", "ready", "removing"]
JobStatus = Literal["waiting_approval", "making", "review", "done", "failed", "cancelled"]
ItemState = Literal["making", "review", "approved", "commented", "redo", "failed"]


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def now() -> float:
    return time.time()


class DepartmentSettings(BaseModel):
    # Team Leads may send jobs that start at once, without the user saying yes first.
    teamsWithoutAsking: bool = False


class Department(BaseModel):
    id: str = Field(default_factory=lambda: new_id("dept"))
    kindId: str
    plotId: str
    name: str
    status: DepartmentStatus = "starting"
    residentIds: list[str] = Field(default_factory=list)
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
    createdAt: float = Field(default_factory=now)
    updatedAt: float = Field(default_factory=now)

    model_config = {"populate_by_name": True}


class Item(BaseModel):
    id: str = Field(default_factory=lambda: new_id("item"))
    jobId: str
    departmentId: str
    kind: ItemKind = "image"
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
    createdAt: float = Field(default_factory=now)
    updatedAt: float = Field(default_factory=now)


# --- Request bodies -----------------------------------------------------------------------------


class PlaceBody(BaseModel):
    kindId: str
    plotId: str


class JobBody(BaseModel):
    brief: str = Field(min_length=1, max_length=2000)
    count: int = Field(default=1, ge=1, le=8)


class CommentBody(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class SettingsBody(BaseModel):
    teamsWithoutAsking: bool | None = None


class ToolCall(BaseModel):
    session: str
    args: dict = Field(default_factory=dict)


def wire(model: BaseModel) -> dict:
    return model.model_dump(by_alias=True)
