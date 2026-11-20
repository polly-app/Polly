"""A Pydantic mirror of the web's `web/src/shared/design/types.ts`: the design document, comments
and the request bodies of the design routes. Field names are camelCase, as they travel.

The document is worked on as plain dicts (`ops.py` is a port of the web's code and keeps its
shapes exactly); these models check a whole file's shape when it is read from disk or imported."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

Num = float


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Stop(_Strict):
    at: Num
    color: str


class SolidPaint(_Strict):
    type: Literal["solid"]
    color: str
    opacity: Num
    visible: bool


class LinearPaint(_Strict):
    type: Literal["linear"]
    angle: Num
    stops: list[Stop]
    opacity: Num
    visible: bool


class RadialPaint(_Strict):
    type: Literal["radial"]
    stops: list[Stop]
    opacity: Num
    visible: bool


class ImagePaint(_Strict):
    type: Literal["image"]
    asset: str
    fit: Literal["cover", "contain", "fill", "tile"]
    visible: bool


Paint = Annotated[SolidPaint | LinearPaint | RadialPaint | ImagePaint, Field(discriminator="type")]


class Stroke(_Strict):
    color: str
    width: Num
    align: Literal["inside", "center", "outside"]
    dashed: bool


class ShadowEffect(_Strict):
    type: Literal["drop-shadow", "inner-shadow"]
    x: Num
    y: Num
    blur: Num
    spread: Num
    color: str
    visible: bool


class BlurEffect(_Strict):
    type: Literal["layer-blur", "background-blur"]
    blur: Num
    visible: bool


Effect = Annotated[ShadowEffect | BlurEffect, Field(discriminator="type")]
Radius = Num | tuple[Num, Num, Num, Num]
SizeMode = Literal["fixed", "hug", "fill"]


class Layout(_Strict):
    mode: Literal["none", "row", "column"]
    gap: Num
    padding: tuple[Num, Num, Num, Num]
    align: Literal["start", "center", "end", "stretch"]
    justify: Literal["start", "center", "end", "space-between"]
    wrap: bool


class Sizing(_Strict):
    h: SizeMode
    v: SizeMode


class _Base(_Strict):
    id: str
    name: str
    parent: str
    x: Num
    y: Num
    w: Num
    h: Num
    rotation: Num
    visible: bool
    locked: bool
    opacity: Num
    sizing: Sizing
    absolute: bool


class _Flips(_Base):
    # Mirrored about the centre, after rotation. Older files have no flips: not flipped.
    flipX: bool = False
    flipY: bool = False


class FrameNode(_Flips):
    type: Literal["frame"]
    effects: list[Effect]
    children: list[str]
    fills: list[Paint]
    stroke: Stroke | None
    radius: Radius
    clip: bool
    layout: Layout


class GroupNode(_Base):
    type: Literal["group"]
    children: list[str]


class RectNode(_Flips):
    type: Literal["rect"]
    effects: list[Effect]
    fills: list[Paint]
    stroke: Stroke | None
    radius: Radius


class EllipseNode(_Flips):
    type: Literal["ellipse"]
    effects: list[Effect]
    fills: list[Paint]
    stroke: Stroke | None


class LineNode(_Flips):
    type: Literal["line"]
    effects: list[Effect]
    stroke: Stroke | None
    arrowStart: Literal["none", "arrow"]
    arrowEnd: Literal["none", "arrow"]


class TextNode(_Flips):
    type: Literal["text"]
    effects: list[Effect]
    text: str
    fills: list[Paint]
    font: str
    size: Num
    weight: Num
    italic: bool
    lineHeight: Num
    letterSpacing: Num
    align: Literal["left", "center", "right", "justify"]
    valign: Literal["top", "middle", "bottom"]
    decoration: Literal["none", "underline", "strike"]
    case: Literal["none", "upper", "lower", "title"]


class ImageNode(_Flips):
    type: Literal["image"]
    effects: list[Effect]
    asset: str
    fit: Literal["cover", "contain", "fill"]
    stroke: Stroke | None
    radius: Radius


class VectorPath(_Strict):
    d: str
    fill: str
    stroke: str
    strokeWidth: Num
    cap: Literal["butt", "round", "square"]
    join: Literal["miter", "round", "bevel"]
    fillRule: Literal["nonzero", "evenodd"]


class VectorNode(_Flips):
    type: Literal["vector"]
    effects: list[Effect]
    viewBox: tuple[Num, Num, Num, Num]
    paths: list[VectorPath]
    color: str


DesignNode = Annotated[
    FrameNode | GroupNode | RectNode | EllipseNode | LineNode | TextNode | ImageNode | VectorNode,
    Field(discriminator="type"),
]


class Page(_Strict):
    id: str
    name: str
    background: str
    children: list[str]


class Reference(_Strict):
    id: str
    kind: Literal["image", "link", "design"]
    title: str
    note: str
    asset: str | None = None
    url: str | None = None
    itemId: str | None = None


class DesignDoc(_Strict):
    schema_: Literal[1] = Field(alias="schema")
    name: str
    pages: list[Page]
    nodes: dict[str, DesignNode]
    references: list[Reference]

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


# --- People and comments ------------------------------------------------------------------------


class Author(BaseModel):
    """Who made a change, as events carry it."""

    kind: Literal["user", "agent"]
    id: str
    name: str


USER = Author(kind="user", id="user", name="You")


class CommentReply(BaseModel):
    id: str
    by: Author
    text: str
    createdAt: float


class DesignComment(BaseModel):
    id: str
    itemId: str
    # The page it is on.
    pageId: str
    # The frame or layer it is pinned to; None for a spot on the page.
    nodeId: str | None = None
    # Pixels from the node's top-left corner (or the page's origin when nodeId is None).
    x: float
    y: float
    by: Author
    text: str
    replies: list[CommentReply] = Field(default_factory=list)
    state: Literal["open", "resolved"] = "open"
    createdAt: float


# --- Request bodies -----------------------------------------------------------------------------


class OpsBody(BaseModel):
    baseRev: int = Field(default=0, ge=0)
    batchId: str = Field(default="", max_length=80)
    ops: list = Field(max_length=5000)


class ExportBody(BaseModel):
    nodeId: str | None = Field(default=None, max_length=80)
    format: Literal["png", "pdf", "html", "json"]
    scale: Literal[1, 2, 3] = 1


class NewCommentBody(BaseModel):
    pageId: str = Field(min_length=1, max_length=80)
    nodeId: str | None = Field(default=None, max_length=80)
    x: float = Field(ge=-1_000_000, le=1_000_000)
    y: float = Field(ge=-1_000_000, le=1_000_000)
    text: str = Field(min_length=1, max_length=2000)


class FigmaImportBody(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    # Used for this import; kept in the settings only with `remember`.
    token: str | None = Field(default=None, max_length=200)
    remember: bool = False
    # The page to put it on; a new page named after the Figma page when left out.
    pageId: str | None = Field(default=None, max_length=80)


class ReplyBody(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class CommentStateBody(BaseModel):
    state: Literal["open", "resolved"]
