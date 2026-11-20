"""The problems an agent should fix before a design goes up for review, from measured boxes:
text cut off or spilling out of its box, layers outside their frame, text on top of text, low
contrast, touch targets under 44 px on phone screens, and layers left with their default names.

Boxes come from Chrome (`measure`), or from `layout.py` under the stand-in."""

import re
from pathlib import Path

from . import chrome, html, layout
from .ops import is_parent_type
from .presets import type_name

MOBILE_WIDTH = 500
TOUCH = 44
_TOUCHY = re.compile(
    r"\b(button|btn|cta|tab|link|toggle|switch|checkbox|radio|chip|close|back|menu|icon button|fab)\b", re.IGNORECASE
)
_DEFAULT_NAME = re.compile(r"^(Frame|Group|Rectangle|Ellipse|Line|Text|Image|Vector|Container)( \d+)?$")


async def measure(doc: dict, page: dict, assets: dict[str, Path]) -> dict[str, list[float]]:
    """`{node id: [x, y, w, h, spills]}` in page coordinates for every node on `page`."""
    if chrome.use_fake():
        return layout.estimate(doc, page["children"])
    page_html = html.whole_page(doc, page, html.file_assets(), measure=True)
    _, _, w, h = html.page_bounds(doc, page)
    found = await chrome.dump(page_html, assets, w, h)
    return {k: [float(x) for x in v] for k, v in found.items()} if isinstance(found, dict) else {}


def _luminance(hexed: str) -> float:
    def channel(c: int) -> float:
        v = c / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4

    h = hexed.lstrip("#")
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast(a: str, b: str) -> float:
    la, lb = _luminance(a), _luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def _blend(top: str, alpha: float, under: str) -> str:
    t = [int(top.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    u = [int(under.lstrip("#")[i : i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join(f"{round(x * alpha + y * (1 - alpha)):02x}" for x, y in zip(t, u, strict=True))


def _solid(node: dict) -> tuple[str, float] | None:
    """A node's top visible solid fill as (#rrggbb, alpha), or None."""
    for p in reversed(node.get("fills", [])):
        if p.get("visible") and p.get("type") == "solid":
            colour = p["color"]
            alpha = (int(colour[7:9], 16) / 255 if len(colour) == 9 else 1) * p.get("opacity", 1) * node.get("opacity", 1)
            return colour[:7], alpha
        if p.get("visible") and p.get("type") in ("image", "linear", "radial"):
            return None
    return None


def _paint_order(doc: dict, page: dict) -> list[str]:
    out: list[str] = []

    def walk(nid: str) -> None:
        node = doc["nodes"].get(nid)
        if node is None or not node.get("visible", True):
            return
        out.append(nid)
        if is_parent_type(node["type"]):
            for c in node["children"]:
                walk(c)

    for c in page["children"]:
        walk(c)
    return out


def _inside(box: list[float], outer: list[float], slack: float = 0.5) -> bool:
    return (
        box[0] >= outer[0] - slack
        and box[1] >= outer[1] - slack
        and box[0] + box[2] <= outer[0] + outer[2] + slack
        and box[1] + box[3] <= outer[1] + outer[3] + slack
    )


def _overlap(a: list[float], b: list[float]) -> float:
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    return w * h if w > 0 and h > 0 else 0


def _screen_of(doc: dict, nid: str) -> str | None:
    """The top-level frame a node is in (itself when it is one)."""
    at = nid
    last = None
    while at in doc["nodes"]:
        last = at
        at = doc["nodes"][at]["parent"]
    if last is not None and doc["nodes"][last]["type"] == "frame":
        return last
    return None


def _quote(text: str, limit: int = 40) -> str:
    line = " ".join(text.split())
    return "«" + (line if len(line) <= limit else line[: limit - 1] + "…") + "»"


def check(doc: dict, page: dict, boxes: dict[str, list[float]], only: set[str] | None = None) -> list[dict]:
    """Problems on `page`, each `{kind, nodeId, text}`. `only` limits them to those nodes."""
    found: list[dict] = []
    nodes = doc["nodes"]
    order = _paint_order(doc, page)
    wanted = [n for n in order if only is None or n in only]

    def add(kind: str, nid: str, text: str) -> None:
        found.append({"kind": kind, "nodeId": nid, "text": text})

    for nid in page["children"]:
        node = nodes.get(nid)
        if node and node["type"] == "frame" and not node["children"] and (only is None or nid in only):
            add("empty", nid, f'Screen "{node["name"]}" ({nid}) is empty.')

    # Text cut off or spilling out.
    for nid in wanted:
        node, box = nodes[nid], boxes.get(nid)
        if node["type"] == "text" and box and len(box) > 4 and box[4]:
            add(
                "text-cut",
                nid,
                f"Text {_quote(node['text'])} ({nid}) does not fit its {round(box[2])} x {round(box[3])} box; "
                "let it hug its words (sizing hug) or make the box bigger.",
            )

    # Layers outside their screen (only the outermost offender).
    for nid in wanted:
        screen = _screen_of(doc, nid)
        if screen is None or screen == nid or nid not in boxes or screen not in boxes:
            continue
        parent = nodes[nid]["parent"]
        if parent != screen and parent in boxes and not _inside(boxes[parent], boxes[screen]):
            continue
        if not _inside(boxes[nid], boxes[screen]):
            how = "is cut off by" if nodes[screen].get("clip") else "sticks out of"
            add("outside", nid, f'"{nodes[nid]["name"]}" ({nid}) {how} its screen "{nodes[screen]["name"]}".')

    # Text on top of text.
    texts = [n for n in order if nodes[n]["type"] == "text" and n in boxes]
    pairs = 0
    for i, a in enumerate(texts):
        for b in texts[i + 1 :]:
            if pairs >= 10 or (only is not None and a not in only and b not in only):
                continue
            if _screen_of(doc, a) != _screen_of(doc, b):
                continue
            if _overlap(boxes[a], boxes[b]) > 4:
                pairs += 1
                add("overlap", b, f"Text {_quote(nodes[a]['text'])} ({a}) and {_quote(nodes[b]['text'])} ({b}) overlap.")

    # Contrast of text on what is behind it.
    for nid in wanted:
        node = nodes[nid]
        if node["type"] != "text" or nid not in boxes or not node["text"].strip():
            continue
        fill = _solid(node)
        if fill is None:
            continue
        box = boxes[nid]
        cx, cy = box[0] + box[2] / 2, box[1] + box[3] / 2
        layers: list[tuple[str, float]] = []
        # Over a picture or a gradient, contrast cannot be judged from colours (until something
        # opaque covers it).
        unknown = False
        for other in order[: order.index(nid)]:
            o = nodes[other]
            ob = boxes.get(other)
            if o["type"] in ("text", "line", "vector", "group") or ob is None:
                continue
            if not (ob[0] <= cx <= ob[0] + ob[2] and ob[1] <= cy <= ob[1] + ob[3]):
                continue
            solid = _solid(o)
            if solid is not None:
                if solid[1] >= 1:
                    layers, unknown = [], False
                layers.append(solid)
            elif o["type"] == "image" or any(p.get("visible") for p in o.get("fills", [])):
                layers, unknown = [], True
        if unknown:
            continue
        behind = page["background"][:7]
        for colour, alpha in layers:
            behind = _blend(colour, min(1, alpha), behind)
        colour, alpha = fill
        ratio = contrast(_blend(colour, min(1, alpha), behind), behind)
        large = node["size"] >= 24 or (node["size"] >= 18.66 and node["weight"] >= 700)
        need = 3.0 if large else 4.5
        if ratio < need:
            add(
                "contrast",
                nid,
                f"Text {_quote(node['text'])} ({nid}) has contrast {ratio:.1f}:1 on {behind}; it needs "
                f"{need:g}:1. Darken the text or lighten what is behind it.",
            )

    # Touch targets on phone screens.
    for nid in wanted:
        node = nodes[nid]
        screen = _screen_of(doc, nid)
        if node["type"] == "text" or screen is None or screen == nid or nid not in boxes:
            continue
        if nodes[screen]["w"] > MOBILE_WIDTH or not _TOUCHY.search(node["name"]):
            continue
        w, h = boxes[nid][2], boxes[nid][3]
        if w < TOUCH or h < TOUCH:
            add(
                "touch",
                nid,
                f'"{node["name"]}" ({nid}) is {round(w)} x {round(h)} px; a touch target on a phone needs '
                f"at least {TOUCH} x {TOUCH}.",
            )

    # Layers with default names.
    unnamed = [
        n
        for n in wanted
        if nodes[n]["type"] != "text"
        and (_DEFAULT_NAME.match(nodes[n]["name"]) or nodes[n]["name"] == type_name(nodes[n]["type"]))
    ]
    if unnamed:
        listed = ", ".join(unnamed[:8]) + (f" and {len(unnamed) - 8} more" if len(unnamed) > 8 else "")
        add("names", unnamed[0], f"{len(unnamed)} layers keep a default name ({listed}); name them for what they are.")
    return found
