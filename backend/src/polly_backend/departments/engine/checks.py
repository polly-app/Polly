"""Quick checks, pure: no browser, no files. Over the saved page (size, length, network), over a
layout dump (text cut off, safe areas, contrast, size), over HyperFrames' own check report, and
over a rendered file's measures (frozen frames, flashing, loudness). Each returns `Finding`s."""

import contextlib
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser

from .port import Finding

# Text must keep this share of the frame clear on each side (title-safe).
SAFE_MARGIN = 0.05
# Pixels a box may spill before it counts.
TOLERANCE = 2
# WCAG: more than three general flashes in any one second is unsafe.
FLASHES_PER_SECOND = 3
# A frozen stretch longer than this is worth telling.
FREEZE_SECONDS = 2.0

_NETWORK = re.compile(
    r"""(?:\b(?:src|href|poster|data-src)\s*=\s*["']?|url\(\s*["']?|@import\s+["']|"""
    r"""\b(?:fetch|import)\s*\(\s*["'`]|\bfrom\s+["'])\s*((?:https?:)?//[^\s"')`]+)""",
    re.IGNORECASE,
)


@dataclass
class Tag:
    name: str
    attrs: dict[str, str]
    text: str = ""
    children: list["Tag"] = field(default_factory=list)


_VOID = frozenset({"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"})


class _Parser(HTMLParser):

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tags: list[Tag] = []
        self._open: list[Tag] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = Tag(tag, {k: v or "" for k, v in attrs})
        self.tags.append(node)
        if self._open:
            self._open[-1].children.append(node)
        if tag not in _VOID:
            self._open.append(node)

    def handle_endtag(self, tag: str) -> None:
        for i in range(len(self._open) - 1, -1, -1):
            if self._open[i].name == tag:
                del self._open[i:]
                return

    def handle_data(self, data: str) -> None:
        if self._open and self._open[-1].name not in ("script", "style"):
            for node in self._open:
                node.text += data


def tags(html: str) -> list[Tag]:
    parser = _Parser()
    # A broken page has whatever was read so far.
    with contextlib.suppress(Exception):
        parser.feed(html)
        parser.close()
    return parser.tags


def root(html: str) -> Tag | None:
    """The composition's root: the element with `data-composition-id`."""
    return next((t for t in tags(html) if "data-composition-id" in t.attrs), None)


def number(value: str | None) -> float | None:
    try:
        return float(value) if value not in (None, "") else None
    except ValueError:
        return None


# --- The saved page -----------------------------------------------------------------------------


def network(html: str) -> list[Finding]:
    """Anything the page would load from the internet. Rendering runs with no network."""
    found = []
    for url in dict.fromkeys(m.group(1) for m in _NETWORK.finditer(html)):
        found.append(
            Finding(
                "network",
                f"it loads {url[:80]} from the internet",
                "copy the file into the composition's folder and use its local name",
            )
        )
    return found


def page(
    html: str, kind: str, width: int, height: int, seconds: float | None, max_seconds: float
) -> list[Finding]:
    """Checks on the page itself: it loads nothing from the internet, its size is the format's,
    and its length fits."""
    found = network(html)
    if kind == "game":
        if "<canvas" not in html.lower() and "three" not in html.lower():
            found.append(
                Finding("no_canvas", "the game has no canvas", "draw the game on a <canvas> element")
            )
        return found
    top = root(html)
    if top is None:
        found.append(
            Finding(
                "no_root",
                "the page has no element with data-composition-id",
                "keep the template's root element and put everything inside it",
            )
        )
        return found
    w, h = number(top.attrs.get("data-width")), number(top.attrs.get("data-height"))
    if (w, h) != (width, height):
        found.append(
            Finding(
                "wrong_size",
                f"the root is {int(w or 0)}x{int(h or 0)}, the format is {width}x{height}",
                f'set data-width="{width}" and data-height="{height}" on the root, and size the '
                "page to match",
            )
        )
    if kind in ("video", "clip"):
        length = number(top.attrs.get("data-duration"))
        if length is None or length <= 0:
            found.append(
                Finding(
                    "no_length",
                    "the root has no data-duration",
                    "set data-duration on the root to the length in seconds",
                )
            )
        elif length > max_seconds:
            found.append(
                Finding(
                    "too_long",
                    f"it is {length:g} s long, the longest allowed is {max_seconds:g} s",
                    "cut it down",
                )
            )
        elif seconds and abs(length - seconds) > 0.5:
            found.append(
                Finding(
                    "length",
                    f"it is {length:g} s long, the job asked for {seconds:g} s",
                    "match the job's length unless the plan says otherwise",
                    severity="warning",
                )
            )
        if "__timelines" not in html:
            found.append(
                Finding(
                    "no_timeline",
                    "the page never registers its timeline",
                    'keep the template\'s window.__timelines["main"] = tl line',
                )
            )
    return found


# --- A layout dump ------------------------------------------------------------------------------


def _rgb(color: str) -> tuple[float, float, float] | None:
    color = color.strip().lower()
    m = re.fullmatch(r"#([0-9a-f]{6})", color)
    if m:
        v = m.group(1)
        return tuple(int(v[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]
    m = re.fullmatch(r"rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)", color)
    if m:
        if m.group(4) not in (None, "1", "100%") and float(m.group(4).rstrip("%")) == 0:
            return None  # fully transparent
        return tuple(float(m.group(i)) / 255 for i in (1, 2, 3))  # type: ignore[return-value]
    return None


def contrast(fg: str, bg: str) -> float | None:
    """The WCAG contrast ratio of two colours (1..21), None when either cannot be read."""
    a, b = _rgb(fg), _rgb(bg)
    if a is None or b is None:
        return None

    def lum(c: tuple[float, float, float]) -> float:
        lin = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]

    hi, lo = sorted((lum(a), lum(b)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def layout(dump: dict, width: int, height: int) -> list[Finding]:
    """Checks over a layout dump:

        {"width": 1920, "height": 1080, "elements": [{"id": "title", "at": 4.0, "text": "...",
         "box": [x, y, w, h], "textBox": [x, y, w, h], "scroll": [w, h], "client": [w, h],
         "color": "#fff",
         "background": "#000", "fontSize": 72, "bold": true}, ...]}
    """
    found: list[Finding] = []
    dw, dh = int(dump.get("width") or 0), int(dump.get("height") or 0)
    if (dw, dh) != (width, height):
        found.append(
            Finding(
                "wrong_size",
                f"the page is {dw}x{dh}, the format is {width}x{height}",
                f"size the page to {width}x{height}",
            )
        )
    mx, my = width * SAFE_MARGIN, height * SAFE_MARGIN
    for el in dump.get("elements", []):
        text = str(el.get("text") or "").strip()
        if not text:
            continue
        eid, at = str(el.get("id") or ""), number(str(el.get("at"))) if el.get("at") is not None else None
        sw, sh = (el.get("scroll") or [0, 0])[:2]
        cw, ch = (el.get("client") or [0, 0])[:2]
        if sw > cw + TOLERANCE or sh > ch + TOLERANCE:
            found.append(
                Finding("text_cut_off", "text cut off", "shorten it or lower the font size", element=eid, at=at)
            )
        # Where the text itself is (a text box may be wider than its words).
        x, y, w, h = (el.get("textBox") or el.get("box") or [0, 0, 0, 0])[:4]
        if x < mx - TOLERANCE or y < my - TOLERANCE or x + w > width - mx + TOLERANCE or y + h > height - my + TOLERANCE:
            found.append(
                Finding(
                    "outside_safe_area",
                    "text outside the safe area",
                    f"keep text {int(mx)} px from the left and right and {int(my)} px from the top "
                    "and bottom",
                    element=eid,
                    at=at,
                )
            )
        ratio = contrast(str(el.get("color") or ""), str(el.get("background") or ""))
        size = float(el.get("fontSize") or 0)
        large = size >= 24 or (bool(el.get("bold")) and size >= 18.66)
        need = 3.0 if large else 4.5
        if ratio is not None and ratio < need:
            found.append(
                Finding(
                    "poor_contrast",
                    f"poor contrast ({ratio:.1f}:1, needs {need:g}:1)",
                    "make the text or its background lighter or darker",
                    element=eid,
                    at=at,
                )
            )
    return found


# --- HyperFrames' check report ------------------------------------------------------------------

_SECTIONS = ("lint", "runtime", "layout", "contrast", "motion", "craft", "audio")
# Findings HyperFrames raises as advice for its own workflow, not faults in the work.
_ADVICE = {"film_silent", "audio_none", "first_frame_empty"}


def from_hyperframes(report: dict) -> list[Finding]:
    """`hyperframes check --json` as findings: its errors block, its warnings are told."""
    found: list[Finding] = []
    for section in _SECTIONS:
        part = report.get(section)
        if not isinstance(part, dict):
            continue
        for f in part.get("findings", []) or []:
            if not isinstance(f, dict):
                continue
            severity = f.get("severity")
            code = str(f.get("code") or section)
            if severity not in ("error", "warning") or code in _ADVICE:
                continue
            selector = str(f.get("selector") or "")
            element = selector[1:] if re.fullmatch(r"#[\w-]+", selector) else ""
            found.append(
                Finding(
                    code,
                    str(f.get("message") or code.replace("_", " ")).split(" — ")[0][:200],
                    str(f.get("fixHint") or "")[:200],
                    severity="error" if severity == "error" else "warning",
                    element=element,
                    at=number(str(f.get("time"))) if f.get("time") is not None else None,
                )
            )
    return found


# --- A rendered file ----------------------------------------------------------------------------


def flash_times(luma: list[float], fps: float) -> list[float]:
    """Moments (seconds) where more than three flashes happen within one second. `luma` is each
    frame's mean brightness, 0..255. A flash is a pair of opposite changes of 10% or more."""
    if fps <= 0 or len(luma) < 3:
        return []
    step = 0.1 * 255
    changes: list[tuple[int, int]] = []  # (frame, +1 or -1)
    base = luma[0]
    for i, v in enumerate(luma[1:], start=1):
        if abs(v - base) >= step:
            changes.append((i, 1 if v > base else -1))
            base = v
        elif (v - base) * (changes[-1][1] if changes else 0) > 0:
            base = v  # keep following a change in the same direction
    flashes = [changes[i][0] for i in range(1, len(changes)) if changes[i][1] != changes[i - 1][1]]
    times: list[float] = []
    window = round(fps)
    for i, frame in enumerate(flashes):
        inside_second = [f for f in flashes[i:] if f - frame < window]
        # Two opposite changes make one flash.
        if len(inside_second) / 2 > FLASHES_PER_SECOND:
            t = round(frame / fps, 2)
            if not times or t - times[-1] >= 1:
                times.append(t)
    return times


def freezes(ffmpeg_log: str) -> list[tuple[float, float]]:
    """(start, length) of each frozen stretch, from ffmpeg's freezedetect log."""
    starts = [float(m) for m in re.findall(r"freeze_start:\s*([\d.]+)", ffmpeg_log)]
    lengths = [float(m) for m in re.findall(r"freeze_duration:\s*([\d.]+)", ffmpeg_log)]
    return [(s, lengths[i] if i < len(lengths) else 0.0) for i, s in enumerate(starts)]


def loudness_words(lufs: float | None) -> str:
    """Loudness in plain words, for the editor and the agent."""
    if lufs is None:
        return "silent"
    if lufs < -26:
        return "too quiet"
    if lufs > -9:
        return "too loud"
    return "good"


def file_findings(
    frozen: list[tuple[float, float]], flashes: list[float], lufs: float | None, expects_sound: bool
) -> list[Finding]:
    found = [
        Finding(
            "flashing",
            "it flashes more than three times in one second",
            "slow the flashes down or make them softer",
            at=t,
        )
        for t in flashes[:1]
    ]
    found += [
        Finding(
            "frozen",
            f"the picture does not move for {length:.0f} s",
            "add motion there or shorten that stretch",
            severity="warning",
            at=start,
        )
        for start, length in frozen
        if length >= FREEZE_SECONDS
    ][:3]
    words = loudness_words(lufs)
    if lufs is not None and words != "good":
        found.append(
            Finding(
                "loudness",
                f"the sound is {words} ({lufs:.0f} LUFS)",
                "aim for about -14 LUFS",
                severity="warning",
            )
        )
    elif lufs is None and expects_sound:
        found.append(Finding("silent", "it has no sound", "add the voice-over or music", severity="warning"))
    return found
