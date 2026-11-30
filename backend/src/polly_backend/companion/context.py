"""Screen context: what the Mac app read of the screen, capped, redacted and written as text.

The app (`Context/ContextReader.swift`) answers the `snapshot` op with
`{ok, app: {name, bundle}, title, selection, focusedSecure, elements: [{role, label, value, secure,
depth, frame: [x, y, w, h]}], image (base64), imageMime, imageFrame: {x, y, w, h}, blocked?}`.
The caps and the privacy rules run again here, so a reader that gets one wrong cannot leak.

Nothing here touches the disk: a screenshot lives as bytes for one tool result, and the text is
held in memory (`remember` / `last_text`) for the brain's next prompt, then dropped.

Caps (requirement 3.2; the same numbers and the same cases are in `AXSnapshotCaps.swift` and
`apps/macos/PollyTests/Fixtures/ax_caps_cases.json`): 300 elements, depth 12 below the window, 200
characters a value, 20 KB of label and value text, 400 ms to build. The rendered text is capped at
20 KB too."""

import base64
import binascii
import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

MAX_ELEMENTS = 300
MAX_DEPTH = 12
MAX_VALUE_CHARS = 200
MAX_BYTES = 20 * 1024
MAX_BUILD_MS = 400
THIN_LABELLED = 8
MAX_IMAGE_BYTES = 8 * 1024 * 1024
# shortcut: a pass of the tree is not kept past this; the brain reads it within one task.
REMEMBER_SECONDS = 120.0

# Browsers whose windows can be told apart by a private marker in the title (Safari, Chrome,
# Edge, Brave and their channels). Read only when the title shows no marker.
KNOWN_BROWSERS = (
    "com.apple.safari",
    "com.google.chrome",
    "com.microsoft.edgemac",
    "com.brave.browser",
)
# Any other browser is read only when "Read browser windows" is on, with no private check.
OTHER_BROWSERS = (
    "org.mozilla.firefox",
    "org.mozilla.nightly",
    "company.thebrowser.browser",
    "com.operasoftware.opera",
    "com.vivaldi.vivaldi",
    "com.duckduckgo.macos.browser",
    "com.kagi.kagimacos",
    "net.imput.helium",
    "org.torproject.torbrowser",
    "ru.yandex.desktop.yandex-browser",
    "com.sigmaos.sigmaos.macos",
    "com.pushplaylabs.sidekick",
)
PRIVATE_MARKER = re.compile(r"private|incognito|inprivate", re.IGNORECASE)

SECURE_ROLES = ("AXSecureTextField",)


# --- Caps -------------------------------------------------------------------------------------


@dataclass
class Element:
    id: str
    role: str
    label: str
    value: str
    frame: list[float] | None
    depth: int
    secure: bool = False


def _clip(text: Any) -> str:
    return text[:MAX_VALUE_CHARS] if isinstance(text, str) else ""


class Collector:
    """Takes elements in order and keeps the first that fit every cap. Shared by `walk` (a tree
    read live, with the time cap) and `from_wire` (a list that came from the app)."""

    def __init__(self) -> None:
        self.elements: list[Element] = []
        self.bytes = 0
        self.truncated = False

    def add(self, depth: int, role: str, label: str, value: str, secure: bool, frame: Any) -> bool:
        """False when nothing more can be added (count or size cap); the caller stops."""
        if len(self.elements) >= MAX_ELEMENTS:
            self.truncated = True
            return False
        secure = secure or role in SECURE_ROLES
        label = _clip(label)
        value = "" if secure else _clip(value)
        cost = len(label.encode()) + len(value.encode())
        if self.bytes + cost > MAX_BYTES:
            self.truncated = True
            return False
        self.bytes += cost
        box = [float(n) for n in frame] if _is_frame(frame) else None
        self.elements.append(
            Element(f"e{len(self.elements) + 1}", _clip(role), label, value, box, depth, secure)
        )
        return True


def _is_frame(frame: Any) -> bool:
    return (
        isinstance(frame, list | tuple)
        and len(frame) == 4
        and all(isinstance(n, int | float) and not isinstance(n, bool) for n in frame)
    )


@dataclass
class Walk:
    elements: list[Element]
    truncated: bool


def walk(
    root: Any,
    children: Callable[[Any], list[Any]],
    read: Callable[[Any], tuple[str, str, str, bool, Any]],
    now_ms: Callable[[], float],
) -> Walk:
    """Depth-first, parents before children. `read(node)` is where a real reader spends its time
    (`role, label, value, secure, frame`). Stops at the first cap that is hit."""
    start = now_ms()
    out = Collector()
    stack: list[tuple[Any, int]] = [(root, 0)]
    while stack:
        if now_ms() - start >= MAX_BUILD_MS:
            out.truncated = True
            break
        node, depth = stack.pop()
        role, label, value, secure, frame = read(node)
        if not out.add(depth, role, label, value, secure, frame):
            break
        kids = children(node)
        if depth < MAX_DEPTH:
            stack.extend((c, depth + 1) for c in reversed(kids))
        elif kids:
            out.truncated = True
    return Walk(out.elements, out.truncated)


def from_wire(items: Any) -> Walk:
    """The app's element list, capped again. Anything malformed is skipped."""
    out = Collector()
    if not isinstance(items, list):
        return Walk([], False)
    for item in items:
        if not isinstance(item, dict):
            continue
        depth = item.get("depth", 0)
        if not isinstance(depth, int) or isinstance(depth, bool) or depth < 0:
            continue
        if depth > MAX_DEPTH:
            out.truncated = True
            continue
        role, label, value = item.get("role"), item.get("label"), item.get("value")
        if not out.add(
            depth, _clip(role), _clip(label), _clip(value), item.get("secure") is True, item.get("frame")
        ):
            break
    return Walk(out.elements, out.truncated)


MAX_MENU = 150


def menus_from_wire(items: Any) -> list[Element]:
    """The menu bar's titles and any open menu's items (`menu` in the app's answer), as elements
    `m1`, `m2`... Names only (a menu has no values), capped like the window's."""
    out: list[Element] = []
    if not isinstance(items, list):
        return out
    for item in items[:MAX_MENU]:
        if not isinstance(item, dict):
            continue
        role, label, frame = _clip(item.get("role")), _clip(item.get("label")), item.get("frame")
        if not role or not (isinstance(frame, list) and len(frame) == 4 and all(isinstance(n, int | float) and not isinstance(n, bool) and math.isfinite(n) for n in frame)):
            continue
        out.append(Element(f"m{len(out) + 1}", role, label, "", [float(n) for n in frame], 0))
    return out


def is_thin(elements: list[Element]) -> bool:
    """Too little to read (a canvas, a game, a video): a picture is needed."""
    return sum(1 for e in elements if e.label) < THIN_LABELLED


# --- Privacy ----------------------------------------------------------------------------------


def blocked_reason(settings: Any, name: str, bundle: str, title: str) -> str | None:
    """Why this window must not be read, or None. `settings` is `CompanionSettings` (`deny_apps`,
    `browsers`). A deny entry matches a bundle id or an app name, ignoring case."""
    ids = {name.strip().lower(), bundle.strip().lower()} - {""}
    if ids & {d.strip().lower() for d in settings.deny_apps}:
        return "deny"
    b = bundle.lower()
    if any(b == k or b.startswith(k + ".") for k in KNOWN_BROWSERS):
        return "private" if PRIVATE_MARKER.search(title or "") else None
    if any(b == k or b.startswith(k + ".") for k in OTHER_BROWSERS):
        return None if settings.browsers else "browser"
    return None


def request_args(settings: Any, image: str, scope: str = "window", region: list[float] | None = None) -> dict[str, Any]:
    """What the app is told with the op, so it can refuse before it reads anything. `region`
    (global points): a close-up of that part of the screen instead of the window or display."""
    extra: dict[str, Any] = {"region": region} if region else {}
    return {
        **extra,
        "image": image,
        "scope": scope,
        "deny": list(settings.deny_apps),
        "knownBrowsers": list(KNOWN_BROWSERS),
        "otherBrowsers": list(OTHER_BROWSERS),
        "readBrowsers": bool(settings.browsers),
    }


# --- Text -------------------------------------------------------------------------------------


def safe_name(text: str) -> str:
    """An app or window name as a tool result field. A page title is text a stranger wrote, so it
    gets no control characters or line breaks, no angle brackets (it cannot forge the wrapper), and
    at most 100 characters."""
    flat = "".join(ch if ch.isprintable() else " " for ch in str(text))
    return " ".join(flat.split()).replace("<", "(").replace(">", ")")[:100]


def _one_line(text: str) -> str:
    return " ".join(text.replace('"', "'").split())


def render(
    app: str,
    bundle: str,
    title: str,
    selection: str,
    elements: list[Element],
    truncated: bool = False,
    menus: list[Element] | None = None,
) -> str:
    """The context text. Pinned by a snapshot test; change it only with that test. The menu bar
    and open menus follow the window's elements when the app sent them."""
    lines = [f"App: {_one_line(app)} ({_one_line(bundle)})" if bundle else f"App: {_one_line(app)}"]
    lines.append(f"Window: {_one_line(title)}")
    if selection:
        lines.append(f'Selection: "{_one_line(selection)}"')
    lines.append(f"Elements ({len(elements)}{', more not shown' if truncated else ''}):")
    for e in elements:
        line = f"{e.id} {e.role}"
        if e.label:
            line += f' "{_one_line(e.label)}"'
        if e.secure:
            line += " = [secure field, value not read]"
        elif e.value:
            line += f' = "{_one_line(e.value)}"'
        if e.frame:
            line += " [" + ",".join(str(round(n)) for n in e.frame) + "]"
        lines.append(line)
    if menus:
        lines.append(f"Menu bar and open menus ({len(menus)}):")
        for m in menus:
            line = f"{m.id} {m.role}"
            if m.label:
                line += f' "{_one_line(m.label)}"'
            if m.frame:
                line += " [" + ",".join(str(round(n)) for n in m.frame) + "]"
            lines.append(line)
    out: list[str] = []
    size = 0
    for line in lines:
        size += len(line.encode()) + 1
        if size > MAX_BYTES:
            out.append("(more not shown)")
            break
        out.append(line)
    return "\n".join(out)


# --- One read ---------------------------------------------------------------------------------


@dataclass
class ScreenContext:
    text: str = ""
    app: str = ""
    bundle: str = ""
    title: str = ""
    frame: dict[str, float] | None = None
    # The picture's bytes, for one tool result only. Never written anywhere.
    image: bytes | None = field(default=None, repr=False)
    image_mime: str = "image/jpeg"
    # Empty because of: "deny", "private", "browser", or an error word. "" when read.
    reason: str = ""
    thin: bool = False
    elements: int = 0
    # The picture's size in pixels (positions on it are given in these), when there is one.
    size: tuple[float, float] | None = None
    # What each element id is ({role, label, frame}): guides find their targets again by it.
    targets: dict[str, dict[str, Any]] = field(default_factory=dict)
    # Why there is no picture when one was asked for: "no-permission" (Screen Recording), "failed".
    image_error: str = ""

    @property
    def empty(self) -> bool:
        return not self.text


def _frame(value: Any) -> dict[str, float] | None:
    if isinstance(value, dict) and all(
        isinstance(value.get(k), int | float) and not isinstance(value.get(k), bool) for k in "xywh"
    ):
        return {k: float(value[k]) for k in "xywh"}
    return None


def _image(reply: dict[str, Any]) -> bytes | None:
    raw = reply.get("image")
    if not isinstance(raw, str) or not raw:
        return None
    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError):
        return None
    return data if 0 < len(data) <= MAX_IMAGE_BYTES else None


def parse(reply: dict[str, Any], settings: Any) -> ScreenContext:
    """The app's answer as a `ScreenContext`. A denied app, a private window or a browser that is
    off gives an empty one with no text and no picture, whatever the app sent."""
    if reply.get("ok") is not True:
        error = reply.get("error")
        return ScreenContext(reason=error if isinstance(error, str) and error else "failed")
    app = reply.get("app") if isinstance(reply.get("app"), dict) else {}
    name, bundle = _clip(app.get("name")), _clip(app.get("bundle"))
    title = _clip(reply.get("title"))
    blocked = reply.get("blocked") if isinstance(reply.get("blocked"), str) else None
    blocked = blocked_reason(settings, name, bundle, title) or blocked
    if blocked:
        return ScreenContext(reason=blocked)
    tree = from_wire(reply.get("elements"))
    menus = menus_from_wire(reply.get("menu"))
    selection = "" if reply.get("focusedSecure") is True else _clip(reply.get("selection"))
    size = reply.get("imageSize")
    return ScreenContext(
        size=(float(size[0]), float(size[1])) if isinstance(size, list) and len(size) == 2 and all(isinstance(n, int | float) and not isinstance(n, bool) and n > 0 for n in size) else None,
        targets={e.id: {"role": e.role, "label": e.label, "frame": e.frame} for e in [*tree.elements, *menus] if not e.secure},
        text=render(name, bundle, title, selection, tree.elements, tree.truncated, menus),
        app=name,
        bundle=bundle,
        title=title,
        frame=_frame(reply.get("imageFrame")),
        image=_image(reply),
        image_error=reply.get("imageError") if reply.get("imageError") in ("no-permission", "failed") else "",
        image_mime=reply.get("imageMime") if reply.get("imageMime") in ("image/jpeg", "image/png") else "image/jpeg",
        thin=is_thin(tree.elements),
        elements=len(tree.elements),
    )


Call = Callable[[str, dict[str, Any]], Any]


async def read_context(call: Call, settings: Any, image: str = "auto", scope: str = "window", region: list[float] | None = None) -> ScreenContext:
    """Asks the app (`call("snapshot", args)`). `image` is `auto` (a picture only when the tree is
    thin), `always` (`look`) or `never`. One more call is made when the tree turned out thin and
    the app sent no picture."""
    ctx = parse(await call("snapshot", request_args(settings, image, scope, region)), settings)
    if image == "auto" and not ctx.empty and ctx.thin and ctx.image is None:
        again = parse(await call("snapshot", request_args(settings, "always", scope)), settings)
        if not again.empty:
            ctx = again
    if image == "never":
        ctx.image = None
    return ctx


# --- The last text, for the brain ------------------------------------------------------------

_last: tuple[float, str] | None = None


def remember(text: str, now: float | None = None) -> None:
    global _last
    _last = (time.monotonic() if now is None else now, text) if text else None


def last_text(now: float | None = None) -> str:
    """The latest read, for the brain's prompt; it ends after `REMEMBER_SECONDS`."""
    if _last is None:
        return ""
    stamp, text = _last
    return text if (time.monotonic() if now is None else now) - stamp <= REMEMBER_SECONDS else ""


def forget() -> None:
    remember("")
