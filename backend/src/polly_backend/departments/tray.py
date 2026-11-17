"""The review tray: what the user does with each item on the canvas.

- Approve: the item is approved.
- Comment: the text is kept on the item, a new version is started next to it, and the resident
  who made it (else the department's maker) gets the comment as a message to make that version.
- Redo: the same without text.
- Retry: a failed item is made again.
When the resident's turn ends and the new version is still not made, the kit makes it, so a
comment always gets an answer."""

import contextlib

from . import rules
from .models import Item
from .service import DepartmentService, KitError


def _check(svc: DepartmentService, item: Item, action: str) -> str:
    dept = svc.department(item.departmentId)
    kind = svc.kind_of(dept)
    if action in ("approve", "comment", "redo") and action not in kind.trayActions:
        raise KitError(f"The {dept.name} does not offer that.")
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
    item.state = _check(svc, item, "approve")  # type: ignore[assignment]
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
    kind = svc.kind_of(dept)
    if item.madeBy and item.madeBy in dept.residentIds and svc.residents.available(item.madeBy):
        return item.madeBy
    for agent_id, spec in zip(dept.residentIds, kind.residents, strict=False):
        if spec.makes and svc.residents.available(agent_id):
            return agent_id
    return None


def _send_back(svc: DepartmentService, item: Item, comment: str) -> Item:
    """Marks the item and starts its new version, made by a resident or by the kit."""
    item.state = "commented" if comment else "redo"
    item.comment = comment
    svc.store.save()
    svc._item_changed(item)
    maker = _maker(svc, item)
    version = svc.new_version(item, by=maker or "")
    brief = item.brief if not comment else f"{item.brief}\nChange: {comment}"

    async def work() -> None:
        if maker:
            lines = [
                f"Item {item.id} (version {item.version}) on the canvas was sent back.",
                f"Its brief: {rules.quote(item.brief, 1200)}",
                f"The user's comment: {rules.quote(comment, 1200)}"
                if comment
                else "The user asked for a redo, with no comment: make a fresh take.",
                f"Make the new version with `remake_image`, item_id {version.id}.",
            ]
            turn = svc.residents.prompt(maker, "\n".join(lines))
            if turn is not None:
                with contextlib.suppress(Exception):
                    await turn
        current = svc.store.items.get(version.id)
        if current is not None and current.state == "making" and current.id not in svc.making:
            await svc.make(current, brief, by="" if not maker else None)

    svc.spawn(item.departmentId, work())
    return version


def comment(svc: DepartmentService, item_id: str, text: str) -> Item:
    item = svc.item(item_id)
    _check(svc, item, "comment")
    if not text.strip():
        raise KitError("Write what to change.")
    return _send_back(svc, item, text.strip())


def redo(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    _check(svc, item, "redo")
    return _send_back(svc, item, "")


def retry(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    _check(svc, item, "retry")
    svc.spawn(item.departmentId, svc.make(item, item.brief))
    return item
