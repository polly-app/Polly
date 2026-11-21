"""The render report: what each moment of a render shows, saved next to the file.

    {"version": 1, "kind": "video", "width": 1920, "height": 1080, "seconds": 15,
     "duration": 15, "fps": 30,
     "scenes": [{"id": "intro", "title": "Intro", "from": 0, "to": 4,
                 "elements": [{"id": "title", "label": "title", "from": 0, "to": 4,
                               "tag": "h1", "track": 1,
                               "box": [x, y, w, h] as 0..1 of the frame, or null,
                               "boxes": [{"at": 2, "box": [x, y, w, h] in pixels}]}]}],
     "elements": [{"id", "label", "from", "to", "tag", "track", "scene"}],
     "checks": [{"code", "why", "hint", "severity", "element", "at"}],
     "sound": {"lufs": -15.2, "words": "good", "beats": [...], "bpm": 120} | null}

Scenes are elements with `data-scene` (or class `scene`); without any, the whole film is one
scene. Elements are those with an id and a `data-start`. `element_at` finds the element under a
note's spot."""

from dataclasses import asdict

from .checks import loudness_words, number, root, tags
from .port import AudioFacts, Finding, Layout

FPS = 30


def _element(
    eid: str, start: float, to: float, samples: list[dict], width: int, height: int, label: str = "",
    tag: str = "", track: float | None = None,
) -> dict:
    """One element of a scene: its pixel boxes over time, and one box as 0..1 of the frame (the
    first sample) for editors that draw it. `tag` is its HTML tag (video, audio, img, h1...) and
    `track` its `data-track-index`, for the editor's timeline."""
    box = None
    if samples and width and height:
        x, y, w, h = samples[0]["box"]
        box = [round(x / width, 4), round(y / height, 4), round(w / width, 4), round(h / height, 4)]
    return {
        "id": eid, "label": label or eid, "from": start, "to": to, "tag": tag,
        "track": int(track) if track is not None else None, "box": box, "boxes": samples,
    }


def _timed(html: str, seconds: float) -> list[dict]:
    rows = []
    for tag in tags(html):
        eid = tag.attrs.get("id", "")
        if not eid or "data-composition-id" in tag.attrs:
            continue
        start = number(tag.attrs.get("data-start"))
        if start is None:
            continue
        length = number(tag.attrs.get("data-duration"))
        end = number(tag.attrs.get("data-end"))
        to = end if end is not None else start + length if length is not None else seconds
        rows.append(
            {
                "id": eid,
                "from": start,
                "to": min(to, seconds) if seconds else to,
                "scene": "data-scene" in tag.attrs or "scene" in tag.attrs.get("class", "").split(),
                "title": tag.attrs.get("data-title") or tag.attrs.get("data-scene") or eid,
                "label": tag.attrs.get("data-label") or tag.attrs.get("aria-label") or eid,
                "tag": tag.name,
                "track": number(tag.attrs.get("data-track-index")),
            }
        )
    return rows


def build(
    html: str,
    kind: str,
    width: int,
    height: int,
    seconds: float | None,
    layout: Layout | None = None,
    checks: list[Finding] | None = None,
    sound: AudioFacts | None = None,
) -> dict:
    top = root(html)
    if seconds is None and top is not None:
        seconds = number(top.attrs.get("data-duration"))
    length = float(seconds or 0)
    timed = _timed(html, length)
    boxes: dict[str, list[dict]] = {}
    for at, row in sorted((layout.at if layout else {}).items()):
        for box in row:
            boxes.setdefault(box.id, []).append({"at": at, "box": [box.x, box.y, box.w, box.h]})
    scenes = [t for t in timed if t["scene"]] or [
        {"id": "", "title": "Whole", "from": 0.0, "to": length, "scene": True}
    ]
    out_scenes = []
    for scene in scenes:
        elements = [
            _element(t["id"], t["from"], t["to"], boxes.get(t["id"], []), width, height, t["label"], t["tag"], t["track"])
            for t in timed
            if not t["scene"] and t["from"] < max(scene["to"], scene["from"] + 1e-6) and t["to"] > scene["from"]
        ]
        if not elements and not timed:
            # A poster or game: every element with a box is in the one scene.
            elements = [_element(eid, 0.0, length, b, width, height) for eid, b in boxes.items()]
        out_scenes.append(
            {"id": scene["id"], "title": scene["title"], "from": scene["from"], "to": scene["to"], "elements": elements}
        )
    return {
        "version": 1,
        "kind": kind,
        "width": width,
        "height": height,
        "seconds": length,
        "duration": length,
        "fps": FPS,
        "scenes": out_scenes,
        # Every timed element once, scenes included, for the editor's timeline tracks.
        "elements": [
            {"id": t["id"], "label": t["label"], "from": t["from"], "to": t["to"], "tag": t["tag"],
             "track": int(t["track"]) if t["track"] is not None else None, "scene": t["scene"]}
            for t in timed
        ],
        "checks": [asdict(f) for f in checks or []],
        "sound": None
        if sound is None
        else {
            "lufs": sound.lufs,
            "truePeak": sound.true_peak,
            "words": loudness_words(sound.lufs),
            "beats": sound.beats[:400],
            "bpm": sound.bpm,
            "seconds": sound.seconds,
        },
    }


def scene_at(report: dict, at: float | None) -> dict | None:
    scenes = report.get("scenes") or []
    if at is None:
        return scenes[0] if scenes else None
    return next((s for s in scenes if s["from"] <= at < s["to"]), scenes[-1] if scenes else None)


def element_at(report: dict, at: float | None, x: float, y: float) -> str | None:
    """The id of the smallest element whose box holds the spot (x, y as 0..1 of the frame) at
    moment `at`, or None when no box is known there."""
    width, height = float(report.get("width") or 0), float(report.get("height") or 0)
    if not width or not height:
        return None
    px, py = x * width, y * height
    best: tuple[float, str] | None = None
    for scene in report.get("scenes") or []:
        for el in scene.get("elements") or []:
            if at is not None and not (el["from"] <= at <= el["to"]):
                continue
            samples = el.get("boxes") or []
            if not samples:
                continue
            sample = min(samples, key=lambda s: abs(s["at"] - (at if at is not None else 0)))
            bx, by, bw, bh = sample["box"]
            if bx <= px <= bx + bw and by <= py <= by + bh:
                area = bw * bh
                if best is None or area < best[0]:
                    best = (area, el["id"])
    return best[1] if best else None


def sample_times(html: str, seconds: float | None) -> list[float]:
    """The moments to sample boxes at: each scene's middle, or a few across the film."""
    length = float(seconds or 0)
    timed = _timed(html, length)
    scenes = [t for t in timed if t["scene"]]
    if scenes:
        return sorted({round((s["from"] + s["to"]) / 2, 2) for s in scenes})[:12]
    if length <= 0:
        return [0.0]
    return [round(length * f, 2) for f in (0.1, 0.5, 0.9)]
