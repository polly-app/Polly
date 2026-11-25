"""Notes: the user's feedback pinned to a moment, a spot and (when the render report knows it)
an element, with a still of that frame. Adding a note only saves it (state "open"), so the user
can pin several. "Send back" (`tray.comment`) sends the item back with its text and every open
note in one new version; the maker marks each note dealt with or not in that version.

A note can also be about a stretch of time (`to`, marked on the timeline), carry strokes drawn
over the picture (`marks`, burned into the still the editor sends), name the element the user
picked with Select, or hold a change made by hand on the timeline (`edit`: split, delete, move,
trim, speed, volume), which the maker applies. Until it is sent back a note can be changed or
removed; once the maker has marked it, the user can reopen it on the newest version."""

import base64
import binascii
import contextlib
import json
import shutil
from typing import TYPE_CHECKING

from . import engine, rules, studio
from .engine import report
from .engine.refusal import Refusal, clock
from .errors import KitError, NotFound
from .models import Item, Note, NoteEdit, wire

if TYPE_CHECKING:
    from .service import DepartmentService

STILL_LIMIT = 6 * 1024 * 1024
MAX_STROKES = 24
MAX_POINTS = 400


def _publish(svc: "DepartmentService", kind: str, note: Note) -> None:
    svc.publish({"type": kind, "note": wire(note)})


def _report(svc: "DepartmentService", item: Item) -> dict:
    dept = svc.department(item.departmentId)
    path = svc.store.file_path(svc.kind_of(dept).workspace, item.report) if item.report else None
    try:
        return json.loads(path.read_text(encoding="utf-8")) if path else {}
    except (OSError, ValueError):
        return {}


def _picture(data_url: str) -> bytes | None:
    """A PNG or JPEG sent as a data URL (the editor's screenshot of the page)."""
    head, _, body = data_url.partition(",")
    if head not in ("data:image/png;base64", "data:image/jpeg;base64"):
        return None
    try:
        raw = base64.b64decode(body, validate=True)
    except (binascii.Error, ValueError):
        return None
    if len(raw) > STILL_LIMIT or not raw.startswith((b"\x89PNG", b"\xff\xd8")):
        return None
    return raw


async def _still(svc: "DepartmentService", item: Item, note: Note, picture: bytes | None) -> str:
    """The frame's picture for the note, as a path in the department's folder, or ""."""
    out = studio.folder(svc, item) / "notes" / f"{note.id}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        if picture is not None:
            out.write_bytes(picture)
        elif studio.has_page(svc, item) and item.kind in ("video", "clip", "poster") and engine.status()["ready"]:
            base = studio.folder(svc, item)
            moment = (note.at + note.to) / 2 if note.at is not None and note.to is not None else note.at or 0.0
            [shot] = await engine.get().stills(base, studio.ENTRY, [moment], base / "notes" / f".{note.id}")
            shutil.move(str(shot), out)
            shutil.rmtree(base / "notes" / f".{note.id}", ignore_errors=True)
        else:
            source = svc.store.file_path(svc.kind_of(svc.department(item.departmentId)).workspace, item.cover or item.file)
            if source is None or not source.is_file() or source.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
                return ""
            shutil.copyfile(source, out)
    except (Refusal, OSError, ValueError, KitError):
        return ""
    return studio.relative(svc, item, out)


def _marks(marks: list[list[list[float]]]) -> list[list[list[float]]]:
    """Strokes kept to the frame (0..1) and to a size worth storing."""
    out = []
    for stroke in marks[:MAX_STROKES]:
        points = [
            [round(min(1.0, max(0.0, float(p[0]))), 4), round(min(1.0, max(0.0, float(p[1]))), 4)]
            for p in stroke[:MAX_POINTS]
            if len(p) == 2
        ]
        if points:
            out.append(points)
    return out


def _element_ids(found: dict) -> set[str]:
    """Every element the render report knows: scenes, the elements in them, the timeline's."""
    scenes = found.get("scenes") or []
    ids = {el["id"] for scene in scenes for el in scene.get("elements") or []}
    ids |= {scene["id"] for scene in scenes if scene.get("id")}
    return ids | {el["id"] for el in found.get("elements") or []}


def _length(item: Item) -> float | None:
    return (item.format.seconds if item.format else None) if item.kind in ("video", "clip", "audio") else None


def _moment(item: Item, at: float | None) -> float | None:
    if item.kind not in ("video", "clip", "audio"):
        return None
    length = _length(item)
    return max(0.0, min(float(at or 0.0), float(length or at or 0.0)))


async def add(
    svc: "DepartmentService",
    item_id: str,
    text: str,
    at: float | None,
    x: float,
    y: float,
    picture: str = "",
    *,
    to: float | None = None,
    element: str | None = None,
    marks: list[list[list[float]]] | None = None,
    edit: NoteEdit | None = None,
) -> Note:
    from . import tray

    item = svc.item(item_id)
    if item.kind == "design":
        raise KitError("Pin a comment on the design instead: open it and press C.")
    text = text.strip()
    if not text:
        raise KitError("Write what to change.")
    tray.check_move(svc, item, "comment")
    at = _moment(item, at)
    if to is not None and at is not None:
        to = _moment(item, to)
        if to is not None and to - at < 0.05:
            to = None
    else:
        to = None
    found = _report(svc, item)
    if edit is not None:
        if item.kind not in ("video", "clip"):
            raise KitError("Timeline edits are for videos and clips.")
        ids = _element_ids(found)
        if ids and edit.element not in ids:
            raise KitError(f"There is no element #{edit.element} in this version.")
        if edit.op in ("move", "trim") and (edit.start is None or edit.end is None or edit.end <= edit.start):
            raise KitError("A move or trim needs a start before its end.")
        if edit.op in ("speed", "volume") and edit.value is None:
            raise KitError(f"Say the {edit.op} to set.")
    note = Note(itemId=item.id, at=at, to=to, x=x, y=y, text=text, marks=_marks(marks or []), edit=edit)
    raw = _picture(picture) if picture else None
    if picture and raw is None:
        raise KitError("The picture must be a PNG or JPEG under 6 MB.")
    note.still = await _still(svc, item, note, raw)
    picked = element if element and element in _element_ids(found) else None
    # A stretch has no spot, so only an element picked for it (a clip's note) names one.
    note.element = edit.element if edit else picked or (None if to is not None else report.element_at(found, at, x, y))
    _keep(svc, item, note)
    return note


def _keep(svc: "DepartmentService", item: Item, note: Note) -> None:
    svc.store.notes[note.id] = note
    item.notes.append(note.id)
    svc.store.save()
    _publish(svc, "note.added", note)
    svc._item_changed(item)


def _own_open(svc: "DepartmentService", item_id: str, note_id: str) -> tuple[Item, Note]:
    """A note the user may still change: open, not yet sent back, on a version that takes notes."""
    from . import tray

    item = svc.item(item_id)
    note = svc.store.notes.get(note_id)
    if note is None or note.itemId != item.id:
        raise NotFound("There is no note with that id on this item.")
    if note.versionId or note.state != "open":
        raise KitError("This note was already sent back, so it can no longer be changed.")
    tray.check_move(svc, item, "comment")
    return item, note


def change(svc: "DepartmentService", item_id: str, note_id: str, text: str) -> Note:
    """New words for a note not yet sent back."""
    _, note = _own_open(svc, item_id, note_id)
    text = text.strip()
    if not text:
        raise KitError("Write what to change.")
    note.text = text
    svc.store.save()
    _publish(svc, "note.updated", note)
    return note


def remove(svc: "DepartmentService", item_id: str, note_id: str) -> None:
    """Drops a note not yet sent back, with its still."""
    item, note = _own_open(svc, item_id, note_id)
    if note.still:
        path = svc.store.file_path(svc.kind_of(svc.department(item.departmentId)).workspace, note.still)
        if path is not None:
            with contextlib.suppress(OSError):
                path.unlink()
    del svc.store.notes[note.id]
    with contextlib.suppress(ValueError):
        item.notes.remove(note.id)
    svc.store.save()
    svc.publish({"type": "note.removed", "noteId": note.id, "itemId": item.id})
    svc._item_changed(item)


def newest_of(svc: "DepartmentService", item: Item) -> Item:
    """The newest version of the piece an item belongs to."""
    group = item.group or item.id
    versions = [i for i in svc.store.items_of_job(item.jobId) if (i.group or i.id) == group]
    return max(versions, key=lambda i: i.version, default=item)


async def reopen(svc: "DepartmentService", item_id: str, note_id: str) -> Note:
    """A note the maker has marked, put again on the newest version: same moment, stretch,
    spot, drawing and edit, with a fresh still of how that moment looks now."""
    from . import tray

    item = svc.item(item_id)
    old = svc.store.notes.get(note_id)
    if old is None or old.itemId != item.id:
        raise NotFound("There is no note with that id on this item.")
    if not old.versionId:
        raise KitError("This note has not been sent back yet; change it instead.")
    target = newest_of(svc, item)
    if any(n.reopens == old.id and not n.versionId for n in svc.store.notes_of(target.id)):
        raise KitError("This note is already reopened on the newest version.")
    tray.check_move(svc, target, "comment")
    note = Note(
        itemId=target.id, at=old.at, to=old.to, x=old.x, y=old.y, text=old.text,
        marks=old.marks, edit=old.edit, element=old.element, reopens=old.id,
    )
    note.still = await _still(svc, target, note, None)
    _keep(svc, target, note)
    return note


def open_notes(svc: "DepartmentService", item: Item) -> list[Note]:
    """The item's notes not yet sent back."""
    return [n for n in svc.store.notes_of(item.id) if n.state == "open" and not n.versionId]


def sent_with(svc: "DepartmentService", notes: list[Note], version: Item) -> None:
    """Marks notes as sent back with the new version."""
    for note in notes:
        note.versionId = version.id
        _publish(svc, "note.updated", note)
    if notes:
        svc.store.save()


def _pct(v: float) -> int:
    return round(v * 100)


def drawing_box(marks: list[list[list[float]]]) -> list[float] | None:
    """The box around a drawing, [x, y, w, h] as 0..1 of the frame, or None."""
    points = [p for stroke in marks for p in stroke]
    if not points:
        return None
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return [round(min(xs), 4), round(min(ys), 4), round(max(xs) - min(xs), 4), round(max(ys) - min(ys), 4)]


def _secs(t: float | None) -> str:
    return f"{clock(t)} ({t:g} s)" if t is not None else "?"


def edit_words(edit: NoteEdit, at: float | None) -> str:
    """A hand edit as an instruction: "move #title to 0:02 (2.4 s) to 0:05 (5 s), it was ..."."""
    el = f"#{edit.element}"
    if edit.op == "split":
        return f"split {el} at {_secs(at)} into two elements"
    if edit.op == "delete":
        return f"delete {el}"
    if edit.op in ("move", "trim"):
        verb = "move" if edit.op == "move" else "trim"
        was = f" (it was {_secs(edit.wasStart)} to {_secs(edit.wasEnd)})" if edit.wasStart is not None else ""
        return f"{verb} {el} to run from {_secs(edit.start)} to {_secs(edit.end)}{was}; set its data-start and data-duration and shift its animations to match"
    if edit.op == "speed":
        return f"play {el} at {edit.value:g}x speed"
    return f"set the volume of {el} to {round((edit.value or 0) * 100)}%"


def describe(svc: "DepartmentService", note: Note, item: Item) -> str:
    """One note for a maker's message: moment or stretch, spot, element, drawing, hand edit,
    words (as data), still."""
    parts = []
    if note.at is not None and note.to is not None:
        parts.append(f"over the stretch from {_secs(note.at)} to {_secs(note.to)}")
    elif note.at is not None:
        parts.append(f"at {clock(note.at)} ({note.at:g} s)")
    box = drawing_box(note.marks)
    if box:
        x, y, w, h = box
        parts.append(
            f"a drawing around {_pct(x)}-{_pct(x + w)}% across, {_pct(y)}-{_pct(y + h)}% down"
            + ("" if note.reopens else " (drawn on the frame's picture)")
        )
    elif not note.edit and note.to is None:
        parts.append(f"spot {_pct(note.x)}% across, {_pct(note.y)}% down")
    if note.element:
        parts.append(f"element #{note.element}")
    if note.edit:
        parts.append(f"a timeline edit to apply: {edit_words(note.edit, note.at)}")
    if note.reopens:
        parts.append("reopened: an earlier version marked it dealt with, but the user says it still is not right")
    line = f"- note {note.id}, " + ", ".join(parts) + f": {rules.quote(note.text, 1200)}"
    if note.still:
        path = svc.store.file_path(svc.kind_of(svc.department(item.departmentId)).workspace, note.still)
        if path is not None:
            line += f"\n  the frame: {path}"
    return line


def listing(svc: "DepartmentService", item_id: str) -> list[Note]:
    svc.item(item_id)
    return svc.store.notes_of(item_id)


def for_maker(svc: "DepartmentService", agent_id: str, item_id: str) -> dict:
    """`notes_for`: every note on this result and its earlier versions, newest version last."""
    _, item = studio.own_item(svc, agent_id, item_id)
    group = item.group or item.id
    versions = sorted(
        (i for i in svc.store.items_of_job(item.jobId) if (i.group or i.id) == group), key=lambda i: i.version
    )
    workspace = svc.kind_of(svc.department(item.departmentId)).workspace
    rows = []
    for version in versions:
        for note in svc.store.notes_of(version.id):
            still = svc.store.file_path(workspace, note.still) if note.still else None
            rows.append(
                {
                    "noteId": note.id,
                    "onVersion": version.version,
                    "forItem": note.versionId,
                    "at": note.at,
                    "clock": clock(note.at) if note.at is not None else "",
                    "to": note.to,
                    "x": note.x,
                    "y": note.y,
                    "element": note.element,
                    "drawing": drawing_box(note.marks),
                    "edit": edit_words(note.edit, note.at) if note.edit else "",
                    "reopens": note.reopens,
                    "text": rules.quote(note.text, 1200),
                    "still": str(still) if still else "",
                    "state": note.state,
                }
            )
    return {"itemId": item.id, "notes": rows}


def mark(svc: "DepartmentService", agent_id: str, note_id: str, dealt: bool, reply: str = "") -> Note:
    dept = svc.department_of(agent_id)
    note = svc.store.notes.get(note_id)
    item = svc.store.items.get(note.itemId) if note else None
    if dept is None or note is None or item is None or item.departmentId != dept.id:
        raise NotFound("There is no note with that id in your department.")
    note.state = "dealt" if dealt else "not_dealt"
    note.reply = reply.strip()[:600]
    svc.store.save()
    _publish(svc, "note.updated", note)
    return note


def drop_for(svc: "DepartmentService", item_ids: set[str]) -> None:
    for note_id in [n.id for n in svc.store.notes.values() if n.itemId in item_ids]:
        with contextlib.suppress(KeyError):
            del svc.store.notes[note_id]
