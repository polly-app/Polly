"""Guides: the shape list the `guide` tool sends to the page (requirements 4.1 to 4.4, 4.8).

A guide is data only. `clean` is the one guard: it keeps known kinds, clamps numbers, cuts text and
the counts, and drops any shape it cannot make sense of, so the page never gets a shape it must
distrust. Nothing here runs model-written code or HTML.

```
guide  := {steps: [{say, shapes: [shape]}], mode: "show" | "walk"}
shape  := {kind, at: Target, to?: Target, text?: str (<= 40), n?: int}
Target := {el: "e12" | "m3"} | {x, y}      # an element of the last look, or a point on its picture
```

`{x, y}` is in the pixels of the last `look`'s picture (what vision models point in best); it is
turned into a share of the picture (0 to 1000, x first) here, and that picture's display frame
(`{x, y, w, h}` in points) travels with the guide, so the page maps it to screen points. Each
element id travels with what it is (role, name, where it was: `targets`), so the app finds it
again by that and not by counting. Limits: 8 steps, 6 shapes a step."""

import math
import re
from collections.abc import Awaitable, Callable
from typing import Any

KINDS = ("pointer", "arrow", "box", "circle", "ring", "underline", "label", "badge")
MODES = ("show", "walk")
MAX_STEPS = 8
MAX_SHAPES = 6
MAX_TEXT = 40
MAX_SAY = 300
MAX_BADGE = 99
SCALE = 1000
_EL = re.compile(r"[em][1-9]\d{0,2}")
# A shape that needs a second point to mean anything.
NEEDS_TO = ("arrow",)

# Where a guide goes: one sender per open Live socket (`live_routes.py` adds and removes them).
sinks: set[Callable[[dict], Awaitable[None]]] = set()

# The frame of the latest image the model can have looked at, and which tool made it.
_frame: dict[str, float] | None = None
_source = ""
# That picture's size in pixels, and what each element id of that look is.
_size: tuple[float, float] | None = None
_targets: dict[str, dict[str, Any]] = {}


def remember_frame(frame: dict[str, float] | None, source: str) -> None:
    """`look` calls this with the display frame of the picture it returned."""
    global _frame, _source, _size
    _frame, _source = (dict(frame), source) if _valid_frame(frame) else (None, "")
    _size = None  # positions are a share of the picture unless a look gives its pixel size


def remember_look(frame: dict[str, float] | None, size: tuple[float, float] | None, targets: dict[str, dict[str, Any]], source: str = "look") -> None:
    """A look: its picture's frame and pixel size, and its element ids with what each one is."""
    global _size, _targets
    remember_frame(frame, source)
    _size = size if _frame is not None and size else None
    if targets:
        _targets = dict(targets)


def last_size() -> tuple[float, float] | None:
    return _size


def known_targets() -> dict[str, dict[str, Any]]:
    return dict(_targets)


def last_frame() -> dict[str, float] | None:
    return dict(_frame) if _frame else None


def forget_frame() -> None:
    global _size
    remember_frame(None, "")
    _size = None


def to_share(x: float, y: float) -> tuple[float, float]:
    """A point in the last picture's pixels as a share of it (0 to 1000). With no size known the
    point is taken as a share already."""
    if _size is None:
        return x, y
    return x / _size[0] * SCALE, y / _size[1] * SCALE


def _valid_frame(frame: Any) -> bool:
    return (
        isinstance(frame, dict)
        and all(_num(frame.get(k)) for k in ("x", "y", "w", "h"))
        and frame["w"] > 0
        and frame["h"] > 0
    )


def _num(v: Any) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def clamp(v: float, lo: float = 0, hi: float = SCALE) -> float:
    return min(hi, max(lo, v))


def clean_target(raw: Any, known: set[str] | None = None) -> dict[str, Any] | None:
    """A target, or None when it is not one. `{el}` must look like `e12` (and be in `known` when
    given). `{x, y}` needs two finite numbers; a value past the image edge is clamped onto it, so
    an arrow can still point at the edge but never off the screen."""
    if not isinstance(raw, dict):
        return None
    el = raw.get("el")
    if el is not None:
        if not isinstance(el, str) or not _EL.fullmatch(el):
            return None
        if known is not None and el not in known:
            return None
        return {"el": el}
    x, y = raw.get("x"), raw.get("y")
    if not (_num(x) and _num(y)):
        return None
    sx, sy = to_share(float(x), float(y))
    return {"x": round(clamp(sx), 1), "y": round(clamp(sy), 1)}


def _text(raw: Any, limit: int) -> str:
    return " ".join(raw.split())[:limit] if isinstance(raw, str) else ""


def clean_shape(raw: Any, known: set[str] | None = None) -> dict[str, Any] | None:
    if not isinstance(raw, dict) or raw.get("kind") not in KINDS:
        return None
    kind = raw["kind"]
    at = clean_target(raw.get("at"), known)
    if at is None:
        return None
    shape: dict[str, Any] = {"kind": kind, "at": at}
    to = clean_target(raw.get("to"), known) if raw.get("to") is not None else None
    if kind in NEEDS_TO and to is None:
        return None
    if to is not None and kind in ("arrow", "box", "underline"):
        shape["to"] = to
    text = _text(raw.get("text"), MAX_TEXT)
    if kind == "label":
        if not text:
            return None
        shape["text"] = text
    elif text:
        shape["text"] = text
    if kind == "badge":
        n = raw.get("n")
        if not _num(n):
            return None
        shape["n"] = int(clamp(round(n), 1, MAX_BADGE))
    return shape


def known_elements(text: str) -> set[str] | None:
    """The ids in the last `look` text (`eN role ...` and `mN role ...` lines), or None when there
    is no text."""
    ids = set(re.findall(r"^([em][1-9]\d{0,2}) ", text, flags=re.MULTILINE))
    return ids or None


def element_ids(guide: dict[str, Any]) -> set[str]:
    return {
        t["el"]
        for step in guide["steps"]
        for shape in step["shapes"]
        for t in (shape["at"], shape.get("to") or {})
        if "el" in t
    }


def uses_image(guide: dict[str, Any]) -> bool:
    return any(
        "x" in t
        for step in guide["steps"]
        for shape in step["shapes"]
        for t in (shape["at"], shape.get("to") or {})
    )


class BadGuide(ValueError):
    """The guide cannot be shown; the message is for the model, in plain words."""


def clean(raw: Any, known: set[str] | None = None) -> dict[str, Any]:
    """The guide as the page takes it. Raises `BadGuide` when nothing is left to show."""
    if not isinstance(raw, dict) or not isinstance(raw.get("steps"), list):
        raise BadGuide("A guide needs a list of steps.")
    steps: list[dict[str, Any]] = []
    dropped = 0
    for item in raw["steps"][:MAX_STEPS]:
        if not isinstance(item, dict):
            dropped += 1
            continue
        shapes = []
        for s in (item.get("shapes") if isinstance(item.get("shapes"), list) else [])[:MAX_SHAPES]:
            shape = clean_shape(s, known)
            if shape is None:
                dropped += 1
            else:
                shapes.append(shape)
        say = _text(item.get("say"), MAX_SAY)
        if shapes or say:
            steps.append({"say": say, "shapes": shapes})
    if not any(s["shapes"] for s in steps):
        raise BadGuide(
            "No shape could be drawn. Point at an element id from look (el: 'e12' or 'm3') or at a "
            "position {x, y} in pixels on the last look picture."
        )
    mode = raw.get("mode") if raw.get("mode") in MODES else "show"
    guide: dict[str, Any] = {"steps": steps, "mode": mode, "dropped": dropped}
    # What each element is, so the app finds it again by that (role, name, where it was).
    known = known_targets()
    guide["targets"] = {i: known[i] for i in sorted(element_ids(guide)) if i in known}
    return guide
