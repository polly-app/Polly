"""A job's inputs: files the user uploads, earlier items, and connected-app files. Uploads and
items are copied into the job's folder inside the department's folder,

    jobs/<job id>/inputs/<name>

and from there into each composition's own `inputs/` folder. A name that would leave the folder
is refused. An app file is kept as its id only: residents read it through connected apps."""

import re
import shutil
from collections.abc import AsyncIterator
from pathlib import Path
from typing import TYPE_CHECKING

from . import rules
from .errors import KitError, NotFound
from .models import Job, JobInput, now, wire
from .store import inside

if TYPE_CHECKING:
    from .service import DepartmentService

UPLOAD_LIMIT = 200 * 1024 * 1024
MAX_INPUTS = 20
_UNSAFE = re.compile(r"[^\w.\- ]+")


def job_folder(svc: "DepartmentService", job: Job) -> Path:
    dept = svc.department(job.departmentId)
    return svc.folder_of(dept) / "jobs" / job.id / "inputs"


def clean_name(name: str) -> str:
    """A plain file name from whatever a browser sent: no folders, no leading dots."""
    base = Path(name.replace("\\", "/")).name
    base = _UNSAFE.sub("-", base).strip(" .-")[:80]
    return base or "input"


def _free(folder: Path, name: str) -> str:
    stem, suffix = Path(name).stem, Path(name).suffix
    candidate, n = name, 2
    while (folder / candidate).exists():
        candidate, n = f"{stem}-{n}{suffix}", n + 1
    return candidate


def path_of(svc: "DepartmentService", job: Job, inp: JobInput) -> Path | None:
    """Where an upload or item input is on disk; None for an app file or a bad name."""
    if inp.source == "app":
        return None
    return inside(job_folder(svc, job), inp.ref if inp.source == "upload" else inp.name)


def _added(svc: "DepartmentService", job: Job, inp: JobInput) -> Job:
    job.inputs.append(inp)
    job.updatedAt = now()
    svc.store.save()
    svc.publish({"type": "job.state", "job": wire(job)})
    if job.status == "making":
        where = path_of(svc, job, inp)
        tell_lead(
            svc,
            job,
            f"Job {job.id} has a new input: {rules.quote(inp.name or inp.ref, 200)}"
            + (f" at {where}." if where else " (a connected-app file; read it through your apps)."),
        )
    return job


def _open(svc: "DepartmentService", job_id: str) -> Job:
    job = svc.job(job_id)
    if job.status in ("done", "cancelled", "failed"):
        raise KitError("This job is finished; start a new one with these inputs.")
    if len(job.inputs) >= MAX_INPUTS:
        raise KitError(f"A job takes at most {MAX_INPUTS} inputs.")
    return job


async def upload(svc: "DepartmentService", job_id: str, filename: str, chunks: AsyncIterator[bytes]) -> Job:
    job = _open(svc, job_id)
    folder = job_folder(svc, job)
    folder.mkdir(parents=True, exist_ok=True)
    name = _free(folder, clean_name(filename))
    path = inside(folder, name)
    if path is None:
        raise KitError("That file name is not allowed.")
    tmp = folder / f".{name}.part"
    size = 0
    try:
        with tmp.open("wb") as f:
            async for chunk in chunks:
                size += len(chunk)
                if size > UPLOAD_LIMIT:
                    raise KitError("Inputs can be at most 200 MB each.")
                f.write(chunk)
        if size == 0:
            raise KitError("That file is empty.")
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
    return _added(svc, job, JobInput(source="upload", ref=name, name=clean_name(filename)))


def add_item(svc: "DepartmentService", job: Job, item_id: str) -> JobInput:
    """An earlier item of the same department as an input: its file is copied in."""
    item = svc.store.items.get(item_id)
    if item is None or item.departmentId != job.departmentId:
        raise NotFound("There is no item with that id in this department.")
    source = svc.file_of(item)
    if source is None or not source.is_file():
        raise KitError("That item has no file yet.")
    folder = job_folder(svc, job)
    folder.mkdir(parents=True, exist_ok=True)
    name = _free(folder, clean_name(source.name))
    shutil.copyfile(source, folder / name)
    inp = JobInput(source="item", ref=item.id, name=name)
    job.inputs.append(inp)
    return inp


def add_app(job: Job, ref: str, name: str = "") -> JobInput:
    ref = ref.strip()
    if not ref or len(ref) > 300:
        raise KitError("Give the app file's id.")
    inp = JobInput(source="app", ref=ref, name=clean_name(name or ref))
    job.inputs.append(inp)
    return inp


def copy_into(svc: "DepartmentService", job: Job, dest: Path) -> list[str]:
    """Copies the job's files into a composition's `inputs/` folder. Returns their names."""
    names = []
    for inp in job.inputs:
        src = path_of(svc, job, inp)
        if src is None or not src.is_file():
            continue
        dest.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest / src.name)
        names.append(src.name)
    return names


def describe(svc: "DepartmentService", job: Job) -> list[str]:
    """One line per input for a resident's message, names quoted as data."""
    lines = []
    for inp in job.inputs:
        where = path_of(svc, job, inp)
        label = rules.quote(inp.name or inp.ref, 120)
        if inp.source == "app":
            lines.append(f"- a connected-app file {label} (id {rules.quote(inp.ref, 120)})")
        elif where is not None:
            lines.append(f"- {label} at {where}")
    return lines


def tell_lead(svc: "DepartmentService", job: Job, text: str) -> None:
    dept = svc.store.departments.get(job.departmentId)
    if dept is None:
        return
    kind = svc.kind_of(dept)
    lead = next((r for r, s in zip(dept.residentIds, kind.residents, strict=False) if s.takesJobs), None)
    if lead and svc.residents.available(lead):
        svc.residents.prompt(lead, text)
