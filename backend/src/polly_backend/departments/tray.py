"""The review tray: what the user does with each item on the canvas.

- Approve: the item is approved.
- Comment ("Send back"): the text and every open note of the item (`notes.py`) are kept, one new
  version is started next to it, and the resident who made it (else the department's maker)
  gets them as a message to make that version. The text may be empty when there are open
  notes. A composition's new version starts as a copy of the old one.
- Redo: the same without text.
- Retry: a failed item is made again (a composition is rendered again as it is).
An item of a kind that is no longer made (an audio piece or a game saved before) can still be
approved, but not sent back or retried.
When the resident's turn ends and a picture's new version is still not made, the kit makes it,
so a comment always gets an answer. A composition's new version needs its maker: without one it
fails with a reason and a Redo."""

import contextlib

from . import rules, studio
from .errors import KitError
from .models import Item, Note, resident_ids
from .service import DepartmentService

NO_MAKER = "Nobody in the studio was free to make this version. Press Redo to ask again."


def check_move(svc: DepartmentService, item: Item, action: str) -> str:
    dept = svc.department(item.departmentId)
    kind = svc.kind_of(dept)
    if action in ("approve", "comment", "redo") and action not in kind.trayActions:
        raise KitError(f"The {dept.name} does not offer that.")
    if action != "approve" and (why := rules.retired(item.kind)) is not None:
        raise KitError(f"This {item.kind} cannot be made again. {why}")
    newest = rules.latest(svc.store.items_of_job(item.jobId))
    if action != "retry" and item not in newest:
        raise KitError("A newer version of this is on the canvas. Review that one.")
    state = rules.move(item, action)
    if state is None:
        raise KitError("That cannot be done to this item now.")
    job = svc.job(item.jobId)
    if job.status in ("done", "cancelled"):
        raise KitError("This job is finished.")
    return state


def approve(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    item.state = check_move(svc, item, "approve")  # type: ignore[assignment]
    svc.store.save()
    svc._item_changed(item)
    svc.refresh_job(svc.job(item.jobId))
    return item


def approve_all(svc: DepartmentService, job_id: str) -> list[Item]:
    done = []
    for item in rules.latest(svc.store.items_of_job(job_id)):
        if item.state == "review":
            done.append(approve(svc, item.id))
    return done


def _maker(svc: DepartmentService, item: Item) -> str | None:
    dept = svc.department(item.departmentId)
    here = resident_ids(dept)
    job = svc.store.jobs.get(item.jobId)
    for agent_id in (item.madeBy, job.ownerId if job else ""):
        if agent_id and agent_id in here and svc.residents.available(agent_id):
            return agent_id
    ranked = svc.workers(dept)
    return ranked[0] if ranked else None


def _message(svc: DepartmentService, item: Item, version: Item, comment: str, notes: list[Note], composed: bool) -> str:
    from . import notes as notes_mod

    what = "a picture" if item.kind == "poster" and not composed else f"a {item.kind}"
    lines = [
        f"Item {item.id} (version {item.version}, {what}) on the canvas was sent back.",
        f"Its brief: {rules.quote(item.brief, 1200)}",
    ]
    if comment:
        lines.append(f"The user's comment: {rules.quote(comment, 1200)}")
    if notes:
        lines.append("The user's notes:")
        lines += [notes_mod.describe(svc, n, item) for n in notes]
    if not comment and not notes:
        lines.append("The user asked for a redo, with no comment: make a fresh take.")
    if composed:
        page = studio.folder(svc, version) / studio.ENTRY
        lines += [
            (
                f"The new version is item_id {version.id}. Its composition starts as a copy of "
                f"version {item.version}: {page}"
            ),
            (
                "Change only what the notes ask for and keep the rest. Then `check`, look at "
                f"`stills`, and `render` with item_id {version.id}."
                + (" Then mark each note with `mark_note`." if notes else "")
            ),
        ]
    else:
        lines.append(f"Make the new version with `remake_image`, item_id {version.id}.")
    return "\n".join(lines)


def send_back(svc: DepartmentService, item: Item, comment: str, notes: list[Note] | None = None) -> Item:
    """Marks the item and starts its new version, made by a resident or by the kit."""
    notes = notes or []
    pinned = item.kind == "design" and bool(svc.design_comments.open_of(item.id))
    item.state = "commented" if comment or notes or pinned else "redo"
    item.comment = comment
    svc.store.save()
    svc._item_changed(item)
    maker = _maker(svc, item)
    version = svc.new_version(item, by=maker or "")
    carried = []
    if item.kind == "design":
        from .design import kit as design_kit

        composed, carried = design_kit.copy_for_version(svc, item, version)
    else:
        composed = studio.copy_for_version(svc, item, version)
    from . import notes as notes_mod

    notes_mod.sent_with(svc, notes, version)
    change = "; ".join([comment, *(n.text for n in notes)] if comment else [n.text for n in notes])

    def message() -> str:
        if item.kind == "design":
            from .design import kit as design_kit

            return design_kit.send_back_message(svc, item, version, comment, carried)
        return _message(svc, item, version, comment, notes, composed)
    brief = item.brief if not change else f"{item.brief}\nChange: {change}"

    async def work() -> None:
        if maker:
            turn = svc.residents.prompt(maker, message())
            if turn is not None:
                with contextlib.suppress(Exception):
                    await turn
        current = svc.store.items.get(version.id)
        if current is None or current.state != "making" or current.id in svc.making:
            return
        if composed or current.kind != "poster":
            current.state, current.reason = "failed", NO_MAKER
            svc.store.save()
            svc._item_changed(current)
            svc.refresh_job(svc.job(current.jobId))
            return
        await svc.make(current, brief, by="")

    svc.spawn(item.departmentId, work())
    return version


def comment(svc: DepartmentService, item_id: str, text: str) -> Item:
    """Send back: the text and every open note of the item, in one new version."""
    from . import notes as notes_mod

    item = svc.item(item_id)
    check_move(svc, item, "comment")
    pinned = notes_mod.open_notes(svc, item)
    if item.kind == "design" and not text.strip() and not svc.design_comments.open_of(item.id):
        raise KitError("Write what to change, or pin a comment first.")
    if item.kind != "design" and not text.strip() and not pinned:
        raise KitError("Write what to change, or pin a note first.")
    return send_back(svc, item, text.strip(), notes=pinned)


def redo(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    check_move(svc, item, "redo")
    return send_back(svc, item, "")


def retry(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    check_move(svc, item, "retry")
    svc.spawn(item.departmentId, svc.make(item, item.brief))
    return item
