"""Figma's REST JSON to design nodes. Pure: no network, no files. `figma_import.py` fetches the
JSON and the pictures; this reads a link and turns Figma nodes into `create` node inputs (children
nested) plus plain warnings for what could not come across.

Geometry: a node's centre comes from its `absoluteBoundingBox` (the box of a rotated rectangle is
centred on it), its size from `size`, and its rotation and flip from the 2 x 2 part of
`relativeTransform` (a negative determinant is a flip). Each centre is then put in its parent's
own space. Groups have no space of their own (as in Figma): their children are placed in the
group's parent's space and the batch refits each group around them."""

import math
import re
from urllib.parse import parse_qs, unquote, urlparse

from . import ops
from .presets import fonts

MAX_NODES = 5000
FRAME_TYPES = {"FRAME", "COMPONENT", "COMPONENT_SET", "INSTANCE", "SECTION"}
VECTOR_TYPES = {"VECTOR", "BOOLEAN_OPERATION", "STAR", "POLYGON", "REGULAR_POLYGON"}
SKIPPED_QUIETLY = {"SLICE"}
_KEY = re.compile(r"^[A-Za-z0-9]{10,64}$")
_NODE_ID = re.compile(r"^(I?\d+[:-]\d+)(;\d+[:-]\d+)*$")


class LinkError(ValueError):
    """The link is not a Figma file or design link."""


def parse_url(url: str) -> tuple[str, str | None]:
    """(file key, node id with ":" or None) from a figma.com file or design link."""
    text = (url or "").strip()
    if not text.startswith(("http://", "https://")):
        text = "https://" + text
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    if host not in ("figma.com", "www.figma.com"):
        raise LinkError("That is not a Figma link. Copy the link of a Figma design file (figma.com/design/...).")
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2 or parts[0] not in ("file", "design"):
        raise LinkError("That Figma link is not a design file. Use a figma.com/design/... or figma.com/file/... link.")
    key = parts[1]
    if len(parts) >= 4 and parts[2] == "branch":
        key = parts[3]
    if not _KEY.match(key):
        raise LinkError("That Figma link has no file key in it. Copy the link again from Figma.")
    raw = parse_qs(parsed.query).get("node-id", [""])[0]
    node = unquote(raw).strip()
    if not node:
        return key, None
    if not _NODE_ID.match(node):
        raise LinkError("That Figma link names a layer in a form Polly does not know. Copy the link again from Figma.")
    return key, node.replace("-", ":")


# --- Values -------------------------------------------------------------------------------------


def _hex(color: dict, opacity: float = 1.0) -> str:
    r, g, b = (max(0, min(255, round(float(color.get(k, 0)) * 255))) for k in ("r", "g", "b"))
    a = max(0.0, min(1.0, float(color.get("a", 1)) * opacity))
    out = f"#{r:02x}{g:02x}{b:02x}"
    return out if a >= 0.999 else out + f"{round(a * 255):02x}"


def _n(v: float, places: int = 2) -> float:
    return ops.tidy_number(round(float(v), places))


class _Context:
    def __init__(self, assets: dict[str, str]) -> None:
        self.assets = assets
        self.warnings: list[str] = []
        self._said: set[str] = set()
        self.count = 0

    def warn(self, text: str) -> None:
        if text not in self._said:
            self._said.add(text)
            self.warnings.append(text)


def _gradient_angle(paint: dict, w: float, h: float) -> float:
    handles = paint.get("gradientHandlePositions") or []
    if len(handles) < 2:
        return 180
    dx = (handles[1]["x"] - handles[0]["x"]) * (w or 1)
    dy = (handles[1]["y"] - handles[0]["y"]) * (h or 1)
    return _n(math.degrees(math.atan2(dx, -dy)))


def _stops(paint: dict) -> list[dict]:
    return [
        {"at": _n(max(0.0, min(1.0, s.get("position", 0))), 4), "color": _hex(s.get("color") or {})}
        for s in (paint.get("gradientStops") or [])[:16]
    ]


_FIT = {"FILL": "cover", "FIT": "contain", "STRETCH": "fill", "TILE": "tile", "CROP": "cover"}


def _paints(node: dict, ctx: _Context, w: float, h: float, *, key: str = "fills") -> list[dict]:
    out = []
    for p in node.get(key) or []:
        visible = p.get("visible", True) is not False
        opacity = float(p.get("opacity", 1))
        kind = p.get("type")
        if kind == "SOLID":
            out.append({"type": "solid", "color": _hex(p.get("color") or {}), "opacity": _n(opacity, 3), "visible": visible})
        elif kind in ("GRADIENT_LINEAR", "GRADIENT_RADIAL"):
            stops = _stops(p)
            if len(stops) < 2:
                continue
            if kind == "GRADIENT_LINEAR":
                out.append({"type": "linear", "angle": _gradient_angle(p, w, h), "stops": stops, "opacity": _n(opacity, 3), "visible": visible})
            else:
                out.append({"type": "radial", "stops": stops, "opacity": _n(opacity, 3), "visible": visible})
        elif kind == "IMAGE":
            asset = ctx.assets.get(p.get("imageRef") or "")
            if asset:
                out.append({"type": "image", "asset": asset, "fit": _FIT.get(p.get("scaleMode", "FILL"), "cover"), "visible": visible})
            else:
                ctx.warn(f'A picture in "{node.get("name", "a layer")}" could not be fetched and was left out.')
        else:
            label = str(kind or "unknown").replace("_", " ").lower()
            ctx.warn(f"{label.capitalize()} paints are not supported and were left out.")
    if len(out) > ops.LIMITS["paints"]:
        ctx.warn(f'"{node.get("name", "A layer")}" has more than {ops.LIMITS["paints"]} fills; the top ones were kept.')
        out = out[-ops.LIMITS["paints"] :]
    return out


def _stroke(node: dict, ctx: _Context, line: bool = False) -> dict | None:
    for p in node.get("strokes") or []:
        if p.get("visible", True) is False:
            continue
        if p.get("type") != "SOLID":
            ctx.warn("Gradient and picture strokes are drawn in their first colour or left out.")
            stops = _stops(p)
            if not stops:
                continue
            colour = stops[0]["color"]
        else:
            colour = _hex(p.get("color") or {}, float(p.get("opacity", 1)))
        weights = node.get("individualStrokeWeights")
        width = node.get("strokeWeight", 1)
        if isinstance(weights, dict) and weights:
            width = max(float(v) for v in weights.values())
            if len({float(v) for v in weights.values()}) > 1:
                ctx.warn("Strokes with a different width per side use the widest one.")
        align = {"INSIDE": "inside", "OUTSIDE": "outside", "CENTER": "center"}.get(node.get("strokeAlign", "INSIDE"), "inside")
        return {
            "color": colour,
            "width": _n(max(0.0, min(1000.0, float(width)))),
            "align": "center" if line else align,
            "dashed": bool(node.get("strokeDashes") or node.get("dashPattern")),
        }
    return None


def _radius(node: dict):
    corners = node.get("rectangleCornerRadii")
    if isinstance(corners, list) and len(corners) == 4:
        values = [_n(max(0.0, float(c))) for c in corners]
        return values[0] if len(set(values)) == 1 else values
    return _n(max(0.0, float(node.get("cornerRadius") or 0)))


def _effects(node: dict, ctx: _Context) -> list[dict]:
    out = []
    for e in node.get("effects") or []:
        kind = e.get("type")
        visible = e.get("visible", True) is not False
        if kind in ("DROP_SHADOW", "INNER_SHADOW"):
            offset = e.get("offset") or {}
            out.append(
                {
                    "type": "drop-shadow" if kind == "DROP_SHADOW" else "inner-shadow",
                    "x": _n(offset.get("x", 0)),
                    "y": _n(offset.get("y", 0)),
                    "blur": _n(max(0.0, float(e.get("radius", 0)))),
                    "spread": _n(e.get("spread", 0)),
                    "color": _hex(e.get("color") or {"a": 0.25}),
                    "visible": visible,
                }
            )
        elif kind in ("LAYER_BLUR", "BACKGROUND_BLUR"):
            out.append({"type": "layer-blur" if kind == "LAYER_BLUR" else "background-blur", "blur": _n(max(0.0, float(e.get("radius", 0)))), "visible": visible})
        elif kind:
            ctx.warn(f"{str(kind).replace('_', ' ').capitalize()} effects are not supported and were left out.")
    return out[: ops.LIMITS["effects"]]


_SERIF = ("serif", "georgia", "times", "garamond", "playfair", "merriweather", "lora", "baskerville", "caslon", "didot", "bodoni", "charter", "palatino", "crimson", "libre", "source serif", "pt serif", "dm serif", "fraunces", "newsreader")
_MONO = ("mono", "code", "courier", "menlo", "consolas", "jetbrains", "fira code", "inconsolata", "sf mono", "ibm plex mono")
_ROUNDED = ("rounded", "nunito", "quicksand", "varela", "comfortaa")


def font_for(family: str, ctx: _Context | None = None) -> str:
    """The nearest Mac font in the design font list, by name, else by kind."""
    want = (family or "").strip()
    low = want.lower()
    for f in fonts():
        if f["name"].lower() == low:
            return f["name"]
    if low in ("sf pro text", "sf pro display", "sf pro", "-apple-system", "system-ui", ".sf ns"):
        return "SF Pro"
    if low in ("sf mono",):
        return "SF Mono"
    if any(k in low for k in _MONO):
        chosen = "SF Mono"
    elif "sans" not in low and any(k in low for k in _SERIF):
        chosen = "New York"
    elif any(k in low for k in _ROUNDED):
        chosen = "SF Pro Rounded"
    elif low in ("helvetica", "arial"):
        chosen = "Helvetica Neue"
    else:
        chosen = "SF Pro"
    if ctx is not None and want:
        ctx.warn(f"The font {want} is drawn in {chosen}, the nearest Mac font.")
    return chosen


# --- Geometry -------------------------------------------------------------------------------------


Matrix = tuple[float, float, float, float]  # a, b, c, d: x' = a x + c y, y' = b x + d y
IDENTITY: Matrix = (1.0, 0.0, 0.0, 1.0)


def _linear(node: dict) -> Matrix:
    t = node.get("relativeTransform")
    if isinstance(t, list) and len(t) == 2 and len(t[0]) == 3 and len(t[1]) == 3:
        return float(t[0][0]), float(t[1][0]), float(t[0][1]), float(t[1][1])
    rotation = node.get("rotation")
    if isinstance(rotation, int | float) and rotation:
        # Figma's rotation property turns counter-clockwise on screen.
        r = -float(rotation)
        return math.cos(r), math.sin(r), -math.sin(r), math.cos(r)
    return IDENTITY


def _mul(m: Matrix, n: Matrix) -> Matrix:
    a, b, c, d = m
    e, f, g, h = n
    return a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h


def _apply(m: Matrix, x: float, y: float) -> tuple[float, float]:
    a, b, c, d = m
    return a * x + c * y, b * x + d * y


def _inverse(m: Matrix) -> Matrix:
    a, b, c, d = m
    det = a * d - b * c
    if abs(det) < 1e-12:
        return IDENTITY
    return d / det, -b / det, -c / det, a / det


def rotation_and_flip(m: Matrix) -> tuple[float, bool]:
    """The design's rotation (clockwise degrees) and horizontal flip for a 2 x 2 transform, as
    `transform: rotate(R) scale(-1, 1)` would draw it."""
    a, b, c, d = m
    if a * d - b * c < 0:
        return float(ops.normal_angle(_n(math.degrees(math.atan2(-b, -a)), 4))), True
    return float(ops.normal_angle(_n(math.degrees(math.atan2(b, a)), 4))), False


def _size(node: dict) -> tuple[float, float]:
    size = node.get("size")
    if isinstance(size, dict) and "x" in size:
        return max(0.0, float(size["x"])), max(0.0, float(size.get("y", 0)))
    box = node.get("absoluteBoundingBox") or {}
    return max(0.0, float(box.get("width", 0))), max(0.0, float(box.get("height", 0)))


def _centre(node: dict, w: float, h: float, parent_origin: tuple[float, float], parent_abs: Matrix) -> tuple[float, float] | None:
    """The node's absolute centre, from its box (or, without one, its transform)."""
    box = node.get("absoluteBoundingBox")
    if isinstance(box, dict) and "x" in box:
        return float(box["x"]) + float(box.get("width", 0)) / 2, float(box["y"]) + float(box.get("height", 0)) / 2
    t = node.get("relativeTransform")
    if isinstance(t, list) and len(t) == 2:
        rel = _linear(node)
        cx, cy = _apply(rel, w / 2, h / 2)
        lx, ly = float(t[0][2]) + cx, float(t[1][2]) + cy
        ax, ay = _apply(parent_abs, lx, ly)
        return parent_origin[0] + ax, parent_origin[1] + ay
    return None


# --- Nodes ----------------------------------------------------------------------------------------


_PRIMARY = {"MIN": "start", "CENTER": "center", "MAX": "end", "SPACE_BETWEEN": "space-between"}
_COUNTER = {"MIN": "start", "CENTER": "center", "MAX": "end", "BASELINE": "start"}
_SIZING = {"FIXED": "fixed", "HUG": "hug", "FILL": "fill"}


def _sizing(node: dict, parent: dict | None) -> dict:
    h = _SIZING.get(node.get("layoutSizingHorizontal", ""), "")
    v = _SIZING.get(node.get("layoutSizingVertical", ""), "")
    if not h or not v:
        mode = node.get("layoutMode")
        if mode in ("HORIZONTAL", "VERTICAL"):
            primary = "hug" if node.get("primaryAxisSizingMode") == "AUTO" else "fixed"
            counter = "hug" if node.get("counterAxisSizingMode") == "AUTO" else "fixed"
            h = h or (primary if mode == "HORIZONTAL" else counter)
            v = v or (counter if mode == "HORIZONTAL" else primary)
        parent_mode = (parent or {}).get("layoutMode")
        if parent_mode in ("HORIZONTAL", "VERTICAL"):
            grow = node.get("layoutGrow", 0) == 1
            stretch = node.get("layoutAlign") == "STRETCH"
            main, cross = ("h", "v") if parent_mode == "HORIZONTAL" else ("v", "h")
            picked = {"h": h, "v": v}
            if grow and not picked[main]:
                picked[main] = "fill"
            if stretch and not picked[cross]:
                picked[cross] = "fill"
            h, v = picked["h"], picked["v"]
    return {"h": h or "fixed", "v": v or "fixed"}


def _text_fields(node: dict, ctx: _Context) -> dict:
    st = node.get("style") or {}
    if node.get("characterStyleOverrides") and any(node.get("styleOverrideTable") or {}):
        ctx.warn(f'Text "{(node.get("characters") or "")[:30]}" mixes styles; it keeps the style of its first words.')
    fills = [p for p in node.get("fills") or [] if p.get("visible", True) is not False and p.get("type") == "SOLID"]
    colour = _hex(fills[0].get("color") or {}, float(fills[0].get("opacity", 1))) if fills else "#000000"
    line_height = 0
    if st.get("lineHeightUnit") not in (None, "INTRINSIC_%") and st.get("lineHeightPx"):
        line_height = _n(max(0.0, min(2000.0, float(st["lineHeightPx"]))))
    return {
        "text": (node.get("characters") or "")[: ops.LIMITS["text"]],
        "font": font_for(st.get("fontFamily", ""), ctx),
        "size": _n(max(1.0, min(1000.0, float(st.get("fontSize", 16))))),
        "weight": int(max(100, min(900, round(float(st.get("fontWeight", 400)) / 100) * 100))),
        "italic": bool(st.get("italic")),
        "lineHeight": line_height,
        "letterSpacing": _n(max(-100.0, min(100.0, float(st.get("letterSpacing", 0))))),
        "align": {"LEFT": "left", "CENTER": "center", "RIGHT": "right", "JUSTIFIED": "justify"}.get(st.get("textAlignHorizontal", "LEFT"), "left"),
        "valign": {"TOP": "top", "CENTER": "middle", "BOTTOM": "bottom"}.get(st.get("textAlignVertical", "TOP"), "top"),
        "decoration": {"UNDERLINE": "underline", "STRIKETHROUGH": "strike"}.get(st.get("textDecoration", "NONE"), "none"),
        "case": {"UPPER": "upper", "LOWER": "lower", "TITLE": "title"}.get(st.get("textCase", "ORIGINAL"), "none"),
        "fills": [{"type": "solid", "color": colour}],
    }


def _text_sizing(node: dict, parent: dict | None) -> dict:
    st = node.get("style") or {}
    auto = st.get("textAutoResize") or node.get("textAutoResize") or "NONE"
    base = {"WIDTH_AND_HEIGHT": {"h": "hug", "v": "hug"}, "HEIGHT": {"h": "fixed", "v": "hug"}}.get(auto, {"h": "fixed", "v": "fixed"})
    from_layout = _sizing(node, parent)
    out = dict(base)
    for axis in ("h", "v"):
        if node.get("layoutSizingHorizontal" if axis == "h" else "layoutSizingVertical") or from_layout[axis] == "fill":
            out[axis] = from_layout[axis]
    return out


def _vector_paths(node: dict, ctx: _Context) -> list[dict]:
    fills = [p for p in node.get("fills") or [] if p.get("visible", True) is not False]
    strokes = [p for p in node.get("strokes") or [] if p.get("visible", True) is not False]

    def colour(paints: list[dict]) -> str:
        if not paints:
            return "none"
        p = paints[-1]
        if p.get("type") == "SOLID":
            return _hex(p.get("color") or {}, float(p.get("opacity", 1)))
        stops = _stops(p)
        ctx.warn("Gradient and picture fills on vectors are drawn in one colour.")
        return stops[0]["color"] if stops else "none"

    out = []
    for geometry, paint in ((node.get("fillGeometry") or [], colour(fills)), (node.get("strokeGeometry") or [], colour(strokes))):
        if paint == "none":
            continue
        for g in geometry:
            d = str(g.get("path") or "").strip()
            if not d:
                continue
            if len(d) > ops.LIMITS["d"] or not re.fullmatch(r"[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*", d):
                ctx.warn(f'A shape in "{node.get("name", "a vector")}" is too detailed and was left out.')
                continue
            out.append(
                {
                    "d": d,
                    "fill": paint,
                    "stroke": "none",
                    "strokeWidth": 0,
                    "cap": "butt",
                    "join": "miter",
                    "fillRule": "evenodd" if g.get("windingRule") == "EVENODD" else "nonzero",
                }
            )
    if len(out) > ops.LIMITS["paths"]:
        ctx.warn(f'"{node.get("name", "A vector")}" has more than {ops.LIMITS["paths"]} shapes; the first ones were kept.')
        out = out[: ops.LIMITS["paths"]]
    if not out and (node.get("fillGeometry") is None and node.get("strokeGeometry") is None):
        ctx.warn("Some vectors came without their shapes; import again so Figma sends them.")
    return out


def _convert(node: dict, parent: dict | None, space: tuple[tuple[float, float], Matrix], ctx: _Context) -> dict | None:
    """One Figma node, positioned in `space` (the absolute top-left and 2 x 2 transform of the
    design parent it goes in)."""
    kind = node.get("type")
    if kind in SKIPPED_QUIETLY:
        return None
    if ctx.count >= MAX_NODES:
        ctx.warn(f"Only the first {MAX_NODES} layers were imported.")
        return None
    if kind not in FRAME_TYPES | VECTOR_TYPES | {"GROUP", "RECTANGLE", "ELLIPSE", "LINE", "TEXT"}:
        ctx.warn(f"{str(kind or 'Unknown').replace('_', ' ').capitalize()} layers are not supported and were left out.")
        return None
    ctx.count += 1
    origin, parent_abs = space
    w, h = _size(node)
    rel = _linear(node)
    own_abs = _mul(parent_abs, rel)
    centre = _centre(node, w, h, origin, parent_abs)
    if centre is None:
        centre = (origin[0] + w / 2, origin[1] + h / 2)
    lx, ly = _apply(_inverse(parent_abs), centre[0] - origin[0], centre[1] - origin[1])
    rotation, flip = rotation_and_flip(rel)
    flex_parent = parent is not None and parent.get("layoutMode") in ("HORIZONTAL", "VERTICAL")
    out: dict = {
        "name": str(node.get("name") or "")[: ops.LIMITS["name"]],
        "x": _n(lx - w / 2),
        "y": _n(ly - h / 2),
        "w": _n(w),
        "h": _n(h),
        "visible": node.get("visible", True) is not False,
        "locked": bool(node.get("locked")),
        "opacity": _n(max(0.0, min(1.0, float(node.get("opacity", 1)))), 3),
    }
    if flex_parent and node.get("layoutPositioning") == "ABSOLUTE":
        out["absolute"] = True

    if kind == "GROUP":
        # No space of its own: children are placed in this group's parent space, and the batch
        # refits the group around them.
        out.update(type="group", x=0, y=0, w=0, h=0)
        if rotation or flip:
            ctx.warn("Rotated groups keep their layers' turn; the group itself does not rotate.")
        # Its layers sit in the group (not in an auto layout), in the space the group is in.
        children = [c for c in (_convert(k, None, space, ctx) for k in node.get("children") or []) if c]
        if not children:
            return None
        out["children"] = children
        return out

    out["rotation"] = rotation
    if flip:
        out["flipX"] = True
    if kind in FRAME_TYPES:
        out["type"] = "frame"
        out["fills"] = _paints(node, ctx, w, h)
        out["stroke"] = _stroke(node, ctx)
        out["radius"] = _radius(node)
        out["clip"] = kind != "SECTION" and bool(node.get("clipsContent", False))
        out["effects"] = _effects(node, ctx)
        mode = node.get("layoutMode")
        if mode in ("HORIZONTAL", "VERTICAL"):
            out["layout"] = {
                "mode": "row" if mode == "HORIZONTAL" else "column",
                "gap": _n(node.get("itemSpacing", 0)),
                "padding": [_n(max(0.0, float(node.get(k, 0)))) for k in ("paddingTop", "paddingRight", "paddingBottom", "paddingLeft")],
                "align": _COUNTER.get(node.get("counterAxisAlignItems", "MIN"), "start"),
                "justify": _PRIMARY.get(node.get("primaryAxisAlignItems", "MIN"), "start"),
                "wrap": node.get("layoutWrap") == "WRAP",
            }
            if node.get("layoutWrap") == "WRAP" and node.get("counterAxisSpacing"):
                ctx.warn("Wrapped auto layout uses one gap for rows and columns.")
        out["sizing"] = _sizing(node, parent)
        # The frame's own top-left corner, in absolute space, is where its children start.
        corner = _apply(own_abs, -w / 2, -h / 2)
        child_space = ((centre[0] + corner[0], centre[1] + corner[1]), own_abs)
        out["children"] = [c for c in (_convert(k, node, child_space, ctx) for k in node.get("children") or []) if c]
        return out
    if kind == "TEXT":
        out["type"] = "text"
        out.update(_text_fields(node, ctx))
        out["sizing"] = _text_sizing(node, parent)
        out["effects"] = _effects(node, ctx)
        return out
    if kind in VECTOR_TYPES:
        out["type"] = "vector"
        out["viewBox"] = [0, 0, _n(max(w, 0.01)), _n(max(h, 0.01))]
        out["paths"] = _vector_paths(node, ctx)
        out["color"] = "#000000"
        out["effects"] = _effects(node, ctx)
        out["sizing"] = _sizing(node, parent)
        return out
    if kind == "LINE":
        out["type"] = "line"
        out["h"] = 0
        out["stroke"] = _stroke(node, ctx, line=True)
        out["effects"] = _effects(node, ctx)
        ends = (node.get("strokeCap") or "NONE").upper()
        if "ARROW" in ends:
            out["arrowEnd"] = "arrow"
        return out
    fills = _paints(node, ctx, w, h)
    out["effects"] = _effects(node, ctx)
    out["sizing"] = _sizing(node, parent)
    if kind == "RECTANGLE" and len(fills) == 1 and fills[0]["type"] == "image":
        out.update(type="image", asset=fills[0]["asset"], fit="cover" if fills[0]["fit"] == "tile" else fills[0]["fit"], radius=_radius(node), stroke=_stroke(node, ctx))
        return out
    out["type"] = "rect" if kind == "RECTANGLE" else "ellipse"
    out["fills"] = fills
    out["stroke"] = _stroke(node, ctx)
    if kind == "RECTANGLE":
        out["radius"] = _radius(node)
    elif node.get("arcData") and (node["arcData"].get("innerRadius") or abs(node["arcData"].get("endingAngle", 6.2832) - node["arcData"].get("startingAngle", 0)) < 6.28):
        ctx.warn("Arcs and rings come across as whole ellipses.")
    return out


def image_refs(nodes: list[dict]) -> set[str]:
    """Every picture a list of Figma nodes uses (`imageRef` of IMAGE fills and strokes)."""
    found: set[str] = set()
    stack = list(nodes)
    while stack:
        node = stack.pop()
        for key in ("fills", "strokes"):
            for p in node.get(key) or []:
                if p.get("type") == "IMAGE" and p.get("imageRef"):
                    found.add(p["imageRef"])
        stack.extend(node.get("children") or [])
    return found


def convert(nodes: list[dict], assets: dict[str, str] | None = None) -> tuple[list[dict], list[str]]:
    """Top-level Figma nodes to node inputs placed relative to their joint top-left corner (the
    caller moves them), with plain warnings."""
    ctx = _Context(assets or {})
    boxes = [n.get("absoluteBoundingBox") or {} for n in nodes]
    xs = [float(b["x"]) for b in boxes if "x" in b]
    ys = [float(b["y"]) for b in boxes if "y" in b]
    origin = (min(xs) if xs else 0.0, min(ys) if ys else 0.0)
    out = [c for c in (_convert(n, None, (origin, IDENTITY), ctx) for n in nodes) if c]
    return out, ctx.warnings
