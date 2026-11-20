"""Notes: the user's feedback pinned to a moment, a spot and (when the render report knows it)
an element, with a still of that frame. Adding a note only saves it (state "open"), so the user
can pin several. "Send back" (`tray.comment`) sends the item back with its text and every open
note in one new version; the maker marks each note dealt with or not in that version."""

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
from .models import Item, Note, wire

if TYPE_CHECKING:
    from .service import DepartmentService

STILL_LIMIT = 6 * 1024 * 1024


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
    """A PNG or JPEG sent as a data URL (the game editor's screenshot)."""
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
            [shot] = await engine.get().stills(base, studio.ENTRY, [note.at or 0.0], base / "notes" / f".{note.id}")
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


async def add(
    svc: "DepartmentService", item_id: str, text: str, at: float | None, x: float, y: float, picture: str = ""
) -> Note:
    from . import tray

    item = svc.item(item_id)
    if item.kind == "design":
        raise KitError("Pin a comment on the design instead: open it and press C.")
    text = text.strip()
    if not text:
        raise KitError("Write what to change.")
    tray.check_move(svc, item, "comment")
    length = (item.format.seconds if item.format else None) if item.kind in ("video", "clip", "audio") else None
    if item.kind in ("video", "clip", "audio"):
        at = max(0.0, min(float(at or 0.0), float(length or at or 0.0)))
    else:
        at = None
    note = Note(itemId=item.id, at=at, x=x, y=y, text=text)
    raw = _picture(picture) if picture else None
    if picture and raw is None:
        raise KitError("The picture must be a PNG or JPEG under 6 MB.")
    note.still = await _still(svc, item, note, raw)
    note.element = report.element_at(_report(svc, item), at, x, y)
    svc.store.notes[note.id] = note
    item.notes.append(note.id)
    svc.store.save()
    _publish(svc, "note.added", note)
    svc._item_changed(item)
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


def describe(svc: "DepartmentService", note: Note, item: Item) -> str:
    """One note for a maker's message: moment, spot, element, words (as data), still."""
    parts = []
    if note.at is not None:
        parts.append(f"at {clock(note.at)} ({note.at:g} s)")
    parts.append(f"spot {round(note.x * 100)}% across, {round(note.y * 100)}% down")
    if note.element:
        parts.append(f"element #{note.element}")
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
                    "x": note.x,
                    "y": note.y,
                    "element": note.element,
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
