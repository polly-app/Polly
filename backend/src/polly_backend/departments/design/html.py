"""A frame, a layer or a whole page of a design as a standalone HTML page: one element per node
with the CSS from `style.py` inline, text escaped, lines and vectors as inline SVG, pictures as
files next to the page (for Chrome) or data URLs (for an exported file).

Every page carries a Content-Security-Policy that lets it load nothing but its own pictures and
run nothing but Polly's own measuring script."""

import base64
import html
import math
import secrets
from collections.abc import Callable

from . import style
from .assets import TYPES

AssetUrl = Callable[[str], str]


def _children(node: dict) -> list[str]:
    return node.get("children", []) if node["type"] in ("frame", "group") else []


def node_html(doc: dict, node_id: str, asset_url: AssetUrl, root: bool = False) -> str:
    """One node and everything under it. `root` places it at 0, 0 without rotation."""
    node = doc["nodes"][node_id]
    parent = None if root else doc["nodes"].get(node["parent"])
    css = style.node_css(node, parent, asset_url)
    if root:
        css["position"] = "absolute"
        css["left"] = "0"
        css["top"] = "0"
        css.pop("transform", None)
        if node["type"] != "group" and (node.get("flipX") or node.get("flipY")):
            css["transform"] = f"scale({-1 if node.get('flipX') else 1}, {-1 if node.get('flipY') else 1})"
        for key in ("flex", "flex-shrink", "align-self", "min-width", "min-height"):
            css.pop(key, None)
        if css.get("width") == "auto":
            css["width"] = style.px(node["w"])
        if css.get("height") == "auto" and node["type"] != "text":
            css["height"] = style.px(node["h"])
    inner = ""
    kind = node["type"]
    if kind == "text":
        # CSS text-transform does the case; the words stay as typed.
        inner = html.escape(node["text"], quote=False)
    elif kind == "line":
        inner = style.line_svg(node)
    elif kind == "vector":
        inner = style.vector_svg(node)
    else:
        inner = "".join(node_html(doc, c, asset_url) for c in _children(node) if c in doc["nodes"])
    label = html.escape(node["name"], quote=True)
    return f'<div data-id="{node_id}" data-name="{label}" style="{style.attr(style.style_attr(css))}">{inner}</div>'


def page_bounds(doc: dict, page: dict) -> tuple[float, float, float, float]:
    """The box around a page's top-level layers: x, y, w, h (an empty page is 1 x 1)."""
    from .ops import bounds_in_parent

    boxes = [bounds_in_parent(doc["nodes"][c]) for c in page["children"] if c in doc["nodes"]]
    if not boxes:
        return 0, 0, 1, 1
    x0 = min(b["x"] for b in boxes)
    y0 = min(b["y"] for b in boxes)
    x1 = max(b["x"] + b["w"] for b in boxes)
    y1 = max(b["y"] + b["h"] for b in boxes)
    return x0, y0, max(1, x1 - x0), max(1, y1 - y0)


# Measures every node: its box in page coordinates (relative to the page's own origin) and, for
# text, whether its words spill out of its box. Writes JSON into #polly-out for --dump-dom.
MEASURE = r"""
(() => {
  const out = {};
  const world = document.getElementById("polly-world");
  const base = world.getBoundingClientRect();
  const ox = Number(world.dataset.ox), oy = Number(world.dataset.oy);
  for (const el of world.querySelectorAll("[data-id]")) {
    const r = el.getBoundingClientRect();
    const spill = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
    out[el.dataset.id] = [r.left - base.left + ox, r.top - base.top + oy, r.width, r.height, spill ? 1 : 0];
  }
  const pre = document.createElement("pre");
  pre.id = "polly-out";
  pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
})();
"""


def csp(nonce: str = "") -> str:
    script = f"'nonce-{nonce}'" if nonce else "'none'"
    return (
        "default-src 'none'; img-src file: data:; style-src 'unsafe-inline'; "
        f"script-src {script}; font-src 'none'; connect-src 'none'; frame-src 'none'; "
        "form-action 'none'; base-uri 'none'"
    )


def document(
    body: str,
    width: float,
    height: float,
    *,
    title: str = "",
    background: str = "transparent",
    script: str = "",
    extra_css: str = "",
    grow: bool = False,
) -> str:
    """A whole HTML page `width` x `height` (`grow`: as tall as its content, for a PDF)."""
    nonce = secrets.token_hex(8) if script else ""
    run = f'<script nonce="{nonce}">{script}</script>' if script else ""
    w, h = max(1, math.ceil(width)), max(1, math.ceil(height))
    size = f"width:{w}px" if grow else f"width:{w}px;height:{h}px;overflow:hidden"
    return (
        "<!doctype html>\n<html><head><meta charset=\"utf-8\">"
        f'<meta http-equiv="Content-Security-Policy" content="{csp(nonce)}">'
        f"<title>{html.escape(title)}</title>"
        "<style>html,body{margin:0;padding:0}"
        f"body{{position:relative;{size};background:{background}}}"
        f"#polly-out{{display:none}}{extra_css}</style></head>"
        f"<body>{body}{run}</body></html>\n"
    )


def node_page(doc: dict, node_id: str, asset_url: AssetUrl, *, measure: bool = False) -> str:
    """A page holding one node at its own size, at 0, 0."""
    node = doc["nodes"][node_id]
    body = node_html(doc, node_id, asset_url, root=True)
    if measure:
        body = f'<div id="polly-world" data-ox="0" data-oy="0" style="position:absolute;left:0;top:0">{body}</div>'
    return document(body, node["w"] or 1, node["h"] or 1, title=node["name"], script=MEASURE if measure else "")


def whole_page(doc: dict, page: dict, asset_url: AssetUrl, *, measure: bool = False) -> str:
    """A page of the design: its top-level layers on its background, cropped to their box."""
    x, y, w, h = page_bounds(doc, page)
    inner = "".join(node_html(doc, c, asset_url) for c in page["children"] if c in doc["nodes"])
    world = (
        f'<div id="polly-world" data-ox="{style.fmt(x)}" data-oy="{style.fmt(y)}" '
        f'style="position:absolute;left:{style.px(-x)};top:{style.px(-y)}">{inner}</div>'
    )
    return document(world, w, h, title=page["name"], background=page["background"], script=MEASURE if measure else "")


def frames_pdf_page(doc: dict, frame_ids: list[str], asset_url: AssetUrl) -> str:
    """Frames one after another, each on a PDF page of its own size."""
    rules = []
    parts = []
    for i, fid in enumerate(frame_ids):
        node = doc["nodes"][fid]
        w, h = max(1, math.ceil(node["w"])), max(1, math.ceil(node["h"]))
        rules.append(f"@page p{i}{{size:{w}px {h}px;margin:0}} .p{i}{{page:p{i};width:{w}px;height:{h}px}}")
        parts.append(f'<section class="p{i}" style="position:relative;overflow:hidden;break-after:page">{node_html(doc, fid, asset_url, root=True)}</section>')
    first = doc["nodes"][frame_ids[0]]
    return document("".join(parts), first["w"], first["h"], title=doc["name"], extra_css="".join(rules), grow=True)


def data_url_assets(read: Callable[[str], bytes | None]) -> AssetUrl:
    """Pictures as data URLs (for a single-file HTML export)."""
    cache: dict[str, str] = {}

    def url(asset: str) -> str:
        if asset not in cache:
            data = read(asset)
            ext = asset.rsplit(".", 1)[-1]
            cache[asset] = f"data:{TYPES.get(ext, 'application/octet-stream')};base64,{base64.b64encode(data).decode()}" if data else ""
        return cache[asset]

    return url


def file_assets(prefix: str = "assets/") -> AssetUrl:
    return lambda asset: prefix + asset


def used_assets(doc: dict, node_ids: list[str] | None = None) -> set[str]:
    """Every asset the given nodes (all, when None) and their children use."""
    from .ops import subtree

    ids: list[str] = []
    if node_ids is None:
        ids = list(doc["nodes"])
    else:
        for nid in node_ids:
            ids += subtree(doc, nid)
    found: set[str] = set()
    for nid in ids:
        node = doc["nodes"].get(nid)
        if node is None:
            continue
        if node.get("asset"):
            found.add(node["asset"])
        for p in node.get("fills", []):
            if p.get("type") == "image" and p.get("asset"):
                found.add(p["asset"])
    return found
