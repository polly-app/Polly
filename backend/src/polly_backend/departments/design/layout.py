"""A rough layout without a browser: boxes for a design's nodes, or for a parsed HTML fragment, from
fixed sizes, auto layout (flex) and an estimate of text width. Used by the stand-in for Chrome
(`POLLY_ENGINE_FAKE=1`), so tests and practice runs get plausible boxes. Real measuring is done by
Chrome (`chrome.py`).

A box is a dict: `kind` ("flex", "block", "free", "text", "leaf"), `dir`, `gap`, `pad`, `align`,
`justify`, `wmode`/`hmode` ("fixed", "hug", "fill"), `w`, `h`, `x`, `y`, `absolute`, `text`,
`size`, `lh`, `children`. Layout writes `bx`, `by` (relative to the parent) and `bw`, `bh`."""

import math

CHAR = 0.55  # Average character width as a share of the font size.
LINE = 1.25  # Line height as a share of the font size, when not set.


def _text_size(box: dict, width: float | None) -> tuple[float, float]:
    size = box.get("size") or 16
    lh = box.get("lh") or size * LINE
    char = size * CHAR + (box.get("spacing") or 0)
    lines = box.get("text", "").split("\n") or [""]
    if width is None:
        w = max(len(line) for line in lines) * char
        return math.ceil(w), math.ceil(lh * len(lines))
    per_line = max(1, int(width // char)) if char > 0 else 1
    count = sum(max(1, math.ceil(len(line) / per_line)) for line in lines)
    return width, math.ceil(lh * count)


def _main(box: dict) -> str:
    return "w" if box.get("dir") == "row" else "h"


def layout(box: dict, avail_w: float | None = None, avail_h: float | None = None) -> tuple[float, float]:
    """Lays out `box` and its children; returns its size."""
    kind = box["kind"]
    wfix = box.get("w") if box.get("wmode", "fixed") == "fixed" else None
    hfix = box.get("h") if box.get("hmode", "fixed") == "fixed" else None
    if box.get("wmode") == "fill" and avail_w is not None:
        wfix = avail_w
    if box.get("hmode") == "fill" and avail_h is not None:
        hfix = avail_h

    if kind == "text":
        width = wfix if wfix is not None else None
        if width is None and box.get("wmode") == "hug" and avail_w is not None and box.get("wrap"):
            w, _ = _text_size(box, None)
            width = min(w, avail_w)
        w, h = _text_size(box, width)
        w, h = (wfix if wfix is not None else w), (hfix if hfix is not None else h)
    elif kind == "leaf":
        w, h = (wfix if wfix is not None else box.get("w", 0) or 0), (hfix if hfix is not None else box.get("h", 0) or 0)
    elif kind == "free":
        for child in box.get("children", []):
            cw, ch = layout(child, None, None)
            child.update(bx=child.get("x", 0), by=child.get("y", 0), bw=cw, bh=ch)
        w, h = (wfix if wfix is not None else box.get("w", 0) or 0), (hfix if hfix is not None else box.get("h", 0) or 0)
    elif kind == "block":
        w, h = _block(box, wfix if wfix is not None else avail_w, hfix)
    else:
        w, h = _flex(box, wfix, hfix, avail_w)
    box.update(bw=w, bh=h)
    return w, h


def _block(box: dict, width: float | None, hfix: float | None) -> tuple[float, float]:
    t, r, b, left = box.get("pad", [0, 0, 0, 0])
    inner = None if width is None else max(0.0, width - left - r)
    y = t
    widest = 0.0
    for child in box.get("children", []):
        if child.get("absolute"):
            cw, ch = layout(child, inner, None)
            child.update(bx=child.get("x", 0), by=child.get("y", 0), bw=cw, bh=ch)
            continue
        cw, ch = layout(child, inner, None)
        if child["kind"] in ("block", "flex") and child.get("wmode") != "fixed" and inner is not None:
            cw, ch = layout({**child, "wmode": "fixed", "w": inner}, inner, None)
            child.update(bw=inner, bh=ch)
        child.update(bx=left, by=y)
        y += ch + (box.get("gap") or 0)
        widest = max(widest, cw)
    if box.get("children") and box.get("gap"):
        y -= box["gap"]
    w = width if width is not None else widest + left + r
    h = hfix if hfix is not None else y + b
    return w, h


def _flex(box: dict, wfix: float | None, hfix: float | None, avail_w: float | None) -> tuple[float, float]:
    t, r, b, left = box.get("pad", [0, 0, 0, 0])
    gap = box.get("gap") or 0
    row = box.get("dir") == "row"
    outer_w = wfix if wfix is not None else avail_w if box.get("wmode") != "hug" else None
    inner_w = None if outer_w is None else max(0.0, outer_w - left - r)
    inner_h = None if hfix is None else max(0.0, hfix - t - b)
    flow = [c for c in box.get("children", []) if not c.get("absolute")]
    main_key = "wmode" if row else "hmode"
    sizes: dict[int, tuple[float, float]] = {}
    for i, child in enumerate(flow):
        if child.get(main_key) == "fill":
            continue
        cross_avail = inner_h if row else inner_w
        sizes[i] = layout(child, None if row else cross_avail, cross_avail if row else None)
    used = sum((s[0] if row else s[1]) for s in sizes.values()) + gap * max(0, len(flow) - 1)
    room = (inner_w if row else inner_h)
    fills = [i for i, c in enumerate(flow) if c.get(main_key) == "fill"]
    share = max(0.0, (room - used) / len(fills)) if fills and room is not None else 0.0
    for i in fills:
        child = flow[i]
        if row:
            sizes[i] = layout({**child, "wmode": "fixed", "w": share}, share, inner_h)
        else:
            sizes[i] = layout({**child, "hmode": "fixed", "h": share}, inner_w, share)
        child.update(bw=sizes[i][0], bh=sizes[i][1])
    main_total = sum((s[0] if row else s[1]) for s in sizes.values()) + gap * max(0, len(flow) - 1)
    cross_max = max(((s[1] if row else s[0]) for s in sizes.values()), default=0)
    w = outer_w if outer_w is not None else (main_total if row else cross_max) + left + r
    h = hfix if hfix is not None else (cross_max if row else main_total) + t + b
    inner_main = (w - left - r) if row else (h - t - b)
    inner_cross = (h - t - b) if row else (w - left - r)
    free = inner_main - main_total
    justify = box.get("justify", "start")
    pos = (left if row else t) + (free if justify == "end" else free / 2 if justify == "center" else 0)
    step = gap + (free / (len(flow) - 1) if justify == "space-between" and len(flow) > 1 else 0)
    align = box.get("align", "start")
    for i, child in enumerate(flow):
        cw, ch = sizes[i]
        cross_mode = child.get("hmode" if row else "wmode")
        if align == "stretch" or cross_mode == "fill":
            if row:
                ch = inner_cross
            else:
                cw = inner_cross
        size_cross = ch if row else cw
        off = inner_cross - size_cross
        c0 = (t if row else left) + (off if align == "end" else off / 2 if align == "center" else 0)
        if row:
            child.update(bx=pos, by=c0, bw=cw, bh=ch)
            pos += cw + step
        else:
            child.update(bx=c0, by=pos, bw=cw, bh=ch)
            pos += ch + step
    for child in box.get("children", []):
        if child.get("absolute"):
            cw, ch = layout(child, None, None)
            child.update(bx=child.get("x", 0), by=child.get("y", 0), bw=cw, bh=ch)
    return w, h


# --- A design's nodes ----------------------------------------------------------------------------


def _box_of(doc: dict, nid: str, parent: dict | None) -> dict:
    node = doc["nodes"][nid]
    sizing = node.get("sizing", {"h": "fixed", "v": "fixed"})
    kind = node["type"]
    flex_parent = parent is not None and parent.get("type") == "frame" and parent["layout"]["mode"] != "none"
    in_flow = flex_parent and not node.get("absolute")

    def mode(axis: str) -> str:
        m = sizing[axis]
        if m == "hug" and not (kind == "text" or (kind == "frame" and node["layout"]["mode"] != "none")):
            return "fixed"
        if m == "fill" and not in_flow:
            return "fixed"
        return m

    box: dict = {
        "id": nid,
        "x": node["x"],
        "y": node["y"],
        "w": node["w"],
        "h": node["h"],
        "wmode": mode("h"),
        "hmode": mode("v"),
        "absolute": not in_flow,
    }
    if kind == "text":
        lh = node.get("lineHeight") or 0
        box.update(kind="text", text=node["text"], size=node["size"], lh=lh or None, spacing=node.get("letterSpacing", 0))
    elif kind == "frame" and node["layout"]["mode"] != "none":
        lay = node["layout"]
        box.update(kind="flex", dir=lay["mode"], gap=lay["gap"], pad=lay["padding"], align=lay["align"], justify=lay["justify"])
    elif kind in ("frame", "group"):
        box.update(kind="free")
    else:
        box.update(kind="leaf")
    if kind in ("frame", "group"):
        box["children"] = [_box_of(doc, c, node) for c in node["children"] if c in doc["nodes"]]
    return box


def estimate(doc: dict, roots: list[str]) -> dict[str, list[float]]:
    """Boxes in page coordinates for the given top-level nodes and everything under them:
    `{id: [x, y, w, h, spills]}` (spills is 1 when text looks too long for a fixed box)."""
    out: dict[str, list[float]] = {}

    def walk(box: dict, x: float, y: float) -> None:
        bx, by = x + box.get("bx", 0), y + box.get("by", 0)
        spill = 0
        if box["kind"] == "text" and box.get("wmode") == "fixed" and box.get("hmode") == "fixed":
            _, need = _text_size(box, box["bw"])
            spill = 1 if need > box["bh"] + 1 else 0
        out[box["id"]] = [round(bx, 2), round(by, 2), round(box["bw"], 2), round(box["bh"], 2), spill]
        for child in box.get("children", []):
            walk(child, bx, by)

    for nid in roots:
        node = doc["nodes"].get(nid)
        if node is None:
            continue
        box = _box_of(doc, nid, None)
        layout(box)
        box.update(bx=node["x"], by=node["y"])
        walk(box, 0, 0)
    return out
