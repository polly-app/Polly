"""The departments, their jobs and their items on disk, in Polly's data folder.

    departments/departments.json   {"version": 1, "schema": 2, "departments": [...], "jobs": [...],
                                    "items": [...], "notes": [...], "rendering": [...]}
    departments/<workspace>/       each department's files (they stay when it is removed)
        items/<item id>/           a result's composition, stills, render, cover and report
        jobs/<job id>/inputs/      a job's inputs

Written through a temp file and a rename, like the staff. Reading it back never restarts work:
anything that was being made is marked failed, with a Retry; a render that was running says it
was stopped by a restart.

Schema 2 (the Media Studio): the `design-studio` kind is `media-studio`, and `image` items are
posters. `migrate()` moves an older file once and is safe to run again."""

import json
import logging
import os
import tempfile
from pathlib import Path

from pydantic import ValidationError

from .models import Department, Item, Job, Note, now

log = logging.getLogger("polly.departments")

INTERRUPTED = "Polly was closed while this was being made. Try again."
STOPPED = "Stopped by a restart. Press Retry to render it again."
SCHEMA = 2
_KIND_IDS = {"design-studio": "media-studio"}
_ITEM_KINDS = {"image": "poster"}


def migrate(raw: dict) -> bool:
    """Moves saved data to the current schema in place. True when anything changed. Running it
    on current data changes nothing."""
    if raw.get("schema", 1) >= SCHEMA:
        return False
    for dept in raw.get("departments", []):
        if isinstance(dept, dict) and dept.get("kindId") in _KIND_IDS:
            dept["kindId"] = _KIND_IDS[dept["kindId"]]
            if dept.get("name") == "Design Studio":
                dept["name"] = "Media Studio"
    for key in ("jobs", "items"):
        for row in raw.get(key, []):
            if not isinstance(row, dict):
                continue
            for field in ("kind", "workKind"):
                if row.get(field) in _ITEM_KINDS:
                    row[field] = _ITEM_KINDS[row[field]]
    raw["schema"] = SCHEMA
    return True


class DepartmentStore:
    def __init__(self, data_root: Path) -> None:
        self.root = data_root / "departments"
        self.path = self.root / "departments.json"
        self.departments: dict[str, Department] = {}
        self.jobs: dict[str, Job] = {}
        self.items: dict[str, Item] = {}
        self.notes: dict[str, Note] = {}
        # Items whose render is running now. Saved, so a restart can say it stopped them.
        self.rendering: set[str] = set()
        self._load()

    # --- Files ---------------------------------------------------------------------------------

    def folder(self, workspace: str) -> Path:
        """A department's own folder (made on first use). The name comes from config only."""
        path = self.root / workspace
        path.mkdir(parents=True, exist_ok=True)
        return path

    def file_path(self, workspace: str, name: str) -> Path | None:
        """The file `name` (a plain name, or a path like `items/<id>/cover.png`) inside the
        folder, or None when it would leave it."""
        folder = (self.root / workspace).resolve()
        return inside(folder, name)

    # --- Load and save -------------------------------------------------------------------------

    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        moved = migrate(raw)
        for key, model, into in (
            ("departments", Department, self.departments),
            ("jobs", Job, self.jobs),
            ("items", Item, self.items),
            ("notes", Note, self.notes),
        ):
            for row in raw.get(key, []):
                try:
                    record = model.model_validate(row)
                except ValidationError:
                    continue  # One bad entry does not lose the rest.
                into[record.id] = record
        for dept in self.departments.values():
            # A department mid-way through placing or removing finishes as placed.
            dept.status = "ready"
        stopped = {str(i) for i in raw.get("rendering", []) if isinstance(i, str)}
        for item in self.items.values():
            if item.state == "making":
                why = STOPPED if item.id in stopped else INTERRUPTED
                item.state, item.reason, item.updatedAt = "failed", why, now()
        if moved:
            # Saved once, so the move is not repeated.
            self.save()

    def save(self) -> None:
        data = {
            "version": 1,
            "schema": SCHEMA,
            "departments": [d.model_dump(by_alias=True) for d in self.departments.values()],
            "jobs": [j.model_dump(by_alias=True) for j in self.jobs.values()],
            "items": [i.model_dump(by_alias=True) for i in self.items.values()],
            "notes": [n.model_dump(by_alias=True) for n in self.notes.values()],
            "rendering": sorted(self.rendering),
        }
        try:
            self.root.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=self.root, prefix="departments.json", suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=1)
                os.replace(tmp, self.path)
            except BaseException:
                Path(tmp).unlink(missing_ok=True)
                raise
        except OSError:
            log.exception("could not save the departments")

    # --- Reading -------------------------------------------------------------------------------

    def items_of_job(self, job_id: str) -> list[Item]:
        return sorted(
            (i for i in self.items.values() if i.jobId == job_id), key=lambda i: i.createdAt
        )

    def items_of(self, department_id: str) -> list[Item]:
        return sorted(
            (i for i in self.items.values() if i.departmentId == department_id),
            key=lambda i: i.createdAt,
        )

    def notes_of(self, item_id: str) -> list[Note]:
        return sorted(
            (n for n in self.notes.values() if n.itemId == item_id), key=lambda n: n.createdAt
        )

    def jobs_of(self, department_id: str) -> list[Job]:
        return sorted(
            (j for j in self.jobs.values() if j.departmentId == department_id),
            key=lambda j: j.createdAt,
        )


def inside(folder: Path, name: str) -> Path | None:
    """`folder / name` when `name` is a relative path whose parts are plain names (no "..", no
    hidden parts) and it resolves inside `folder`; else None."""
    if not name or "\\" in name or "\0" in name:
        return None
    parts = Path(name).parts
    if not parts or Path(name).is_absolute():
        return None
    if any(p in ("", ".", "..") or p.startswith(".") for p in parts):
        return None
    folder = folder.resolve()
    path = (folder / name).resolve()
    if folder not in path.parents:
        return None
    return path
