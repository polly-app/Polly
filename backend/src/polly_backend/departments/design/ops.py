"""Operations on the design document: validate and apply a batch (all or nothing), and the inverse
of an applied batch. A port of the web's `web/src/shared/design/ops.ts`; both pass
`fixtures/ops.json`. Pure: never changes its input (nodes that do not change keep their object).

Rules both sides keep:
  - Ops run in order against the result of the ones before. Any refusal refuses the batch.
  - `create` may name its node with a temporary id ("$hero"); later ops in the batch use it and
    the result maps it to the real id. A real id given to `create` must be unused.
  - `update` replaces each key it sets; `layout`, `sizing` and a non-null `stroke` merge into the
    current value; lists (fills, effects, padding, paths, a radius list) are replaced.
  - After the batch: groups left with no children are removed (deepest first), then every group is
    refitted to its children's box (deepest first), children keeping their place on screen.

JSON `null` is Python `None`; a key that is absent is JavaScript's `undefined`."""

import json
import math
import re
import secrets
from collections.abc import Callable
from typing import Any

from . import presets


class OpError(ValueError):
    """A refused op, with a plain reason naming it."""


IdGen = Callable[[], str]

_B36 = "0123456789abcdefghijklmnopqrstuvwxyz"


def random_id() -> str:
    """A random id: "n" and ten base-36 characters."""
    return "n" + "".join(_B36[b % 36] for b in secrets.token_bytes(10))


def sequential_ids(prefix: str = "n") -> IdGen:
    """Ids n1, n2, ... (the fixtures' ids)."""
    count = 0

    def gen() -> str:
        nonlocal count
        count += 1
        return f"{prefix}{count}"

    return gen


ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
TEMP_ID = re.compile(r"^\$[A-Za-z0-9_-]{1,40}$")
ASSET = re.compile(r"^[a-f0-9]{64}\.(png|jpg|webp|gif|svg)$")
_PATH_D = re.compile(r"^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$")
_HEX = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
_CONTROL = re.compile(r"[\u0000-\u0008\u000b-\u001f\u007f]")

LIMITS = {
    "batch": 5000,
    "nodes": 20000,
    "pages": 50,
    "refs": 200,
    "name": 120,
    "text": 20000,
    "paints": 8,
    "effects": 8,
    "paths": 64,
    "d": 20000,
    "coord": 1_000_000,
    "size": 100_000,
}

NODE_TYPES = presets.NODE_TYPES
_PARENT_TYPES = ("frame", "group")
_MISSING: Any = object()


def is_parent_type(node_type: str) -> bool:
    return node_type in _PARENT_TYPES


# --- Values -------------------------------------------------------------------------------------


def fail(msg: str):
    raise OpError(msg)


def _is_number(v: object) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def tidy_number(v: float) -> int | float:
    """A whole number as an int (JSON writes 12, as the web does), else the float."""
    if isinstance(v, float) and v.is_integer() and abs(v) < 2**53:
        return int(v)
    return v


def _clamp(v: float, lo: float, hi: float) -> int | float:
    return tidy_number(min(hi, max(lo, v)))


def _js(v: object) -> str:
    """A value as JavaScript's String() writes it, for messages."""
    if v is _MISSING:
        return "undefined"
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, dict):
        return "[object Object]"
    if isinstance(v, list):
        return ",".join(_js(x) for x in v)
    return str(tidy_number(v) if isinstance(v, float) else v)


def num(v: object, what: str, lo: float, hi: float) -> int | float:
    if not _is_number(v):
        fail(f"{what} must be a number")
    return _clamp(v, lo, hi)  # type: ignore[arg-type]


def boolean(v: object, what: str) -> bool:
    if not isinstance(v, bool):
        fail(f"{what} must be true or false")
    return v  # type: ignore[return-value]


def one_of(v: object, what: str, options: tuple[str, ...] | list[str]) -> str:
    if not isinstance(v, str) or v not in options:
        fail(f"{what} must be one of {', '.join(options)}")
    return v  # type: ignore[return-value]


def text(v: object, what: str, limit: int) -> str:
    if not isinstance(v, str):
        fail(f"{what} must be text")
    return _CONTROL.sub("", v)[:limit]  # type: ignore[arg-type]


def color(v: object, what: str = "color") -> str:
    """`#rgb`, `#rrggbb` or `#rrggbbaa`, as lowercase `#rrggbb` (or `#rrggbbaa` when not
    opaque)."""
    if not isinstance(v, str) or not _HEX.match(v):
        fail(f"{what} must be a hex colour like #1a2b3c")
    hexed = v.lower()  # type: ignore[union-attr]
    if len(hexed) == 4:
        hexed = "#" + "".join(c + c for c in hexed[1:])
    if len(hexed) == 9 and hexed.endswith("ff"):
        hexed = hexed[:7]
    return hexed


def normal_angle(deg: float) -> int | float:
    """Degrees into (-180, 180]."""
    a = math.fmod(deg, 360)
    if a > 180:
        a -= 360
    if a <= -180:
        a += 360
    return 0 if a == 0 else tidy_number(a)


def _obj(v: object, what: str) -> dict:
    if not isinstance(v, dict):
        fail(f"{what} must be an object")
    return v  # type: ignore[return-value]


def _arr(v: object, what: str, limit: int) -> list:
    if not isinstance(v, list):
        fail(f"{what} must be a list")
    if len(v) > limit:  # type: ignore[arg-type]
        fail(f"{what} has more than {limit} entries")
    return v  # type: ignore[return-value]


def _only(o: dict, what: str, keys: tuple[str, ...]) -> None:
    for k in o:
        if k not in keys:
            fail(f'{what} has an unknown field "{k}"')


def _or(v: object, fallback: object) -> object:
    """JavaScript's `v ?? fallback`."""
    return fallback if v is None or v is _MISSING else v


def _asset(v: object, what: str) -> str:
    if not isinstance(v, str) or not ASSET.match(v):
        fail(f"{what} must be an asset name from an upload (sha256 and an extension)")
    return v  # type: ignore[return-value]


def _stops(p: dict, what: str) -> list[dict]:
    out = []
    for i, s in enumerate(_arr(p.get("stops", _MISSING), f"{what}.stops", 16)):
        o = _obj(s, f"{what}.stops[{i}]")
        _only(o, f"{what}.stops[{i}]", ("at", "color"))
        out.append(
            {
                "at": num(o.get("at", _MISSING), f"{what}.stops[{i}].at", 0, 1),
                "color": color(o.get("color", _MISSING), f"{what}.stops[{i}].color"),
            }
        )
    return out


def paint(v: object, what: str) -> dict:
    p = _obj(v, what)
    kind = one_of(p.get("type", _MISSING), f"{what}.type", ("solid", "linear", "radial", "image"))
    visible = True if "visible" not in p else boolean(p["visible"], f"{what}.visible")
    opacity = 1 if "opacity" not in p else num(p["opacity"], f"{what}.opacity", 0, 1)
    if kind == "solid":
        _only(p, what, ("type", "color", "opacity", "visible"))
        return {"type": kind, "color": color(p.get("color", _MISSING), f"{what}.color"), "opacity": opacity, "visible": visible}
    if kind == "linear":
        _only(p, what, ("type", "angle", "stops", "opacity", "visible"))
        s = _stops(p, what)
        if len(s) < 2:
            fail(f"{what}.stops needs at least two stops")
        angle = 180 if "angle" not in p else num(p["angle"], f"{what}.angle", -100000, 100000)
        return {"type": kind, "angle": normal_angle(angle), "stops": s, "opacity": opacity, "visible": visible}
    if kind == "radial":
        _only(p, what, ("type", "stops", "opacity", "visible"))
        s = _stops(p, what)
        if len(s) < 2:
            fail(f"{what}.stops needs at least two stops")
        return {"type": kind, "stops": s, "opacity": opacity, "visible": visible}
    _only(p, what, ("type", "asset", "fit", "visible"))
    fit = "cover" if "fit" not in p else one_of(p["fit"], f"{what}.fit", ("cover", "contain", "fill", "tile"))
    return {"type": kind, "asset": _asset(p.get("asset", _MISSING), f"{what}.asset"), "fit": fit, "visible": visible}


def _stroke(v: object, current: object, what: str) -> dict | None:
    if v is None:
        return None
    s = _obj(v, what)
    _only(s, what, ("color", "width", "align", "dashed"))
    base = current if isinstance(current, dict) else {"color": "#000000", "width": 1, "align": "inside", "dashed": False}
    m = {**base, **s}
    return {
        "color": color(m.get("color", _MISSING), f"{what}.color"),
        "width": num(m.get("width", _MISSING), f"{what}.width", 0, 1000),
        "align": one_of(m.get("align", _MISSING), f"{what}.align", ("inside", "center", "outside")),
        "dashed": boolean(m.get("dashed", _MISSING), f"{what}.dashed"),
    }


def _effect(v: object, what: str) -> dict:
    e = _obj(v, what)
    kind = one_of(
        e.get("type", _MISSING), f"{what}.type", ("drop-shadow", "inner-shadow", "layer-blur", "background-blur")
    )
    visible = True if "visible" not in e else boolean(e["visible"], f"{what}.visible")
    if kind in ("layer-blur", "background-blur"):
        _only(e, what, ("type", "blur", "visible"))
        return {"type": kind, "blur": num(_or(e.get("blur"), 4), f"{what}.blur", 0, 1000), "visible": visible}
    _only(e, what, ("type", "x", "y", "blur", "spread", "color", "visible"))
    return {
        "type": kind,
        "x": num(_or(e.get("x"), 0), f"{what}.x", -10000, 10000),
        "y": num(_or(e.get("y"), 4), f"{what}.y", -10000, 10000),
        "blur": num(_or(e.get("blur"), 8), f"{what}.blur", 0, 1000),
        "spread": num(_or(e.get("spread"), 0), f"{what}.spread", -1000, 1000),
        "color": color(_or(e.get("color"), "#00000040"), f"{what}.color"),
        "visible": visible,
    }


def _radius(v: object, what: str):
    if isinstance(v, list):
        if len(v) != 4:
            fail(f"{what} must be one number or four")
        return [num(r, f"{what}[{i}]", 0, LIMITS["size"]) for i, r in enumerate(v)]
    return num(v, what, 0, LIMITS["size"])


def _layout(v: object, current: object, what: str) -> dict:
    lay = _obj(v, what)
    _only(lay, what, ("mode", "gap", "padding", "align", "justify", "wrap"))
    m = {**(current if isinstance(current, dict) else {}), **lay}
    pad = m.get("padding", _MISSING)
    if _is_number(pad):
        p = num(pad, f"{what}.padding", 0, LIMITS["size"])
        padding = [p, p, p, p]
    else:
        items = _arr(pad, f"{what}.padding", 4)
        if len(items) != 4:
            fail(f"{what}.padding must be one number or four (top, right, bottom, left)")
        padding = [num(x, f"{what}.padding[{i}]", 0, LIMITS["size"]) for i, x in enumerate(items)]
    return {
        "mode": one_of(m.get("mode", _MISSING), f"{what}.mode", ("none", "row", "column")),
        "gap": num(m.get("gap", _MISSING), f"{what}.gap", -LIMITS["size"], LIMITS["size"]),
        "padding": padding,
        "align": one_of(m.get("align", _MISSING), f"{what}.align", ("start", "center", "end", "stretch")),
        "justify": one_of(m.get("justify", _MISSING), f"{what}.justify", ("start", "center", "end", "space-between")),
        "wrap": boolean(m.get("wrap", _MISSING), f"{what}.wrap"),
    }


def _sizing(v: object, current: object, what: str) -> dict:
    s = _obj(v, what)
    _only(s, what, ("h", "v"))
    m = {**(current if isinstance(current, dict) else {}), **s}
    modes = ("fixed", "hug", "fill")
    return {"h": one_of(m.get("h", _MISSING), f"{what}.h", modes), "v": one_of(m.get("v", _MISSING), f"{what}.v", modes)}


def _path(v: object, what: str) -> dict:
    p = _obj(v, what)
    _only(p, what, ("d", "fill", "stroke", "strokeWidth", "cap", "join", "fillRule"))
    d = p.get("d", _MISSING)
    if not isinstance(d, str):
        fail(f"{what}.d must be path data")
    if len(d) > LIMITS["d"] or not _PATH_D.match(d):
        fail(f"{what}.d must be SVG path data (letters MLHVCSQTAZ and numbers)")

    def paint_of(c: object, key: str, fallback: str) -> str:
        value = fallback if c is _MISSING else c
        return value if value in ("none", "current") else color(value, f"{what}.{key}")  # type: ignore[return-value]

    return {
        "d": d.strip(),
        "fill": paint_of(p.get("fill", _MISSING), "fill", "current"),
        "stroke": paint_of(p.get("stroke", _MISSING), "stroke", "none"),
        "strokeWidth": num(_or(p.get("strokeWidth"), 0), f"{what}.strokeWidth", 0, 1000),
        "cap": one_of(_or(p.get("cap"), "butt"), f"{what}.cap", ("butt", "round", "square")),
        "join": one_of(_or(p.get("join"), "miter"), f"{what}.join", ("miter", "round", "bevel")),
        "fillRule": one_of(_or(p.get("fillRule"), "nonzero"), f"{what}.fillRule", ("nonzero", "evenodd")),
    }


def _view_box(v: object, _c: object, w: str) -> list:
    items = _arr(v, w, 4)
    if len(items) != 4:
        fail(f"{w} must be four numbers (x, y, width, height)")
    box = [num(n, f"{w}[{i}]", -LIMITS["coord"], LIMITS["coord"]) for i, n in enumerate(items)]
    if box[2] <= 0 or box[3] <= 0:
        fail(f"{w} needs a width and height above 0")
    return box


def _weight(v: object, _c: object, w: str) -> int:
    return int(min(900, max(100, math.floor(num(v, w, 100, 900) / 100 + 0.5) * 100)))


Check = Callable[[object, object, str], object]
_ALL = "all"

# Every property a node may have set, which types have it, and how it is checked.
PROPS: dict[str, tuple[tuple[str, ...] | str, Check]] = {
    "name": (_ALL, lambda v, _c, w: text(v, w, LIMITS["name"]).strip()),
    "x": (_ALL, lambda v, _c, w: num(v, w, -LIMITS["coord"], LIMITS["coord"])),
    "y": (_ALL, lambda v, _c, w: num(v, w, -LIMITS["coord"], LIMITS["coord"])),
    "w": (_ALL, lambda v, _c, w: num(v, w, 0, LIMITS["size"])),
    "h": (_ALL, lambda v, _c, w: num(v, w, 0, LIMITS["size"])),
    "rotation": (_ALL, lambda v, _c, w: normal_angle(num(v, w, -100000, 100000))),
    "flipX": (("frame", "rect", "ellipse", "line", "text", "image", "vector"), lambda v, _c, w: boolean(v, w)),
    "flipY": (("frame", "rect", "ellipse", "line", "text", "image", "vector"), lambda v, _c, w: boolean(v, w)),
    "visible": (_ALL, lambda v, _c, w: boolean(v, w)),
    "locked": (_ALL, lambda v, _c, w: boolean(v, w)),
    "opacity": (_ALL, lambda v, _c, w: num(v, w, 0, 1)),
    "sizing": (_ALL, _sizing),
    "absolute": (_ALL, lambda v, _c, w: boolean(v, w)),
    "effects": (
        ("frame", "rect", "ellipse", "line", "text", "image", "vector"),
        lambda v, _c, w: [_effect(e, f"{w}[{i}]") for i, e in enumerate(_arr(v, w, LIMITS["effects"]))],
    ),
    "fills": (
        ("frame", "rect", "ellipse", "text"),
        lambda v, _c, w: [paint(p, f"{w}[{i}]") for i, p in enumerate(_arr(v, w, LIMITS["paints"]))],
    ),
    "stroke": (("frame", "rect", "ellipse", "line", "image"), _stroke),
    "radius": (("frame", "rect", "image"), lambda v, _c, w: _radius(v, w)),
    "clip": (("frame",), lambda v, _c, w: boolean(v, w)),
    "layout": (("frame",), _layout),
    "arrowStart": (("line",), lambda v, _c, w: one_of(v, w, ("none", "arrow"))),
    "arrowEnd": (("line",), lambda v, _c, w: one_of(v, w, ("none", "arrow"))),
    "text": (("text",), lambda v, _c, w: text(v, w, LIMITS["text"])),
    "font": (("text",), lambda v, _c, w: text(v, w, 80).strip()),
    "size": (("text",), lambda v, _c, w: num(v, w, 1, 1000)),
    "weight": (("text",), _weight),
    "italic": (("text",), lambda v, _c, w: boolean(v, w)),
    "lineHeight": (("text",), lambda v, _c, w: num(v, w, 0, 2000)),
    "letterSpacing": (("text",), lambda v, _c, w: num(v, w, -100, 100)),
    "align": (("text",), lambda v, _c, w: one_of(v, w, ("left", "center", "right", "justify"))),
    "valign": (("text",), lambda v, _c, w: one_of(v, w, ("top", "middle", "bottom"))),
    "decoration": (("text",), lambda v, _c, w: one_of(v, w, ("none", "underline", "strike"))),
    "case": (("text",), lambda v, _c, w: one_of(v, w, ("none", "upper", "lower", "title"))),
    "asset": (("image",), lambda v, _c, w: "" if v == "" else _asset(v, w)),
    "fit": (("image",), lambda v, _c, w: one_of(v, w, ("cover", "contain", "fill"))),
    "viewBox": (("vector",), _view_box),
    "paths": (
        ("vector",),
        lambda v, _c, w: [_path(p, f"{w}[{i}]") for i, p in enumerate(_arr(v, w, LIMITS["paths"]))],
    ),
    "color": (("vector",), lambda v, _c, w: color(v, w)),
}


def props_of(node_type: str) -> list[str]:
    """The properties a node of `node_type` may carry (besides id, type, parent and children)."""
    return [k for k, (types, _) in PROPS.items() if types == _ALL or node_type in types]


def set_props(node: dict, changes: dict, what: str) -> dict:
    out = dict(node)
    for key, value in changes.items():
        if key in ("id", "type", "parent", "children"):
            fail(f'{what}: "{key}" cannot be set (use move or reorder)')
        prop = PROPS.get(key)
        if prop is None:
            fail(f'{what}: unknown property "{key}"')
        types, check = prop  # type: ignore[misc]
        if types != _ALL and node["type"] not in types:
            fail(f'{what}: a {node["type"]} has no "{key}"')
        out[key] = check(value, out.get(key), f"{what}: {key}")
    if out["type"] == "line":
        out["h"] = 0
    if out["type"] == "group" and out.get("rotation") != 0:
        fail(f"{what}: groups do not rotate; rotate the layers inside")
    return out


# --- The document -------------------------------------------------------------------------------


def empty_doc(name: str = "Untitled", page_id: str = "page-1") -> dict:
    """A new empty document with one page."""
    return {
        "schema": 1,
        "name": name,
        "pages": [{"id": page_id, "name": "Page 1", "background": "#f5f5f5", "children": []}],
        "nodes": {},
        "references": [],
    }


def find_page(doc: dict, page_id: str) -> dict | None:
    return next((p for p in doc["pages"] if p["id"] == page_id), None)


def is_page(doc: dict, page_id: str) -> bool:
    return find_page(doc, page_id) is not None


def children_of(doc: dict, parent: str) -> list[str] | None:
    """The children list of a page or a frame/group, or None."""
    page = find_page(doc, parent)
    if page is not None:
        return page["children"]
    node = doc["nodes"].get(parent)
    return node["children"] if node is not None and is_parent_type(node["type"]) else None


def page_of(doc: dict, node_id: str) -> dict | None:
    """The page a node is on."""
    at: str | None = node_id
    for _ in range(10000):
        if not at:
            break
        page = find_page(doc, at)
        if page is not None:
            return page
        node = doc["nodes"].get(at)
        at = node["parent"] if node else None
    return None


def subtree(doc: dict, node_id: str) -> list[str]:
    """The node and everything under it, parents before children."""
    out: list[str] = []
    stack = [node_id]
    while stack:
        n = stack.pop()
        out.append(n)
        node = doc["nodes"].get(n)
        if node is not None and is_parent_type(node["type"]):
            stack.extend(reversed(node["children"]))
    return out


def is_within(doc: dict, node_id: str, ancestor: str) -> bool:
    """Whether `node_id` is `ancestor` or under it."""
    at: str | None = node_id
    for _ in range(10000):
        if not at:
            break
        if at == ancestor:
            return True
        node = doc["nodes"].get(at)
        at = node["parent"] if node else None
    return False


def depth_of(doc: dict, node_id: str) -> int:
    """Depth below the page (top-level nodes are 0)."""
    d = 0
    node = doc["nodes"].get(node_id)
    at = node["parent"] if node else None
    while at and at in doc["nodes"]:
        d += 1
        at = doc["nodes"][at]["parent"]
    return d


# --- Applying -----------------------------------------------------------------------------------


class _Draft:
    """A working copy: copies a node, page or list once, on first write."""

    def __init__(self, doc: dict) -> None:
        self.doc = dict(doc)
        self._nodes_copied = False
        self._touched: set[str] = set()
        self._pages_copied = False
        self._page_touched: set[str] = set()
        self.ids: dict[str, str] = {}
        self.count = len(doc["nodes"])

    def node(self, node_id: str) -> dict | None:
        return self.doc["nodes"].get(node_id)

    def _copy_nodes(self) -> None:
        if not self._nodes_copied:
            self.doc["nodes"] = dict(self.doc["nodes"])
            self._nodes_copied = True

    def writable(self, node_id: str) -> dict:
        """The node, copied for writing (children copied too)."""
        self._copy_nodes()
        if node_id not in self._touched:
            copy = dict(self.doc["nodes"][node_id])
            if is_parent_type(copy["type"]):
                copy["children"] = list(copy["children"])
            self.doc["nodes"][node_id] = copy
            self._touched.add(node_id)
        return self.doc["nodes"][node_id]

    def put(self, node: dict) -> None:
        self._copy_nodes()
        self.doc["nodes"][node["id"]] = node
        self._touched.add(node["id"])

    def remove(self, node_id: str) -> None:
        self._copy_nodes()
        self.doc["nodes"].pop(node_id, None)
        self._touched.discard(node_id)

    def pages(self) -> list[dict]:
        if not self._pages_copied:
            self.doc["pages"] = list(self.doc["pages"])
            self._pages_copied = True
        return self.doc["pages"]

    def page(self, page_id: str) -> dict:
        pages = self.pages()
        i = next(k for k, p in enumerate(pages) if p["id"] == page_id)
        if page_id not in self._page_touched:
            pages[i] = {**pages[i], "children": list(pages[i]["children"])}
            self._page_touched.add(page_id)
        return pages[i]

    def has_page(self, page_id: str) -> bool:
        return any(p["id"] == page_id for p in self.doc["pages"])

    def kids(self, parent: str) -> list[str]:
        """A writable children list of a page or a frame/group."""
        if self.has_page(parent):
            return self.page(parent)["children"]
        return self.writable(parent)["children"]

    def resolve(self, value: object, what: str) -> str:
        if not isinstance(value, str):
            fail(f"{what} must be an id")
        if value.startswith("$"):  # type: ignore[union-attr]
            found = self.ids.get(value)  # type: ignore[arg-type]
            if found is None:
                fail(f'{what}: "{value}" was not created earlier in this batch')
            return found  # type: ignore[return-value]
        return value  # type: ignore[return-value]


def _insert_at(items: list[str], node_id: str, index: object) -> None:
    if index is _MISSING:
        items.append(node_id)
        return
    i = max(0, min(len(items), math.trunc(index)))  # type: ignore[arg-type]
    items.insert(i, node_id)


def _check_index(index: object, what: str) -> None:
    if index is not _MISSING and not _is_number(index):
        fail(f"{what}: index must be a number")


def _parent_for(d: _Draft, parent: str, what: str) -> None:
    if d.has_page(parent):
        return
    node = d.node(parent)
    if node is None:
        fail(f'{what}: there is no page or layer "{parent}"')
    if not is_parent_type(node["type"]):  # type: ignore[index]
        fail(f"{what}: a {node['type']} cannot hold layers; use a frame or a group")  # type: ignore[index]


def _unique_id(d: _Draft, gen: IdGen) -> str:
    for _ in range(100):
        new = gen()
        if d.node(new) is None and not d.has_page(new) and new not in d.ids.values():
            return new
    return fail("could not make a new id")


def _create(d: _Draft, value: object, parent_id: str, index: object, gen: IdGen, what: str) -> str:
    raw = _obj(value, f"{what}: node")
    kind = one_of(raw.get("type", _MISSING), f"{what}: node.type", NODE_TYPES)
    _parent_for(d, parent_id, what)
    _check_index(index, what)
    if d.count >= LIMITS["nodes"]:
        fail(f"{what}: the file has the most layers it can hold ({LIMITS['nodes']})")

    given = raw.get("id", _MISSING)
    if given is _MISSING:
        new_id = _unique_id(d, gen)
    elif isinstance(given, str) and TEMP_ID.match(given):
        if d.ids.get(given):
            fail(f'{what}: "{given}" is used twice in this batch')
        new_id = _unique_id(d, gen)
        d.ids[given] = new_id
    elif isinstance(given, str) and ID.match(given):
        if d.node(given) is not None or d.has_page(given):
            fail(f'{what}: the id "{given}" is taken')
        new_id = given
    else:
        new_id = fail(f"{what}: node.id must be letters, digits, - or _ (or a temporary $name)")

    changes = {k: v for k, v in raw.items() if k not in ("id", "type", "children")}
    if "parent" in changes:
        fail(f"{what}: give the parent on the op, not on the node")
    fresh = {**presets.defaults(kind), "id": new_id, "type": kind, "name": "", "parent": parent_id}
    node = set_props(fresh, changes, what)
    if not node["name"]:
        said = node.get("text", "").strip() if kind == "text" else ""
        node = {**node, "name": said[:40] if said else presets.type_name(kind)}
    d.put(node)
    d.count += 1
    _insert_at(d.kids(parent_id), new_id, index)

    if "children" in raw:
        if not is_parent_type(kind):
            fail(f"{what}: a {kind} cannot hold children")
        for i, child in enumerate(_arr(raw["children"], f"{what}: node.children", LIMITS["batch"])):
            _create(d, child, new_id, _MISSING, gen, f"{what} child {i}")
    return new_id


def _remove_from(d: _Draft, parent: str, node_id: str) -> None:
    items = d.kids(parent)
    if node_id in items:
        items.remove(node_id)


def _delete_node(d: _Draft, node_id: str) -> None:
    node = d.node(node_id)
    assert node is not None
    for n in subtree(d.doc, node_id):
        d.remove(n)
        d.count -= 1
    _remove_from(d, node["parent"], node_id)


def _new_id(d: _Draft, value: object, gen: IdGen, what: str, field: str, taken: bool) -> str:
    if value is _MISSING:
        return _unique_id(d, gen)
    if isinstance(value, str) and TEMP_ID.match(value):
        if d.ids.get(value):
            fail(f'{what}: "{value}" is used twice in this batch')
        new_id = _unique_id(d, gen)
        d.ids[value] = new_id
        return new_id
    if isinstance(value, str) and ID.match(value):
        if taken:
            fail(f'{what}: the id "{value}" is taken')
        return value
    return fail(f"{what}: {field} must be letters, digits, - or _")


def _apply_one(d: _Draft, op: object, gen: IdGen, i: int) -> None:
    o = _obj(op, f"op {i}")
    kind = o.get("op", _MISSING)
    what = f"op {i} ({_js(kind)})"
    get = o.get
    if kind == "create":
        _only(o, what, ("op", "parent", "index", "node"))
        _create(d, get("node", _MISSING), d.resolve(get("parent", _MISSING), f"{what}: parent"), get("index", _MISSING), gen, what)
    elif kind == "update":
        _only(o, what, ("op", "id", "set"))
        node_id = d.resolve(get("id", _MISSING), f"{what}: id")
        if d.node(node_id) is None:
            fail(f'{what}: there is no layer "{node_id}"')
        changes = _obj(get("set", _MISSING), f"{what}: set")
        node = d.writable(node_id)
        node.update(set_props(node, changes, f"{what} {node_id}"))
    elif kind == "delete":
        _only(o, what, ("op", "id"))
        node_id = d.resolve(get("id", _MISSING), f"{what}: id")
        if d.node(node_id) is None:
            fail(f'{what}: there is no layer "{node_id}"')
        _delete_node(d, node_id)
    elif kind == "move":
        _only(o, what, ("op", "id", "parent", "index"))
        node_id = d.resolve(get("id", _MISSING), f"{what}: id")
        parent = d.resolve(get("parent", _MISSING), f"{what}: parent")
        index = get("index", _MISSING)
        _check_index(index, what)
        node = d.node(node_id)
        if node is None:
            fail(f'{what}: there is no layer "{node_id}"')
        _parent_for(d, parent, what)
        if is_within(d.doc, parent, node_id):
            fail(f"{what}: a layer cannot go inside itself")
        _remove_from(d, node["parent"], node_id)  # type: ignore[index]
        d.writable(node_id)["parent"] = parent
        _insert_at(d.kids(parent), node_id, index)
    elif kind == "reorder":
        _only(o, what, ("op", "parent", "children"))
        parent = d.resolve(get("parent", _MISSING), f"{what}: parent")
        _parent_for(d, parent, what)
        want = [
            d.resolve(c, f"{what}: children[{k}]")
            for k, c in enumerate(_arr(get("children", _MISSING), f"{what}: children", LIMITS["nodes"]))
        ]
        have = children_of(d.doc, parent) or []
        if len(want) != len(have) or len(set(want)) != len(want) or any(c not in have for c in want):
            fail(f"{what}: children must be the same layers in a new order")
        items = d.kids(parent)
        items[:] = want
    elif kind == "page.create":
        _only(o, what, ("op", "page", "index"))
        index = get("index", _MISSING)
        _check_index(index, what)
        p = _obj(get("page", _MISSING), f"{what}: page")
        _only(p, f"{what}: page", ("id", "name", "background"))
        if len(d.doc["pages"]) >= LIMITS["pages"]:
            fail(f"{what}: a file holds at most {LIMITS['pages']} pages")
        given = p.get("id", _MISSING)
        taken = isinstance(given, str) and (d.node(given) is not None or d.has_page(given))
        page_id = _new_id(d, given, gen, what, "page.id", taken)
        n = len(d.doc["pages"]) + 1
        name = f"Page {n}" if "name" not in p else (text(p["name"], f"{what}: name", LIMITS["name"]).strip() or f"Page {n}")
        background = "#f5f5f5" if "background" not in p else color(p["background"], f"{what}: background")
        pages = d.pages()
        at = len(pages) if index is _MISSING else max(0, min(len(pages), math.trunc(index)))
        pages.insert(at, {"id": page_id, "name": name, "background": background, "children": []})
    elif kind == "page.update":
        _only(o, what, ("op", "id", "set"))
        page_id = d.resolve(get("id", _MISSING), f"{what}: id")
        if not d.has_page(page_id):
            fail(f'{what}: there is no page "{page_id}"')
        changes = _obj(get("set", _MISSING), f"{what}: set")
        _only(changes, f"{what}: set", ("name", "background"))
        page = d.page(page_id)
        if "name" in changes:
            page["name"] = text(changes["name"], f"{what}: name", LIMITS["name"]).strip() or page["name"]
        if "background" in changes:
            page["background"] = color(changes["background"], f"{what}: background")
    elif kind == "page.delete":
        _only(o, what, ("op", "id"))
        page_id = d.resolve(get("id", _MISSING), f"{what}: id")
        page = find_page(d.doc, page_id)
        if page is None:
            fail(f'{what}: there is no page "{page_id}"')
        if len(d.doc["pages"]) == 1:
            fail(f"{what}: a file keeps at least one page")
        for child in list(page["children"]):  # type: ignore[index]
            _delete_node(d, child)
        pages = d.pages()
        del pages[next(k for k, x in enumerate(pages) if x["id"] == page_id)]
    elif kind == "page.move":
        _only(o, what, ("op", "id", "index"))
        page_id = d.resolve(get("id", _MISSING), f"{what}: id")
        index = get("index", _MISSING)
        _check_index(index, what)
        pages = d.pages()
        start = next((k for k, x in enumerate(pages) if x["id"] == page_id), -1)
        if start < 0:
            fail(f'{what}: there is no page "{page_id}"')
        page = pages.pop(start)
        at = len(pages) if index is _MISSING else index
        pages.insert(max(0, min(len(pages), math.trunc(at))), page)
    elif kind == "ref.add":
        _only(o, what, ("op", "ref", "index"))
        index = get("index", _MISSING)
        _check_index(index, what)
        if len(d.doc["references"]) >= LIMITS["refs"]:
            fail(f"{what}: a file holds at most {LIMITS['refs']} references")
        r = _obj(get("ref", _MISSING), f"{what}: ref")
        _only(r, f"{what}: ref", ("id", "kind", "title", "note", "asset", "url", "itemId"))
        ref_kind = one_of(r.get("kind", _MISSING), f"{what}: ref.kind", ("image", "link", "design"))
        given = r.get("id", _MISSING)
        if given is _MISSING:
            ref_id = _unique_id(d, gen)
        elif isinstance(given, str) and TEMP_ID.match(given):
            ref_id = _unique_id(d, gen)
            d.ids[given] = ref_id
        elif isinstance(given, str) and ID.match(given) and not any(x["id"] == given for x in d.doc["references"]):
            ref_id = given
        else:
            ref_id = fail(f"{what}: ref.id is taken or not valid")
        ref = _ref_fields({"id": ref_id, "kind": ref_kind, "title": "", "note": ""}, r, what)
        refs = list(d.doc["references"])
        at = len(refs) if index is _MISSING else max(0, min(len(refs), math.trunc(index)))
        refs.insert(at, ref)
        d.doc["references"] = refs
    elif kind == "ref.update":
        _only(o, what, ("op", "id", "set"))
        ref_id = d.resolve(get("id", _MISSING), f"{what}: id")
        at = next((k for k, x in enumerate(d.doc["references"]) if x["id"] == ref_id), -1)
        if at < 0:
            fail(f'{what}: there is no reference "{ref_id}"')
        changes = _obj(get("set", _MISSING), f"{what}: set")
        _only(changes, f"{what}: set", ("title", "note", "asset", "url", "itemId"))
        refs = list(d.doc["references"])
        refs[at] = _ref_fields(refs[at], changes, what)
        d.doc["references"] = refs
    elif kind == "ref.remove":
        _only(o, what, ("op", "id"))
        ref_id = d.resolve(get("id", _MISSING), f"{what}: id")
        if not any(x["id"] == ref_id for x in d.doc["references"]):
            fail(f'{what}: there is no reference "{ref_id}"')
        d.doc["references"] = [x for x in d.doc["references"] if x["id"] != ref_id]
    elif kind == "doc.update":
        _only(o, what, ("op", "set"))
        changes = _obj(get("set", _MISSING), f"{what}: set")
        _only(changes, f"{what}: set", ("name",))
        if "name" in changes:
            d.doc["name"] = text(changes["name"], f"{what}: name", LIMITS["name"]).strip() or d.doc["name"]
    else:
        fail(f'op {i}: unknown op "{_js(kind)}"')


def _ref_fields(base: dict, changes: dict, what: str) -> dict:
    out = dict(base)
    if "title" in changes:
        out["title"] = text(changes["title"], f"{what}: title", LIMITS["name"]).strip()
    if "note" in changes:
        out["note"] = text(changes["note"], f"{what}: note", 2000)
    if "asset" in changes:
        out["asset"] = _asset(changes["asset"], f"{what}: asset")
    if "url" in changes:
        out["url"] = text(changes["url"], f"{what}: url", 2000).strip()
    if "itemId" in changes:
        out["itemId"] = text(changes["itemId"], f"{what}: itemId", 80).strip()
    if out["kind"] == "image" and not out.get("asset"):
        fail(f"{what}: an image reference needs an asset")
    if out["kind"] == "link" and not out.get("url"):
        fail(f"{what}: a link reference needs a url")
    if out["kind"] == "design" and not out.get("itemId"):
        fail(f"{what}: a design reference needs an itemId")
    return out


# --- After a batch --------------------------------------------------------------------------------


def bounds_in_parent(n: dict) -> dict:
    """The axis-aligned box of a node in its parent's space, rotation included."""
    if not n.get("rotation"):
        return {"x": n["x"], "y": n["y"], "w": n["w"], "h": n["h"]}
    r = n["rotation"] * math.pi / 180
    c = abs(math.cos(r))
    s = abs(math.sin(r))
    w = n["w"] * c + n["h"] * s
    h = n["w"] * s + n["h"] * c
    cx = n["x"] + n["w"] / 2
    cy = n["y"] + n["h"] / 2
    return {"x": cx - w / 2, "y": cy - h / 2, "w": w, "h": h}


def tidy(v: float) -> int | float:
    """Rounds away float noise from refits (1e-6 px), half up like JavaScript's Math.round."""
    return tidy_number(math.floor(v * 1e6 + 0.5) / 1e6)


def _settle(d: _Draft) -> None:
    # Empty groups go, deepest first, repeatedly (a group may empty its parent group).
    while True:
        empty = [n for n in d.doc["nodes"].values() if n["type"] == "group" and not n["children"]]
        if not empty:
            break
        empty.sort(key=lambda n: (-depth_of(d.doc, n["id"]), n["id"]))
        for g in empty:
            if d.node(g["id"]) is not None:
                _delete_node(d, g["id"])
    groups = sorted(
        (n["id"] for n in d.doc["nodes"].values() if n["type"] == "group"),
        key=lambda gid: (-depth_of(d.doc, gid), gid),
    )
    for gid in groups:
        g = d.node(gid)
        assert g is not None
        boxes = [bounds_in_parent(d.node(c)) for c in g["children"]]  # type: ignore[arg-type]
        x0 = min(b["x"] for b in boxes)
        y0 = min(b["y"] for b in boxes)
        x1 = max(b["x"] + b["w"] for b in boxes)
        y1 = max(b["y"] + b["h"] for b in boxes)
        dx, dy = tidy(x0), tidy(y0)
        w, h = tidy(x1 - x0), tidy(y1 - y0)
        if dx == 0 and dy == 0 and w == g["w"] and h == g["h"]:
            continue
        if dx != 0 or dy != 0:
            for c in g["children"]:
                child = d.writable(c)
                child["x"] = tidy(child["x"] - dx)
                child["y"] = tidy(child["y"] - dy)
        wg = d.writable(gid)
        wg["x"] = tidy(g["x"] + dx)
        wg["y"] = tidy(g["y"] + dy)
        wg["w"] = w
        wg["h"] = h


def apply_ops(doc: dict, ops: object, gen: IdGen = random_id) -> tuple[dict, dict[str, str]]:
    """Applies a batch: (the new document, temporary ids to real ones). Raises `OpError` with a
    plain reason (naming the op) and changes nothing when any op is refused."""
    if not isinstance(ops, list):
        fail("ops must be a list")
    if len(ops) > LIMITS["batch"]:  # type: ignore[arg-type]
        fail(f"a batch holds at most {LIMITS['batch']} ops")
    d = _Draft(doc)
    for i, op in enumerate(ops):  # type: ignore[arg-type]
        _apply_one(d, op, gen, i)
    _settle(d)
    return d.doc, d.ids


# --- Real ids for a batch ------------------------------------------------------------------------


def materialize(doc: dict, batch: object, gen: IdGen = random_id) -> tuple[object, dict[str, str]]:
    """The batch with a real id on everything it creates (nodes, nested children, pages,
    references) and every temporary "$id" it names replaced by that id, and the map of
    temporary ids to real ones. Applying the result gives the same document with any id
    generator, so it is what gets published. Like the web's `materialize` (`sync.ts`), but in
    order: a temporary id named before its create stays as it is, and `apply_ops` refuses it as
    it would have. Anything malformed is left for `apply_ops` to refuse. Pure."""
    if not isinstance(batch, list):
        return batch, {}
    ids: dict[str, str] = {}
    used = set(doc["nodes"]) | {p["id"] for p in doc["pages"]} | {r["id"] for r in doc["references"]}

    def new() -> str:
        for _ in range(100):
            made = gen()
            if made not in used:
                used.add(made)
                return made
        return fail("could not make a new id")

    def fresh(given: object) -> object:
        if given is _MISSING:
            return new()
        if isinstance(given, str) and TEMP_ID.match(given):
            if given in ids:
                return given  # used twice: left for apply_ops to refuse
            ids[given] = new()
            return ids[given]
        return given  # a real id (or something apply_ops refuses)

    def real(value: object) -> object:
        return ids.get(value, value) if isinstance(value, str) else value

    def node(raw: object) -> object:
        if not isinstance(raw, dict):
            return raw
        out = dict(raw)
        out["id"] = fresh(raw.get("id", _MISSING))
        if isinstance(raw.get("children"), list):
            out["children"] = [node(c) for c in raw["children"]]
        return out

    def keyed(op: dict, key: str) -> dict:
        part = op.get(key)
        if not isinstance(part, dict):
            return op
        return {**op, key: {**part, "id": fresh(part.get("id", _MISSING))}}

    out: list = []
    for op in batch:
        if not isinstance(op, dict):
            out.append(op)
            continue
        kind = op.get("op")
        o = dict(op)
        # References to temporary ids created earlier in the batch (a create's own node id is
        # handed out below, after its parent is read, as `apply_ops` does).
        for key in ("id", "parent") if kind != "create" else ("parent",):
            if key in o:
                o[key] = real(o[key])
        if kind == "reorder" and isinstance(o.get("children"), list):
            o["children"] = [real(c) for c in o["children"]]
        if kind == "create" and "node" in o:
            o["node"] = node(o["node"])
        elif kind == "page.create":
            o = keyed(o, "page")
        elif kind == "ref.add":
            o = keyed(o, "ref")
        out.append(o)
    return out, ids


# --- Inverse --------------------------------------------------------------------------------------


def same(a: object, b: object) -> bool:
    """Deep equality as JSON sees it (true is not 1)."""
    if isinstance(a, bool) or isinstance(b, bool):
        return type(a) is type(b) and a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b, strict=True))
    if isinstance(a, dict | list) or isinstance(b, dict | list):
        return False
    return a == b


def clone(v: Any) -> Any:
    return json.loads(json.dumps(v))


def _order_key(doc: dict, node_id: str) -> int:
    node = doc["nodes"].get(node_id)
    if node is None:
        return 0
    kids = children_of(doc, node["parent"]) or []
    return kids.index(node_id) if node_id in kids else 0


def inverse_ops(before: dict, after: dict) -> list[dict]:
    """The ops that take `after` back to `before`, where `after` came from `before` by
    `apply_ops`. Works from the difference of the two, so it covers removed groups and refits."""
    out: list[dict] = []
    pages_before = {p["id"]: p for p in before["pages"]}
    pages_after = {p["id"]: p for p in after["pages"]}

    for i, p in enumerate(before["pages"]):
        if p["id"] not in pages_after:
            out.append({"op": "page.create", "page": {"id": p["id"], "name": p["name"], "background": p["background"]}, "index": i})

    removed = {nid for nid in before["nodes"] if nid not in after["nodes"]}

    def rebuild(nid: str) -> dict:
        node = {k: v for k, v in before["nodes"][nid].items() if k not in ("children", "parent")}
        node = clone(node)
        kids = before["nodes"][nid].get("children")
        if kids:
            nested = [rebuild(c) for c in kids if c in removed]
            if nested:
                node["children"] = nested
        return node

    roots = [nid for nid in removed if before["nodes"][nid]["parent"] not in removed]
    roots.sort(key=lambda nid: (depth_of(before, nid), _order_key(before, nid)))
    for nid in roots:
        out.append({"op": "create", "parent": before["nodes"][nid]["parent"], "node": rebuild(nid)})

    moved = [
        nid for nid in before["nodes"] if nid in after["nodes"] and after["nodes"][nid]["parent"] != before["nodes"][nid]["parent"]
    ]
    for nid in moved:
        page = page_of(before, nid)
        if page is not None and before["nodes"][nid]["parent"] != page["id"]:
            out.append({"op": "move", "id": nid, "parent": page["id"]})
    for nid in moved:
        out.append({"op": "move", "id": nid, "parent": before["nodes"][nid]["parent"]})

    for nid, node in after["nodes"].items():
        if nid in before["nodes"]:
            continue
        parent = node["parent"]
        if parent in after["nodes"] and parent not in before["nodes"]:
            continue
        out.append({"op": "delete", "id": nid})

    for nid, b in before["nodes"].items():
        a = after["nodes"].get(nid)
        if a is None or a is b:
            continue
        changes = {}
        for k in props_of(b["type"]):
            bv, av = b.get(k, _MISSING), a.get(k, _MISSING)
            if bv is _MISSING and av is _MISSING:
                continue
            if bv is _MISSING or av is _MISSING or not same(bv, av):
                # A field the old node did not have yet (an older file) goes back to its default.
                changes[k] = clone(presets.defaults(b["type"]).get(k) if bv is _MISSING else bv)
        if changes:
            out.append({"op": "update", "id": nid, "set": changes})

    for p in after["pages"]:
        if p["id"] not in pages_before:
            out.append({"op": "page.delete", "id": p["id"]})
    for p in before["pages"]:
        a = pages_after.get(p["id"])
        if a is None:
            continue
        changes = {k: p[k] for k in ("name", "background") if a[k] != p[k]}
        if changes:
            out.append({"op": "page.update", "id": p["id"], "set": changes})

    for p in before["pages"]:
        if not same(p["children"], children_of(after, p["id"])):
            out.append({"op": "reorder", "parent": p["id"], "children": list(p["children"])})
    for n in before["nodes"].values():
        if n["type"] not in _PARENT_TYPES:
            continue
        if not same(n["children"], children_of(after, n["id"])):
            out.append({"op": "reorder", "parent": n["id"], "children": list(n["children"])})

    def order(doc: dict) -> list[str]:
        return [p["id"] for p in doc["pages"] if p["id"] in pages_before and p["id"] in pages_after]

    if order(before) != order(after):
        out += [{"op": "page.move", "id": p["id"], "index": i} for i, p in enumerate(before["pages"])]

    refs_after = {r["id"]: r for r in after["references"]}
    refs_before = {r["id"]: r for r in before["references"]}
    for r in after["references"]:
        if r["id"] not in refs_before:
            out.append({"op": "ref.remove", "id": r["id"]})
    for i, r in enumerate(before["references"]):
        a = refs_after.get(r["id"])
        if a is None:
            out.append({"op": "ref.add", "ref": dict(r), "index": i})
        elif not same(a, r):
            out.append({"op": "ref.update", "id": r["id"], "set": {k: v for k, v in r.items() if k not in ("id", "kind")}})
    if before["name"] != after["name"]:
        out.append({"op": "doc.update", "set": {"name": before["name"]}})
    return out


# --- Checks ---------------------------------------------------------------------------------------


def problems(doc: dict) -> list[str]:
    """Problems with a document's shape, as sentences (empty when sound): every child's parent
    lists it once, every listed child exists and points back, no cycles, ids unique."""
    out: list[str] = []
    seen: dict[str, str] = {}

    def visit(parent: str, items: list[str]) -> None:
        stack = [(parent, list(items))]
        while stack:
            par, kids = stack.pop()
            for nid in kids:
                if nid in seen:
                    out.append(f"{nid} is listed under {seen[nid]} and {par}")
                    continue
                seen[nid] = par
                node = doc["nodes"].get(nid)
                if node is None:
                    out.append(f"{par} lists {nid}, which does not exist")
                    continue
                if node.get("parent") != par:
                    out.append(f"{nid} says its parent is {node.get('parent')} but is listed under {par}")
                if is_parent_type(node.get("type", "")):
                    stack.append((nid, list(node.get("children", []))))

    page_ids: set[str] = set()
    for p in doc["pages"]:
        if p["id"] in page_ids or p["id"] in doc["nodes"]:
            out.append(f"page id {p['id']} is used twice")
        page_ids.add(p["id"])
        visit(p["id"], p["children"])
    for nid, node in doc["nodes"].items():
        if nid not in seen:
            out.append(f"{nid} is not under any page")
        if node.get("id") != nid:
            out.append(f"{nid} is stored under the wrong key")
        if node.get("type") == "group" and not node.get("children"):
            out.append(f"group {nid} is empty")
    if not doc["pages"]:
        out.append("the file has no pages")
    return out
