"""`design_from_html`: an agent's HTML fragment, laid out in headless Chrome and turned into
ordinary layers. Flex containers become auto-layout frames, other boxes become frames with their
children placed where Chrome put them, text becomes text layers, `<img>` becomes image layers and
inline `<svg>` becomes vector layers.

The fragment is data from an agent: scripts, frames, event handlers and links are taken out;
anything from the internet is refused. A picture is an asset name from this studio (`add_asset`)
or a `data:` URL (saved as an asset)."""

import base64
import binascii
import html as html_mod
import itertools
import math
import re
import xml.etree.ElementTree as ET
from collections.abc import Callable
from html.parser import HTMLParser
from pathlib import Path

from . import chrome, layout
from .ops import ASSET
from .presets import font_css, fonts

LIMIT = 200_000
MAX_NODES = 2000

_REMOTE = re.compile(
    r"""(?:\b(?:src|href|srcset|poster|action|data|xlink:href)\s*=\s*["']?\s*(?:https?:|//|ftp:))|(?:url\(\s*["']?\s*(?:https?:|//))|@import""",
    re.IGNORECASE,
)
_DROP_BLOCKS = re.compile(r"<(script|iframe|object|embed|noscript|template|audio|video|canvas)\b.*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_DROP_TAGS = re.compile(r"</?(script|iframe|object|embed|noscript|template|audio|video|canvas|link|meta|base|form|frame|frameset)\b[^>]*>", re.IGNORECASE)
_HANDLERS = re.compile(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", re.IGNORECASE)
_JS_URL = re.compile(r"javascript:", re.IGNORECASE)
_IMG_SRC = re.compile(r"(<img\b[^>]*?\bsrc\s*=\s*)([\"'])(.*?)\2", re.IGNORECASE | re.DOTALL)
_CSS_URL = re.compile(r"url\(\s*([\"']?)([^\"')]+)\1\s*\)", re.IGNORECASE)
_FONT_FAMILY = re.compile(r"(font-family\s*:\s*)([^;}\"]+)", re.IGNORECASE)
_DATA_URL = re.compile(r"^data:image/(png|jpeg|jpg|gif|webp|svg\+xml)(;base64)?,(.*)$", re.IGNORECASE | re.DOTALL)


class Refused(ValueError):
    """The HTML cannot be used; the message is the fix."""


def prepare(source: str, has_asset: Callable[[str], bool], save_data: Callable[[bytes], str]) -> tuple[str, set[str]]:
    """The fragment made safe to lay out, and the assets it uses (as `assets/<name>`)."""
    if not source.strip():
        raise Refused("the HTML is empty")
    if len(source) > LIMIT:
        raise Refused(f"the HTML is longer than {LIMIT // 1000} KB; send one screen or one part at a time")
    if _REMOTE.search(source):
        raise Refused(
            "the HTML loads something from the internet; use pictures from add_asset (their asset "
            "names) or data: URLs, and system fonts only"
        )
    text = _DROP_BLOCKS.sub("", source)
    text = _DROP_TAGS.sub("", text)
    text = _HANDLERS.sub("", text)
    text = _JS_URL.sub("", text)
    used: set[str] = set()

    def picture(ref: str) -> str:
        ref = html_mod.unescape(ref.strip())
        if ASSET.match(ref):
            if not has_asset(ref):
                raise Refused(f"there is no picture {ref} in this studio; add it with add_asset first")
            used.add(ref)
            return f"assets/{ref}"
        m = _DATA_URL.match(ref)
        if m:
            try:
                data = base64.b64decode(m.group(3), validate=False) if m.group(2) else m.group(3).encode()
            except (binascii.Error, ValueError):
                raise Refused("a data: picture could not be read") from None
            name = save_data(data)
            used.add(name)
            return f"assets/{name}"
        if ref.startswith("#"):
            return ref
        raise Refused(f"the picture {ref[:60]!r} is not from this studio; add it with add_asset and use its asset name")

    text = _IMG_SRC.sub(lambda m: f"{m.group(1)}{m.group(2)}{picture(m.group(3))}{m.group(2)}", text)
    text = _CSS_URL.sub(lambda m: f'url("{picture(m.group(2))}")', text)
    # Each font as the exact stack the design will draw it with (headless Chrome does not know
    # `-apple-system` alone and would measure the words in another font).
    text = _FONT_FAMILY.sub(lambda m: m.group(1) + font_css(font_name(m.group(2))).replace('"', "'"), text)
    return text, used


# Walks the laid-out fragment and writes it as JSON into #polly-out (read with --dump-dom).
MEASURE = r"""
(() => {
  const root = document.getElementById("polly-root");
  const base = root.getBoundingClientRect();
  const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const INLINE = new Set(["SPAN","B","STRONG","EM","I","A","SMALL","CODE","BR","U","S","SUP","SUB","LABEL","MARK","ABBR","TIME","Q","CITE","DEL","INS","KBD"]);
  const box = (r) => [r.left - base.left, r.top - base.top, r.width, r.height];
  const look = (el) => {
    const s = getComputedStyle(el);
    return {
      display: s.display, position: s.position, dir: s.flexDirection, wrap: s.flexWrap,
      rowGap: px(s.rowGap), columnGap: px(s.columnGap),
      pad: [px(s.paddingTop), px(s.paddingRight), px(s.paddingBottom), px(s.paddingLeft)],
      alignItems: s.alignItems, justify: s.justifyContent, grow: px(s.flexGrow),
      bg: s.backgroundColor, bgImage: s.backgroundImage, bgSize: s.backgroundSize,
      radius: [px(s.borderTopLeftRadius), px(s.borderTopRightRadius), px(s.borderBottomRightRadius), px(s.borderBottomLeftRadius)],
      border: [px(s.borderTopWidth), s.borderTopStyle, s.borderTopColor],
      shadow: s.boxShadow, opacity: px(s.opacity), color: s.color, font: s.fontFamily,
      size: px(s.fontSize), weight: px(s.fontWeight), italic: s.fontStyle === "italic",
      lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, align: s.textAlign,
      decoration: s.textDecorationLine, transform: s.textTransform, overflow: s.overflow,
      fit: s.objectFit, whiteSpace: s.whiteSpace, visibility: s.visibility,
    };
  };
  const inlineOnly = (el) => [...el.children].every((c) => INLINE.has(c.tagName) && inlineOnly(c));
  let count = 0;
  const walk = (el) => {
    if (++count > 2000) return null;
    const s = getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden") return null;
    const tag = el.tagName.toLowerCase();
    const out = { tag, name: el.getAttribute("data-name") || el.getAttribute("aria-label") || el.id || el.getAttribute("alt") || "",
                  cls: typeof el.className === "string" ? el.className : "", box: box(el.getBoundingClientRect()), style: look(el) };
    if (tag === "img") { out.kind = "img"; out.src = el.getAttribute("src") || ""; return out; }
    if (tag === "svg") { out.kind = "svg"; out.svg = el.outerHTML; return out; }
    if (tag === "input" || tag === "textarea" || tag === "select") {
      out.kind = "input"; out.text = el.value || el.getAttribute("placeholder") || ""; out.placeholder = !el.value; return out;
    }
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (el.children.length === 0 || (hasText && inlineOnly(el))) {
      const t = el.innerText.replace(/ /g, " ");
      if (t.trim()) {
        const r = document.createRange(); r.selectNodeContents(el);
        out.kind = "text"; out.text = t.replace(/\n+$/, ""); out.textBox = box(r.getBoundingClientRect());
        return out;
      }
      out.kind = "box"; out.children = []; return out;
    }
    out.kind = "box"; out.children = [];
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim()) {
        const r = document.createRange(); r.selectNodeContents(n);
        out.children.push({ tag: "#text", kind: "text", name: "", cls: "", text: n.textContent.trim(), box: box(r.getBoundingClientRect()), textBox: box(r.getBoundingClientRect()), style: look(el), bare: true });
      } else if (n.nodeType === 1) {
        const c = walk(n); if (c) out.children.push(c);
      }
    }
    return out;
  };
  const nodes = [];
  for (const el of root.children) { const c = walk(el); if (c) nodes.push(c); }
  const pre = document.createElement("pre");
  pre.id = "polly-out";
  pre.textContent = JSON.stringify({ w: base.width, h: base.height, nodes });
  document.body.appendChild(pre);
})();
"""


async def measure(fragment: str, width: float, assets: dict[str, Path]) -> dict:
    """The laid-out fragment: `{w, h, nodes: [element...]}` with boxes relative to its top-left."""
    if chrome.use_fake():
        return fake_tree(fragment, width)
    from .html import document

    body = f'<div id="polly-root" style="position:relative;width:{max(1, round(width))}px">{fragment}</div>'
    # Like a CSS reset: the system font, no default margins, border-box sizing, form controls in
    # the text's font. Inline styles still win.
    reset = (
        f"#polly-root{{font-family:{font_css('SF Pro')};font-size:16px;line-height:normal;color:#000000}}"
        "#polly-root *{margin:0;box-sizing:border-box}"
        "#polly-root button,#polly-root input,#polly-root textarea,#polly-root select"
        "{font:inherit;color:inherit;background:transparent;border:0;padding:0}"
    )
    page = document(body, width, 4000, script=MEASURE, extra_css=reset)
    found = await chrome.dump(page, assets, width, 4000)
    return found if isinstance(found, dict) else {"w": width, "h": 0, "nodes": []}


# --- CSS values -----------------------------------------------------------------------------------

_NAMED = {
    "white": "#ffffff", "black": "#000000", "red": "#ff0000", "green": "#008000", "blue": "#0000ff",
    "gray": "#808080", "grey": "#808080", "orange": "#ffa500", "yellow": "#ffff00", "purple": "#800080",
    "transparent": "#00000000",
}
_RGB = re.compile(r"rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)", re.IGNORECASE)


def css_color(value: str | None) -> str | None:
    """A CSS colour as `#rrggbb` or `#rrggbbaa` (None when it cannot be read or is invisible)."""
    if not value:
        return None
    v = value.strip().lower()
    if v in _NAMED:
        v = _NAMED[v]
    if v.startswith("#"):
        h = v[1:]
        if len(h) in (3, 4):
            h = "".join(c + c for c in h)
        if len(h) not in (6, 8) or not re.fullmatch(r"[0-9a-f]+", h):
            return None
        if len(h) == 8 and h.endswith("ff"):
            h = h[:6]
        return None if len(h) == 8 and h.endswith("00") else "#" + h
    m = _RGB.match(v)
    if not m:
        return None
    r, g, b = (max(0, min(255, round(float(m.group(i))))) for i in (1, 2, 3))
    a = m.group(4)
    alpha = 1.0 if a is None else (float(a[:-1]) / 100 if a.endswith("%") else float(a))
    if alpha <= 0.001:
        return None
    hexed = f"#{r:02x}{g:02x}{b:02x}"
    return hexed if alpha >= 0.999 else hexed + f"{round(alpha * 255):02x}"


def font_name(family: str) -> str:
    """The design font closest to a CSS font-family list."""
    listed = fonts()
    first = family.split(",")[0].strip().strip("\"'").lower()
    system = {"-apple-system", "system-ui", "blinkmacsystemfont", "sf pro text", "sf pro display", "sf pro", "ui-sans-serif", "sans-serif"}
    if first in system:
        return "SF Pro"
    for f in listed:
        if f["name"].lower() == first:
            return f["name"]
    for f in listed:
        if first and first in f["css"].lower():
            return f["name"]
    if first in ("serif", "ui-serif"):
        return "New York"
    if first in ("monospace", "ui-monospace"):
        return "SF Mono"
    if first == "ui-rounded":
        return "SF Pro Rounded"
    return "SF Pro"


def _split_top(text: str) -> list[str]:
    parts, depth, cur = [], 0, ""
    for ch in text:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    return parts


_DIRECTIONS = {
    "to top": 0, "to right": 90, "to bottom": 180, "to left": 270,
    "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135,
    "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315,
}


def _gradient(value: str) -> dict | None:
    m = re.match(r"\s*(linear|radial)-gradient\((.*)\)\s*$", value, re.IGNORECASE | re.DOTALL)
    if not m:
        return None
    kind, inner = m.group(1).lower(), m.group(2)
    parts = _split_top(inner)
    angle = 180.0
    if parts and kind == "linear":
        head = parts[0].lower()
        if head.endswith("deg"):
            try:
                angle = float(head[:-3])
            except ValueError:
                return None
            parts = parts[1:]
        elif head in _DIRECTIONS:
            angle = _DIRECTIONS[head]
            parts = parts[1:]
    elif parts and kind == "radial" and not css_color(parts[0].split(")")[0] + ")") and not css_color(parts[0].split()[0]):
        parts = parts[1:]
    stops = []
    for i, part in enumerate(parts):
        cm = _RGB.match(part) or re.match(r"(#[0-9a-fA-F]{3,8}|[a-z]+)", part)
        if not cm:
            continue
        colour = css_color(cm.group(0)) or "#00000000"
        rest = part[cm.end() :].strip()
        at = None
        pm = re.match(r"([\d.]+)%", rest)
        if pm:
            at = float(pm.group(1)) / 100
        stops.append({"color": colour, "at": at, "i": i})
    if len(stops) < 2:
        return None
    for k, s in enumerate(stops):
        if s["at"] is None:
            s["at"] = k / (len(stops) - 1)
    clean = [{"at": max(0, min(1, round(s["at"], 4))), "color": s["color"]} for s in stops[:16]]
    if kind == "linear":
        return {"type": "linear", "angle": angle, "stops": clean}
    return {"type": "radial", "stops": clean}


def _shadow(value: str) -> dict | None:
    if not value or value == "none":
        return None
    first = _split_top(value)[0]
    inset = "inset" in first
    colour_m = _RGB.search(first) or re.search(r"#[0-9a-fA-F]{3,8}", first)
    colour = css_color(colour_m.group(0)) if colour_m else "#00000040"
    rest = (first[: colour_m.start()] + first[colour_m.end() :]) if colour_m else first
    numbers = [float(n) for n in re.findall(r"-?[\d.]+(?=px|\b)", rest.replace("inset", ""))]
    while len(numbers) < 4:
        numbers.append(0.0)
    if colour is None:
        return None
    return {
        "type": "inner-shadow" if inset else "drop-shadow",
        "x": numbers[0],
        "y": numbers[1],
        "blur": max(0.0, numbers[2]),
        "spread": numbers[3],
        "color": colour,
    }


# --- Measured elements to layers --------------------------------------------------------------------

_TAG_NAMES = {
    "header": "Header", "nav": "Navigation", "footer": "Footer", "section": "Section", "main": "Main",
    "aside": "Sidebar", "button": "Button", "a": "Link", "ul": "List", "ol": "List", "li": "List item",
    "form": "Form", "article": "Card", "figure": "Figure", "img": "Picture", "svg": "Icon", "input": "Input",
    "textarea": "Text field", "select": "Select", "hr": "Divider", "label": "Label", "table": "Table",
}


def _name(el: dict) -> str:
    if el.get("name"):
        return str(el["name"])[:80]
    cls = (el.get("cls") or "").split()
    if cls:
        return cls[0].replace("-", " ").replace("_", " ").strip().capitalize()[:80]
    return _TAG_NAMES.get(el.get("tag", ""), "")


def _asset_of(src: str) -> str | None:
    name = src.rsplit("/", 1)[-1].split("?")[0]
    return name if ASSET.match(name) else None


def _fills(st: dict) -> list[dict]:
    fills = []
    bg = css_color(st.get("bg"))
    if bg:
        fills.append({"type": "solid", "color": bg})
    image = st.get("bgImage") or ""
    if image and image != "none":
        for part in reversed(_split_top(image)):
            if part.startswith("url("):
                m = re.match(r"url\(\s*[\"']?([^\"')]+)", part)
                asset = _asset_of(m.group(1)) if m else None
                if asset:
                    size = (st.get("bgSize") or "").split(",")[0].strip()
                    fit = "cover" if size == "cover" else "contain" if size == "contain" else "fill"
                    fills.append({"type": "image", "asset": asset, "fit": fit})
            else:
                grad = _gradient(part)
                if grad:
                    fills.append(grad)
    return fills[:8]


def _stroke(st: dict) -> dict | None:
    border = st.get("border") or [0, "none", ""]
    width, kind, colour = border[0], border[1], css_color(border[2])
    if not width or kind in ("none", "hidden") or not colour:
        return None
    return {"color": colour, "width": width, "align": "inside", "dashed": kind in ("dashed", "dotted")}


def _radius(st: dict):
    r = st.get("radius") or [0, 0, 0, 0]
    return r[0] if len(set(r)) == 1 else list(r)


def _effects(st: dict) -> list[dict]:
    shadow = _shadow(st.get("shadow") or "")
    return [shadow] if shadow else []


def _visual(st: dict) -> bool:
    return bool(_fills(st) or _stroke(st) or _effects(st))


def _flex(st: dict) -> bool:
    return (st.get("display") or "") in ("flex", "inline-flex")


def _px(value: str | float | None) -> float:
    if isinstance(value, int | float):
        return float(value)
    m = re.match(r"\s*(-?[\d.]+)px", value or "")
    return float(m.group(1)) if m else 0.0


def _text_props(st: dict, text: str) -> dict:
    align = (st.get("align") or "left").lower()
    align = {"start": "left", "end": "right", "-webkit-center": "center", "-webkit-left": "left", "-webkit-right": "right"}.get(align, align)
    if align not in ("left", "center", "right", "justify"):
        align = "left"
    deco = st.get("decoration") or ""
    transform = st.get("transform") or ""
    colour = css_color(st.get("color")) or "#000000"
    return {
        "type": "text",
        "text": text,
        "font": font_name(st.get("font") or ""),
        "size": st.get("size") or 16,
        "weight": st.get("weight") or 400,
        "italic": bool(st.get("italic")),
        "lineHeight": 0 if (st.get("lineHeight") or "normal") == "normal" else _px(st.get("lineHeight")),
        "letterSpacing": 0 if (st.get("letterSpacing") or "normal") == "normal" else _px(st.get("letterSpacing")),
        "align": align,
        "decoration": "underline" if "underline" in deco else "strike" if "line-through" in deco else "none",
        "case": {"uppercase": "upper", "lowercase": "lower", "capitalize": "title"}.get(transform, "none"),
        "fills": [{"type": "solid", "color": colour}],
    }


def _layout_of(st: dict) -> dict:
    row = (st.get("dir") or "row").startswith("row")
    align = {"flex-start": "start", "start": "start", "normal": "stretch", "self-start": "start", "baseline": "start",
             "center": "center", "flex-end": "end", "end": "end", "self-end": "end", "stretch": "stretch"}.get(st.get("alignItems") or "", "start")
    justify = {"flex-start": "start", "start": "start", "normal": "start", "left": "start", "center": "center",
               "flex-end": "end", "end": "end", "right": "end", "space-between": "space-between",
               "space-around": "space-between", "space-evenly": "space-between"}.get(st.get("justify") or "", "start")
    return {
        "mode": "row" if row else "column",
        "gap": (st.get("columnGap") if row else st.get("rowGap")) or 0,
        "padding": [round(p, 2) for p in (st.get("pad") or [0, 0, 0, 0])],
        "align": align,
        "justify": justify,
        "wrap": (st.get("wrap") or "") == "wrap",
    }


def _round_box(b: list[float]) -> list[float]:
    return [round(v, 2) for v in b]


def convert(tree: dict) -> list[dict]:
    """Measured elements to `create` node inputs (children nested), boxes relative to the top."""
    budget = [MAX_NODES]

    def place(node: dict, b: list[float], origin: list[float], in_flow: bool) -> dict:
        node.update(x=round(b[0] - origin[0], 2), y=round(b[1] - origin[1], 2), w=max(0, round(b[2], 2)), h=max(0, round(b[3], 2)))
        if not in_flow and node.get("_flex_parent"):
            node["absolute"] = True
        node.pop("_flex_parent", None)
        return node

    def walk(el: dict, origin: list[float], parent_st: dict | None) -> dict | None:
        if budget[0] <= 0:
            return None
        budget[0] -= 1
        st = el.get("style") or {}
        b = _round_box(el.get("box") or [0, 0, 0, 0])
        flex_parent = parent_st is not None and _flex(parent_st)
        in_flow = flex_parent and (st.get("position") or "static") not in ("absolute", "fixed")
        base: dict = {"_flex_parent": flex_parent}
        name = _name(el)
        if name:
            base["name"] = name
        opacity = st.get("opacity")
        if isinstance(opacity, int | float) and opacity < 1:
            base["opacity"] = max(0, opacity)
        kind = el.get("kind")
        if kind == "img":
            asset = _asset_of(el.get("src") or "")
            if not asset:
                return None
            fit = st.get("fit") if st.get("fit") in ("cover", "contain", "fill") else "fill"
            node = {**base, "type": "image", "asset": asset, "fit": fit, "radius": _radius(st)}
            if not name:
                node["name"] = "Picture"
            stroke = _stroke(st)
            if stroke:
                node["stroke"] = stroke
            return place(node, b, origin, in_flow)
        if kind == "svg":
            vector = svg_to_vector(el.get("svg") or "", css_color(st.get("color")) or "#000000")
            if vector is None:
                return None
            node = {**base, **vector}
            node.setdefault("name", "Icon")
            return place(node, b, origin, in_flow)
        if kind == "text" and el.get("bare"):
            tb = _round_box(el.get("textBox") or b)
            node = {**base, **_text_props(st, el.get("text") or ""), "sizing": {"h": "hug", "v": "hug"}}
            node.pop("name", None)
            return place(node, tb, origin, in_flow)
        if kind == "text" and not _visual(st):
            text_props = _text_props(st, el.get("text") or "")
            pad = st.get("pad") or [0, 0, 0, 0]
            inner = [b[0] + pad[3], b[1] + pad[0], max(0, b[2] - pad[1] - pad[3]), max(0, b[3] - pad[0] - pad[2])]
            block = (st.get("display") or "") in ("block", "list-item", "flex", "grid", "table") and not in_flow
            wraps = (st.get("whiteSpace") or "normal") not in ("nowrap", "pre")
            if block and wraps:
                node = {**base, **text_props, "sizing": {"h": "fixed", "v": "hug"}}
                return place(node, inner, origin, in_flow)
            tb = _round_box(el.get("textBox") or inner)
            node = {**base, **text_props, "sizing": {"h": "hug", "v": "hug"}}
            if in_flow and tb[2] < inner[2] - 1 and b[2] > 0:
                tb = inner  # the box is wider than its words: keep its place in the row
                node["sizing"] = {"h": "fixed", "v": "hug"}
            return place(node, tb, origin, in_flow)

        # A box: a frame. Text inside a visual box becomes the frame's one child.
        frame: dict = {**base, "type": "frame", "fills": _fills(st), "radius": _radius(st), "clip": (st.get("overflow") or "") in ("hidden", "clip")}
        frame["stroke"] = _stroke(st)
        effects = _effects(st)
        if effects:
            frame["effects"] = effects
        children: list[dict] = []
        if kind in ("text", "input"):
            text = el.get("text") or ""
            text_st = dict(st)
            if kind == "input" and el.get("placeholder"):
                text_st["color"] = "rgba(60, 60, 67, 0.6)"
            padding = [round(p, 2) for p in (st.get("pad") or [0, 0, 0, 0])]
            if _flex(st):
                # The box places its words itself (justify-content, align-items).
                lay = _layout_of(st)
                frame["layout"] = {**lay, "mode": "row", "align": "center" if lay["align"] == "stretch" else lay["align"]}
            else:
                align = (st.get("align") or "left").lower()
                justify = "center" if "center" in align else "end" if align in ("right", "end") else "start"
                frame["layout"] = {"mode": "row", "gap": 0, "padding": padding, "align": "center", "justify": justify, "wrap": False}
            tb = _round_box(el.get("textBox") or b)
            child = {**_text_props(text_st, text), "sizing": {"h": "hug", "v": "hug"}, "x": 0, "y": 0, "w": round(tb[2], 2), "h": round(tb[3], 2)}
            children.append(child)
            frame.setdefault("name", "Button" if el.get("tag") in ("button", "a") else "Field" if kind == "input" else (text[:40] or "Label"))
        else:
            flex = _flex(st)
            if flex:
                frame["layout"] = _layout_of(st)
            for c in el.get("children") or []:
                made = walk(c, b, st)
                if made is not None:
                    children.append(made)
            if flex and not _even(frame, children):
                # Margins or wrapping placed the children unevenly: keep them where they are.
                frame["layout"] = {**frame["layout"], "mode": "none"}
                for child in children:
                    child.pop("absolute", None)
                    sizing = child.get("sizing")
                    if sizing:
                        child["sizing"] = {k: ("fixed" if v == "fill" else v) for k, v in sizing.items()}
            elif flex:
                _hug(frame, st, b, el.get("children") or [], children)
            frame.setdefault("name", "Container")
        frame["children"] = children
        return place(frame, b, origin, in_flow)

    top = [0.0, 0.0, 0.0, 0.0]
    out = []
    for el in tree.get("nodes") or []:
        made = walk(el, top, None)
        if made is not None:
            out.append(made)
    return out


def _even(frame: dict, children: list[dict]) -> bool:
    """Whether auto layout places the children where they are: one gap between each, no wrap."""
    lay = frame["layout"]
    flow = [c for c in children if not c.get("absolute")]
    if lay["wrap"] and len(flow) > 1:
        return False
    if lay["justify"] == "space-between" or len(flow) < 2:
        return True
    row = lay["mode"] == "row"
    for a, b in itertools.pairwise(flow):
        space = (b["x"] - a["x"] - a["w"]) if row else (b["y"] - a["y"] - a["h"])
        if abs(space - lay["gap"]) > 1:
            return False
    return True


def _hug(frame: dict, st: dict, b: list[float], els: list[dict], children: list[dict]) -> None:
    """Auto-layout sizing that matches how the box was laid out: hug where the box is as big as
    its content, fill for children that stretch across or grow along it."""
    lay = frame["layout"]
    t, r, bottom, left = lay["padding"]
    row = lay["mode"] == "row"
    flow = [(e, c) for e, c in zip(els, children, strict=False) if not c.get("absolute")]
    if not flow:
        return
    gaps = lay["gap"] * (len(flow) - 1)
    main = sum((c["w"] if row else c["h"]) for _, c in flow) + gaps + ((left + r) if row else (t + bottom))
    cross = max((c["h"] if row else c["w"]) for _, c in flow) + ((t + bottom) if row else (left + r))
    sizing = {"h": "fixed", "v": "fixed"}
    if abs((b[2] if row else b[3]) - main) <= 1:
        sizing["h" if row else "v"] = "hug"
    # Across, a box hugs only when nothing in it is stretched to its size.
    if abs((b[3] if row else b[2]) - cross) <= 1 and lay["align"] != "stretch":
        sizing["v" if row else "h"] = "hug"
    frame["sizing"] = sizing
    inner_cross = (b[3] - t - bottom) if row else (b[2] - left - r)
    for el, child in flow:
        cst = el.get("style") or {}
        size_cross = child["h"] if row else child["w"]
        axis_cross = "v" if row else "h"
        axis_main = "h" if row else "v"
        current = dict(child.get("sizing") or {"h": "fixed", "v": "fixed"})
        stretchy = child["type"] != "text" or current.get(axis_cross) == "fixed"
        if lay["align"] == "stretch" and abs(size_cross - inner_cross) <= 1 and stretchy:
            current[axis_cross] = "fill"
        if (cst.get("grow") or 0) > 0:
            current[axis_main] = "fill"
        child["sizing"] = current


# --- Inline SVG to a vector layer -------------------------------------------------------------------


def _num(v: str | None, default: float = 0.0) -> float:
    try:
        return float(re.sub(r"px$", "", (v or "").strip()))
    except ValueError:
        return default


def _f(n: float) -> str:
    return f"{round(n, 3):g}"


def _shape_d(tag: str, a: dict) -> str | None:
    if tag == "path":
        return a.get("d")
    if tag == "line":
        return f"M{_f(_num(a.get('x1')))} {_f(_num(a.get('y1')))}L{_f(_num(a.get('x2')))} {_f(_num(a.get('y2')))}"
    if tag in ("polyline", "polygon"):
        pts = [float(p) for p in re.findall(r"-?[\d.]+(?:e-?\d+)?", a.get("points") or "")]
        if len(pts) < 4:
            return None
        pairs = [f"{_f(pts[i])} {_f(pts[i + 1])}" for i in range(0, len(pts) - 1, 2)]
        return "M" + "L".join(pairs) + ("Z" if tag == "polygon" else "")
    if tag in ("circle", "ellipse"):
        cx, cy = _num(a.get("cx")), _num(a.get("cy"))
        rx = _num(a.get("r")) if tag == "circle" else _num(a.get("rx"))
        ry = _num(a.get("r")) if tag == "circle" else _num(a.get("ry"))
        if rx <= 0 or ry <= 0:
            return None
        return (
            f"M{_f(cx - rx)} {_f(cy)}A{_f(rx)} {_f(ry)} 0 1 0 {_f(cx + rx)} {_f(cy)}"
            f"A{_f(rx)} {_f(ry)} 0 1 0 {_f(cx - rx)} {_f(cy)}Z"
        )
    if tag == "rect":
        x, y, w, h = _num(a.get("x")), _num(a.get("y")), _num(a.get("width")), _num(a.get("height"))
        if w <= 0 or h <= 0:
            return None
        rx = min(_num(a.get("rx"), _num(a.get("ry"))), w / 2)
        ry = min(_num(a.get("ry"), rx), h / 2)
        if rx <= 0:
            return f"M{_f(x)} {_f(y)}H{_f(x + w)}V{_f(y + h)}H{_f(x)}Z"
        return (
            f"M{_f(x + rx)} {_f(y)}H{_f(x + w - rx)}A{_f(rx)} {_f(ry)} 0 0 1 {_f(x + w)} {_f(y + ry)}"
            f"V{_f(y + h - ry)}A{_f(rx)} {_f(ry)} 0 0 1 {_f(x + w - rx)} {_f(y + h)}"
            f"H{_f(x + rx)}A{_f(rx)} {_f(ry)} 0 0 1 {_f(x)} {_f(y + h - ry)}"
            f"V{_f(y + ry)}A{_f(rx)} {_f(ry)} 0 0 1 {_f(x + rx)} {_f(y)}Z"
        )
    return None


_PATH_OK = re.compile(r"^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$")


def _paint(value: str | None, inherited: str) -> str:
    if value is None:
        return inherited
    v = value.strip().lower()
    if v in ("currentcolor", "current"):
        return "current"
    if v == "none":
        return "none"
    return css_color(v) or inherited


def svg_to_vector(markup: str, colour: str) -> dict | None:
    """Inline SVG markup as a vector node's fields, or None when it has no shapes."""
    text = re.sub(r"\sxmlns(:\w+)?=\"[^\"]*\"", "", markup)
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return None
    box = [_num(v) for v in re.split(r"[\s,]+", (root.get("viewBox") or "").strip()) if v]
    if len(box) != 4 or box[2] <= 0 or box[3] <= 0:
        w, h = _num(root.get("width"), 24), _num(root.get("height"), 24)
        box = [0, 0, w or 24, h or 24]
    paths: list[dict] = []

    def style_attrs(el: ET.Element) -> dict:
        found = dict(el.attrib)
        for decl in (el.get("style") or "").split(";"):
            if ":" in decl:
                k, v = decl.split(":", 1)
                found[k.strip()] = v.strip()
        return found

    def visit(el: ET.Element, inherit: dict) -> None:
        a = style_attrs(el)
        mine = {
            "fill": _paint(a.get("fill"), inherit["fill"]),
            "stroke": _paint(a.get("stroke"), inherit["stroke"]),
            "strokeWidth": _num(a.get("stroke-width"), inherit["strokeWidth"]),
            "cap": a.get("stroke-linecap", inherit["cap"]),
            "join": a.get("stroke-linejoin", inherit["join"]),
            "fillRule": a.get("fill-rule", inherit["fillRule"]),
        }
        tag = el.tag.split("}")[-1].lower()
        d = _shape_d(tag, a)
        if d and len(paths) < 64 and _PATH_OK.match(d) and len(d) <= 20000:
            paths.append(
                {
                    "d": d.strip(),
                    "fill": mine["fill"],
                    "stroke": mine["stroke"],
                    "strokeWidth": mine["strokeWidth"] if mine["stroke"] != "none" else 0,
                    "cap": mine["cap"] if mine["cap"] in ("butt", "round", "square") else "butt",
                    "join": mine["join"] if mine["join"] in ("miter", "round", "bevel") else "miter",
                    "fillRule": mine["fillRule"] if mine["fillRule"] in ("nonzero", "evenodd") else "nonzero",
                }
            )
        for child in el:
            visit(child, mine)

    visit(root, {"fill": "current", "stroke": "none", "strokeWidth": 1, "cap": "butt", "join": "miter", "fillRule": "nonzero"})
    if not paths:
        return None
    return {"type": "vector", "viewBox": box, "paths": paths, "color": colour}


# --- The stand-in: a small parser and the rough layout ------------------------------------------------

_VOID = {"img", "br", "hr", "input", "meta", "link", "source", "wbr"}
_INLINE_TAGS = {"span", "b", "strong", "em", "i", "a", "small", "code", "br", "u", "s", "label", "mark"}


class _Tree(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root: dict = {"tag": "root", "attrs": {}, "children": []}
        self.stack = [self.root]
        self.svg_depth = 0
        self.svg_text = ""

    def handle_starttag(self, tag: str, attrs: list) -> None:
        a = {k: (v or "") for k, v in attrs}
        if self.svg_depth:
            self.svg_depth += 0 if tag in _VOID else 1
            self.svg_text += "<" + tag + "".join(f' {k}="{html_mod.escape(v)}"' for k, v in a.items()) + ">"
            return
        el = {"tag": tag, "attrs": a, "children": []}
        self.stack[-1]["children"].append(el)
        if tag == "svg":
            self.svg_depth = 1
            self.svg_text = "<svg" + "".join(f' {k}="{html_mod.escape(v)}"' for k, v in a.items()) + ">"
            self.stack.append(el)
            return
        if tag not in _VOID:
            self.stack.append(el)

    def handle_startendtag(self, tag: str, attrs: list) -> None:
        if self.svg_depth:
            a = {k: (v or "") for k, v in attrs}
            self.svg_text += "<" + tag + "".join(f' {k}="{html_mod.escape(v)}"' for k, v in a.items()) + "/>"
            return
        self.handle_starttag(tag, attrs)
        if tag not in _VOID and self.stack[-1]["tag"] == tag:
            self.stack.pop()

    def handle_endtag(self, tag: str) -> None:
        if self.svg_depth:
            self.svg_text += f"</{tag}>"
            self.svg_depth -= 1
            if self.svg_depth == 0:
                self.stack[-1]["svg"] = self.svg_text
                self.stack.pop()
            return
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i]["tag"] == tag:
                del self.stack[i:]
                return

    def handle_data(self, data: str) -> None:
        if self.svg_depth:
            return
        if data.strip():
            self.stack[-1]["children"].append({"tag": "#text", "text": " ".join(data.split())})


def _declarations(text: str) -> dict[str, str]:
    out = {}
    for decl in text.split(";"):
        if ":" in decl:
            k, v = decl.split(":", 1)
            out[k.strip().lower()] = v.strip()
    return out


def _four(value: str) -> list[float]:
    """A CSS shorthand of one to four lengths as top, right, bottom, left."""
    p = [_px(v) for v in value.split()][:4] or [0.0]
    if len(p) == 1:
        return [p[0]] * 4
    if len(p) == 2:
        return [p[0], p[1], p[0], p[1]]
    if len(p) == 3:
        return [p[0], p[1], p[2], p[1]]
    return p


def _weight(value: str | None, fallback: float) -> float:
    v = (value or "").strip().lower()
    if v == "bold":
        return 700
    if v == "normal":
        return 400
    try:
        return float(v)
    except ValueError:
        return fallback


def _float(value: str | None, fallback: float) -> float:
    try:
        return float(value) if value not in (None, "") else fallback
    except ValueError:
        return fallback


def _fake_style(el: dict, inherited: dict) -> dict:
    d = _declarations(el["attrs"].get("style", ""))
    tag = el["tag"]
    heading = {"h1": 32, "h2": 24, "h3": 20, "h4": 18}.get(tag)
    size = _px(d.get("font-size")) or heading or inherited.get("size", 16)
    border = d.get("border", "")
    bw = _px(border.split()[0]) if border else 0
    bcolour = next((p for p in border.split() if p.startswith(("#", "rgb")) or p in _NAMED), "") if border else ""
    display = d.get("display") or ("inline" if tag in _INLINE_TAGS else "block")
    return {
        "display": display,
        "position": d.get("position", "static"),
        "dir": d.get("flex-direction", "row"),
        "wrap": d.get("flex-wrap", "nowrap"),
        "rowGap": _px(d.get("row-gap") or d.get("gap")),
        "columnGap": _px(d.get("column-gap") or (d.get("gap", "").split() or [""])[-1]),
        "pad": _four(d.get("padding", "0")),
        "alignItems": d.get("align-items", "normal"),
        "justify": d.get("justify-content", "normal"),
        "grow": _px((d.get("flex-grow") or (d.get("flex", "").split() or ["0"])[0]) + "px"),
        "bg": d.get("background-color") or (d.get("background") if css_color(d.get("background")) else ""),
        "bgImage": d.get("background-image", "") or (d.get("background") if "gradient" in d.get("background", "") else "none"),
        "bgSize": d.get("background-size", "auto"),
        "radius": _four(d.get("border-radius", "0")),
        "border": [bw, "solid" if bw else "none", bcolour],
        "shadow": d.get("box-shadow", "none"),
        "opacity": _float(d.get("opacity"), 1),
        "color": d.get("color") or inherited.get("color", "rgb(0, 0, 0)"),
        "font": d.get("font-family") or inherited.get("font", "-apple-system"),
        "size": size,
        "weight": _weight(d.get("font-weight"), 700 if heading or tag in ("b", "strong") else inherited.get("weight", 400)),
        "italic": d.get("font-style") == "italic",
        "lineHeight": d.get("line-height", inherited.get("lineHeight", "normal")),
        "letterSpacing": d.get("letter-spacing", "normal"),
        "align": d.get("text-align", inherited.get("align", "left")),
        "decoration": d.get("text-decoration", "none"),
        "transform": d.get("text-transform", inherited.get("transform", "none")),
        "overflow": d.get("overflow", "visible"),
        "fit": d.get("object-fit", "fill"),
        "whiteSpace": d.get("white-space", "normal"),
        "visibility": "visible",
        "_w": d.get("width"),
        "_h": d.get("height"),
        "_left": d.get("left"),
        "_top": d.get("top"),
    }


def _fake_box(el: dict, inherited: dict) -> tuple[dict, dict] | None:
    """(layout box, element record) for one parsed element."""
    if el["tag"] == "#text":
        return None
    st = _fake_style(el, inherited)
    if st["display"] == "none":
        return None
    a = el["attrs"]
    rec: dict = {"tag": el["tag"], "name": a.get("data-name") or a.get("aria-label") or a.get("id") or a.get("alt") or "", "cls": a.get("class", ""), "style": st}
    w = _px(st["_w"] or (a.get("width", "") + "px" if a.get("width") else None))
    h = _px(st["_h"] or (a.get("height", "") + "px" if a.get("height") else None))
    box: dict = {
        "w": w,
        "h": h,
        "wmode": "fixed" if st["_w"] or a.get("width") else "hug",
        "hmode": "fixed" if st["_h"] or a.get("height") else "hug",
        "absolute": st["position"] in ("absolute", "fixed"),
        "x": _px(st["_left"]),
        "y": _px(st["_top"]),
        "rec": rec,
    }
    texts = [c for c in el["children"] if c["tag"] == "#text"]
    kids = [c for c in el["children"] if c["tag"] != "#text"]
    if el["tag"] == "img":
        rec.update(kind="img", src=a.get("src", ""))
        box.update(kind="leaf")
        return box, rec
    if el["tag"] == "svg":
        rec.update(kind="svg", svg=el.get("svg", "<svg/>"))
        box.update(kind="leaf", w=w or 24, h=h or 24, wmode="fixed", hmode="fixed")
        return box, rec
    if el["tag"] in ("input", "textarea", "select"):
        rec.update(kind="input", text=a.get("value") or a.get("placeholder", ""), placeholder=not a.get("value"))
        box.update(kind="text", text=rec["text"], size=st["size"], wmode=box["wmode"] if w else "fill", wrap=False)
        return box, rec
    inline_only = all(k["tag"] in _INLINE_TAGS for k in kids)
    if (texts and inline_only) or not kids:
        words = " ".join(_all_text(el))
        if words:
            rec.update(kind="text", text=words)
            lh = st["lineHeight"]
            box.update(kind="text", text=words, size=st["size"], lh=_px(lh) if lh != "normal" else None, wrap=True)
            if box["wmode"] == "hug" and st["display"] in ("block", "flex"):
                box["wmode"] = "fill"
            return box, rec
        rec.update(kind="box", children=[])
        box.update(kind="leaf")
        return box, rec
    rec.update(kind="box", children=[])
    flex = st["display"] in ("flex", "inline-flex")
    box.update(
        kind="flex" if flex else "block",
        dir="row" if st["dir"].startswith("row") else "column",
        gap=st["columnGap"] if st["dir"].startswith("row") else st["rowGap"],
        pad=st["pad"],
        align=_layout_of(st)["align"],
        justify=_layout_of(st)["justify"],
        children=[],
    )
    if not flex and box["wmode"] == "hug":
        box["wmode"] = "fill"
    inherit = {k: st[k] for k in ("color", "font", "size", "weight", "lineHeight", "align", "transform")}
    for child in el["children"]:
        if child["tag"] == "#text":
            continue
        made = _fake_box(child, inherit)
        if made:
            cbox, crec = made
            box["children"].append(cbox)
            rec["children"].append(crec)
    return box, rec


def _all_text(el: dict) -> list[str]:
    out = []
    for c in el["children"]:
        if c["tag"] == "#text":
            out.append(c["text"])
        elif c["tag"] == "br":
            out.append("\n")
        else:
            out += _all_text(c)
    return out


def fake_tree(fragment: str, width: float) -> dict:
    """The stand-in for Chrome's measuring: the fragment's elements with rough boxes."""
    parser = _Tree()
    parser.feed(fragment)
    root_box = {"kind": "block", "w": width, "wmode": "fixed", "hmode": "hug", "pad": [0, 0, 0, 0], "children": []}
    records = []
    for el in parser.root["children"]:
        made = _fake_box(el, {})
        if made:
            root_box["children"].append(made[0])
            records.append(made[1])
    layout.layout(root_box, width)

    def finish(box: dict, x: float, y: float) -> None:
        rec = box["rec"]
        bx, by = x + box.get("bx", 0), y + box.get("by", 0)
        rec["box"] = [bx, by, box.get("bw", 0), box.get("bh", 0)]
        if rec.get("kind") in ("text", "input"):
            rec["textBox"] = rec["box"]
        for child in box.get("children", []):
            finish(child, bx, by)

    for box in root_box["children"]:
        finish(box, 0, 0)
    return {"w": width, "h": root_box.get("bh", 0), "nodes": records}


def width_for(parent: dict | None, default: float = 1440) -> float:
    """How wide the fragment is laid out: the parent frame's inner width, else `default`."""
    if parent is None or parent.get("type") != "frame":
        return default
    lay = parent.get("layout") or {}
    pad = lay.get("padding") or [0, 0, 0, 0]
    inner = parent["w"] - (pad[1] + pad[3] if lay.get("mode") != "none" else 0)
    return max(1.0, math.floor(inner)) if inner > 0 else default
