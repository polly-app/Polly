"""The departments, their jobs and their items on disk, in Polly's data folder.

    departments/departments.json   {"version": 1, "departments": [...], "jobs": [...], "items": [...]}
    departments/<workspace>/       each department's files (they stay when it is removed)

Written through a temp file and a rename, like the staff. Reading it back never restarts work:
anything that was being made is marked failed, with a Retry."""

import json
import logging
import os
import tempfile
from pathlib import Path

from pydantic import ValidationError

from .models import Department, Item, Job, now

log = logging.getLogger("polly.departments")

INTERRUPTED = "Polly was closed while this was being made. Try again."


class DepartmentStore:
    def __init__(self, data_root: Path) -> None:
        self.root = data_root / "departments"
        self.path = self.root / "departments.json"
        self.departments: dict[str, Department] = {}
        self.jobs: dict[str, Job] = {}
        self.items: dict[str, Item] = {}
        self._load()

    # --- Files ---------------------------------------------------------------------------------

    def folder(self, workspace: str) -> Path:
        """A department's own folder (made on first use). The name comes from config only."""
        path = self.root / workspace
        path.mkdir(parents=True, exist_ok=True)
        return path

    def file_path(self, workspace: str, name: str) -> Path | None:
        """The file `name` inside the folder, or None when the name would leave it."""
        if not name or name != Path(name).name or name.startswith("."):
            return None
        folder = (self.root / workspace).resolve()
        path = (folder / name).resolve()
        if path.parent != folder:
            return None
        return path

    # --- Load and save -------------------------------------------------------------------------

    def _load(self) -> None:
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return
        if not isinstance(raw, dict):
            return
        for key, model, into in (
            ("departments", Department, self.departments),
            ("jobs", Job, self.jobs),
            ("items", Item, self.items),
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
        for item in self.items.values():
            if item.state == "making":
                item.state, item.reason, item.updatedAt = "failed", INTERRUPTED, now()

    def save(self) -> None:
        data = {
            "version": 1,
            "departments": [d.model_dump(by_alias=True) for d in self.departments.values()],
            "jobs": [j.model_dump(by_alias=True) for j in self.jobs.values()],
            "items": [i.model_dump(by_alias=True) for i in self.items.values()],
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

    def jobs_of(self, department_id: str) -> list[Job]:
        return sorted(
            (j for j in self.jobs.values() if j.departmentId == department_id),
            key=lambda j: j.createdAt,
        )
