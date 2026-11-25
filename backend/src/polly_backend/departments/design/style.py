"""A design node as CSS, in one place: a port of the web's `web/src/shared/design/style.ts`, used
by the HTML export and the pictures. Both pass `fixtures/style.json`. Pure.

Keys are CSS property names (kebab-case); values are strings. Numbers are rounded to 2 decimals
(alpha to 3) the same way on both sides: floor(n * 100 + 0.5) / 100, written without trailing
zeros, as JavaScript's String() writes a number."""

import math
from collections.abc import Callable

from .presets import font_css

Css = dict[str, str]
AssetUrl = Callable[[str], str]


def _round(n: float, places: int) -> float:
    f = 10**places
    v = math.floor(n * f + 0.5) / f
    return 0 if v == 0 else v


def js_number(v: float) -> str:
    """A number as JavaScript's String() writes it (for the values this module makes)."""
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e21:
        return str(int(v))
    if isinstance(v, int):
        return str(v)
    return repr(v)


def fmt(n: float) -> str:
    """A number for CSS: at most 2 decimals, no trailing zeros."""
    return js_number(_round(n, 2))


def px(n: float) -> str:
    return "0" if _round(n, 2) == 0 else f"{fmt(n)}px"


def rgba(hexed: str, opacity: float = 1) -> str:
    """A colour with an extra opacity: `#rrggbb` when opaque, else `rgba(r, g, b, a)`."""
    h = "#" + "".join(c + c for c in hexed[1:]) if len(hexed) == 4 else hexed
    r, g, b = int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)
    a = _round((int(h[7:9], 16) / 255 if len(h) == 9 else 1) * opacity, 3)
    return h[:7].lower() if a >= 1 else f"rgba({r}, {g}, {b}, {js_number(a)})"


def css_string(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "").replace("\r", "") + '"'


def in_flow(node: dict, parent: dict | None) -> bool:
    """Whether `node` is placed by its parent's auto layout (not by x and y)."""
    return (
        parent is not None
        and parent.get("type") == "frame"
        and parent["layout"]["mode"] != "none"
        and not node.get("absolute")
    )


def _radius_css(r) -> str | None:
    if isinstance(r, list):
        return None if all(v == 0 for v in r) else " ".join(px(v) for v in r)
    return px(r) if r else None


def _stops(items: list[dict], opacity: float) -> str:
    return ", ".join(f"{rgba(s['color'], opacity)} {fmt(s['at'] * 100)}%" for s in items)


def _backgrounds(fills: list[dict], asset_url: AssetUrl) -> Css:
    layers = [p for p in fills if p["visible"] and (p["type"] != "image" or p.get("asset"))]
    layers.reverse()
    if not layers:
        return {}
    image: list[str] = []
    size: list[str] = []
    repeat: list[str] = []
    position: list[str] = []
    for p in layers:
        if p["type"] == "solid":
            c = rgba(p["color"], p["opacity"])
            image.append(f"linear-gradient({c}, {c})")
        elif p["type"] == "linear":
            image.append(f"linear-gradient({fmt(p['angle'])}deg, {_stops(p['stops'], p['opacity'])})")
        elif p["type"] == "radial":
            image.append(f"radial-gradient({_stops(p['stops'], p['opacity'])})")
        else:
            image.append(f"url({css_string(asset_url(p['asset']))})")
        if p["type"] == "image":
            fit = p["fit"]
            size.append("100% 100%" if fit == "fill" else "auto" if fit == "tile" else fit)
            repeat.append("repeat" if fit == "tile" else "no-repeat")
        else:
            size.append("100% 100%")
            repeat.append("no-repeat")
        position.append("center")
    return {
        "background-image": ", ".join(image),
        "background-size": ", ".join(size),
        "background-repeat": ", ".join(repeat),
        "background-position": ", ".join(position),
    }


def _stroke_css(s: dict | None) -> Css:
    if not s or s["width"] <= 0:
        return {}
    offset = -s["width"] if s["align"] == "inside" else -s["width"] / 2 if s["align"] == "center" else 0
    return {
        "outline": f"{px(s['width'])} {'dashed' if s['dashed'] else 'solid'} {rgba(s['color'])}",
        "outline-offset": px(offset),
    }


def _effects_css(node: dict) -> Css:
    if node["type"] == "group":
        return {}
    out: Css = {}
    filters: list[str] = []
    shadows: list[str] = []
    text_shadows: list[str] = []
    for e in (e for e in node.get("effects", []) if e["visible"]):
        if e["type"] == "layer-blur":
            filters.append(f"blur({px(e['blur'])})")
        elif e["type"] == "background-blur":
            out["backdrop-filter"] = f"blur({px(e['blur'])})"
            out["-webkit-backdrop-filter"] = f"blur({px(e['blur'])})"
        elif node["type"] == "text":
            if e["type"] == "drop-shadow":
                text_shadows.append(f"{px(e['x'])} {px(e['y'])} {px(e['blur'])} {rgba(e['color'])}")
        elif node["type"] in ("line", "vector"):
            if e["type"] == "drop-shadow":
                filters.append(f"drop-shadow({px(e['x'])} {px(e['y'])} {px(e['blur'])} {rgba(e['color'])})")
        elif e["type"] in ("drop-shadow", "inner-shadow"):
            inset = "inset " if e["type"] == "inner-shadow" else ""
            shadows.append(f"{inset}{px(e['x'])} {px(e['y'])} {px(e['blur'])} {px(e['spread'])} {rgba(e['color'])}")
    if shadows:
        out["box-shadow"] = ", ".join(shadows)
    if text_shadows:
        out["text-shadow"] = ", ".join(text_shadows)
    if filters:
        out["filter"] = " ".join(filters)
    return out


_FLEX_ALIGN = {"start": "flex-start", "center": "center", "end": "flex-end", "stretch": "stretch"}
_FLEX_JUSTIFY = {"start": "flex-start", "center": "center", "end": "flex-end", "space-between": "space-between"}


def _axis(node: dict, parent: dict | None, which: str) -> Css:
    prop = "width" if which == "h" else "height"
    value = node["w"] if which == "h" else node["h"]
    mode = node["sizing"][which]
    # Hug only fits content a frame lays out, or text; fill only inside auto layout.
    if mode == "hug" and not (node["type"] == "text" or (node["type"] == "frame" and node["layout"]["mode"] != "none")):
        mode = "fixed"
    if mode == "fill" and not in_flow(node, parent):
        mode = "fixed"
    if mode == "fixed":
        return {prop: px(value)}
    if mode == "hug":
        return {prop: "max-content" if which == "h" else "auto"}
    assert parent is not None
    main = (parent["layout"]["mode"] == "row") == (which == "h")
    if main:
        return {"flex": "1 1 0px", ("min-width" if which == "h" else "min-height"): "0"}
    return {"align-self": "stretch", prop: "auto"}


def node_css(node: dict, parent: dict | None, asset_url: AssetUrl) -> Css:
    """CSS for a node, given its parent node (None at the top of a page)."""
    css: Css = {"box-sizing": "border-box"}
    if not node["visible"]:
        css["display"] = "none"
    if in_flow(node, parent):
        css["position"] = "relative"
        css["flex-shrink"] = "0"
    else:
        css["position"] = "absolute"
        css["left"] = px(node["x"])
        css["top"] = px(node["y"])
    css.update(_axis(node, parent, "h"))
    css.update(_axis(node, parent, "v"))
    # A fill on the main axis grows and shrinks from a zero basis; no separate shrink rule.
    if css.get("flex"):
        css.pop("flex-shrink", None)
    turn = []
    if node["rotation"]:
        turn.append(f"rotate({fmt(node['rotation'])}deg)")
    # Older files have no flip fields: read as not flipped.
    if node["type"] != "group" and (node.get("flipX") or node.get("flipY")):
        turn.append(f"scale({-1 if node.get('flipX') else 1}, {-1 if node.get('flipY') else 1})")
    if turn:
        css["transform"] = " ".join(turn)
    if node["opacity"] < 1:
        css["opacity"] = fmt(node["opacity"])

    if node["type"] == "ellipse":
        css["border-radius"] = "50%"
    elif "radius" in node:
        r = _radius_css(node["radius"])
        if r:
            css["border-radius"] = r
    if node["type"] != "text" and "fills" in node:
        css.update(_backgrounds(node["fills"], asset_url))
    if node["type"] != "line" and "stroke" in node:
        css.update(_stroke_css(node["stroke"]))
    css.update(_effects_css(node))

    if node["type"] == "frame":
        if node["clip"]:
            css["overflow"] = "hidden"
        lay = node["layout"]
        if lay["mode"] != "none":
            css["display"] = "flex" if node["visible"] else "none"
            css["flex-direction"] = lay["mode"]
            if lay["gap"]:
                css["gap"] = px(lay["gap"])
            if any(lay["padding"]):
                css["padding"] = " ".join(px(p) for p in lay["padding"])
            css["align-items"] = _FLEX_ALIGN[lay["align"]]
            css["justify-content"] = _FLEX_JUSTIFY[lay["justify"]]
            if lay["wrap"]:
                css["flex-wrap"] = "wrap"
    if node["type"] == "image" and node.get("asset"):
        css["background-image"] = f"url({css_string(asset_url(node['asset']))})"
        css["background-size"] = "100% 100%" if node["fit"] == "fill" else node["fit"]
        css["background-repeat"] = "no-repeat"
        css["background-position"] = "center"
    if node["type"] == "text":
        css.update(_text_css(node))
    if node["type"] in ("line", "vector"):
        css["overflow"] = "visible"
    return css


def _text_css(node: dict) -> Css:
    valign = node["valign"]
    css: Css = {
        "font-family": font_css(node["font"]),
        "font-size": px(node["size"]),
        "font-weight": js_number(node["weight"]),
        "line-height": px(node["lineHeight"]) if node["lineHeight"] else "normal",
        "text-align": node["align"],
        "white-space": "pre" if node["sizing"]["h"] == "hug" else "pre-wrap",
        "overflow-wrap": "break-word",
        "display": "flex" if node["visible"] else "none",
        "flex-direction": "column",
        "justify-content": "center" if valign == "middle" else "flex-end" if valign == "bottom" else "flex-start",
    }
    if node["italic"]:
        css["font-style"] = "italic"
    if node["letterSpacing"]:
        css["letter-spacing"] = px(node["letterSpacing"])
    if node["decoration"] != "none":
        css["text-decoration"] = "line-through" if node["decoration"] == "strike" else "underline"
    if node["case"] != "none":
        css["text-transform"] = {"upper": "uppercase", "lower": "lowercase"}.get(node["case"], "capitalize")
    fill = text_color(node)
    css["color"] = rgba(fill["color"], fill["opacity"]) if fill else "transparent"
    return css


def text_color(node: dict) -> dict | None:
    """A text node's colour: its top visible solid fill (the last in the list), or None."""
    return next((p for p in reversed(node.get("fills", [])) if p["visible"] and p["type"] == "solid"), None)


def style_attr(css: Css) -> str:
    """A CSS map as an inline `style` attribute value, keys in sorted order."""
    return "; ".join(f"{k}: {css[k]}" for k in sorted(css))


def attr(s: str) -> str:
    return s.replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


def line_svg(node: dict) -> str:
    """A line's drawing: an SVG as wide as the line, centred on it, arrow heads drawn as paths."""
    s = node.get("stroke")
    width = max(s["width"], 0) if s else 0
    head = max(width * 3, 6) if node["arrowStart"] != "none" or node["arrowEnd"] != "none" else 0
    h = max(width, head * 2, 1)
    y = h / 2
    colour = rgba(s["color"]) if s else "transparent"
    dash = f' stroke-dasharray="{fmt(width * 3)} {fmt(width * 2)}"' if s and s["dashed"] else ""
    w = node["w"]
    parts = [
        f'<line x1="0" y1="{fmt(y)}" x2="{fmt(w)}" y2="{fmt(y)}" stroke="{colour}" stroke-width="{fmt(width)}"{dash}/>'
    ]

    def arrow(tip: float, way: int) -> str:
        return (
            f'<path d="M {fmt(tip - way * head)} {fmt(y - head / 2)} L {fmt(tip)} {fmt(y)} '
            f'L {fmt(tip - way * head)} {fmt(y + head / 2)}" fill="none" stroke="{colour}" '
            f'stroke-width="{fmt(width)}" stroke-linecap="round" stroke-linejoin="round"/>'
        )

    if node["arrowEnd"] == "arrow":
        parts.append(arrow(w, 1))
    if node["arrowStart"] == "arrow":
        parts.append(arrow(0, -1))
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{fmt(w)}" height="{fmt(h)}" '
        f'viewBox="0 0 {fmt(w)} {fmt(h)}" style="position: absolute; left: 0; top: {fmt(-y)}px; '
        f'overflow: visible">{"".join(parts)}</svg>'
    )


def vector_svg(node: dict) -> str:
    """A vector's drawing: its paths in its view box, stretched to the node's box."""

    def paint(c: str) -> str:
        return "none" if c == "none" else rgba(node["color"]) if c == "current" else rgba(c)

    paths = "".join(
        f'<path d="{attr(p["d"])}" fill="{paint(p["fill"])}" stroke="{paint(p["stroke"])}" '
        f'stroke-width="{fmt(p["strokeWidth"])}" stroke-linecap="{p["cap"]}" '
        f'stroke-linejoin="{p["join"]}" fill-rule="{p["fillRule"]}"/>'
        for p in node["paths"]
    )
    x, y, w, h = node["viewBox"]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" '
        f'viewBox="{fmt(x)} {fmt(y)} {fmt(w)} {fmt(h)}" preserveAspectRatio="none" '
        f'style="display: block; overflow: visible">{paths}</svg>'
    )
