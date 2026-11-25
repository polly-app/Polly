"""Archiving a studio's results, putting them back, and deleting them for good.

Each acts on one result: every version of the item's group.

- Archive: hides the result from the studio's lists and wall screens (the web leaves out items
  with `archivedAt`) and from Needs you. A result still being made is refused: its maker is
  working on it, so it is archived once it is ready (or after it was stopped and failed).
- Restore: puts an archived result back where it was.
- Delete: only an archived result. Removes every version, its notes and design comments, and its
  files in the department's folder (the item folder, the main file, cover, report and note
  stills). Its job loses the result: a job left with nothing is cancelled."""

import contextlib
import shutil

from . import notes
from .errors import KitError
from .models import Item, now
from .service import DepartmentService
from .store import inside

ITEMS = "items"
MAKING = "This is still being made. Archive it once it is ready, or stop it first."


def versions(svc: DepartmentService, item: Item) -> list[Item]:
    """Every version of the result `item` belongs to, oldest first."""
    group = item.group or item.id
    return sorted(
        (i for i in svc.store.items_of_job(item.jobId) if (i.group or i.id) == group),
        key=lambda i: i.version,
    )


def _publish(svc: DepartmentService, items: list[Item]) -> None:
    svc.store.save()
    for item in items:
        svc._item_changed(item)
    svc.sync_asks()


def archive(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    group = versions(svc, item)
    if any(i.state == "making" or i.id in svc.making for i in group):
        raise KitError(MAKING)
    if item.archivedAt is not None:
        return item
    at = now()
    for i in group:
        i.archivedAt = at
    _publish(svc, group)
    return item


def restore(svc: DepartmentService, item_id: str) -> Item:
    item = svc.item(item_id)
    group = versions(svc, item)
    if all(i.archivedAt is None for i in group):
        return item
    for i in group:
        i.archivedAt = None
    _publish(svc, group)
    return item


def _remove_files(svc: DepartmentService, item: Item) -> None:
    dept = svc.store.departments.get(item.departmentId)
    if dept is None:
        return
    folder = svc.folder_of(dept)
    names = [item.file, item.cover, item.report]
    names += [n.still for n in svc.store.notes_of(item.id) if n.still]
    for name in names:
        path = inside(folder, name) if name else None
        if path is not None and path.is_file():
            with contextlib.suppress(OSError):
                path.unlink()
    own = inside(folder, f"{ITEMS}/{item.id}")
    if own is not None and own.is_dir() and own != folder:
        shutil.rmtree(own, ignore_errors=True)


def delete(svc: DepartmentService, item_id: str) -> list[str]:
    """Deletes an archived result for good. Answers the ids of the versions removed."""
    item = svc.item(item_id)
    group = versions(svc, item)
    if any(i.archivedAt is None for i in group):
        raise KitError("Archive this first. Only archived work can be deleted.")
    if any(i.state == "making" or i.id in svc.making for i in group):
        raise KitError(MAKING)
    ids = {i.id for i in group}
    from .design import kit as design_kit

    for i in group:
        _remove_files(svc, i)
    notes.drop_for(svc, ids)
    design_kit.drop_for(svc, ids)
    for i in group:
        svc.store.items.pop(i.id, None)
        svc.store.rendering.discard(i.id)
        svc.progress.pop(i.id, None)
    job = svc.store.jobs.get(item.jobId)
    if job is not None and job.status not in ("done", "cancelled"):
        left = svc.store.items_of_job(job.id)
        if not left:
            svc._set_job(job, "cancelled", "Its work was deleted.")
        else:
            # The job no longer waits for the deleted result.
            job.count = max(1, job.count - 1)
            svc.store.save()
            svc.refresh_job(job)
    svc.store.save()
    for i in group:
        svc.publish({"type": "item.removed", "itemId": i.id, "departmentId": i.departmentId})
    svc.sync_asks()
    return [i.id for i in group]
