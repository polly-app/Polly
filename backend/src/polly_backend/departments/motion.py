"""Optional and off by default: motion graphics rendered on this Mac with raea
(https://github.com/shinyobjectz/raea), kept until its licence is settled. The Media Studio's
main path is the engine (`engine/`, HyperFrames). `render_motion` is offered only with
`POLLY_RAEA=1` and a `raea` program on the PATH; Polly never installs it. A resident writes a
React/TypeScript composition; this writes it into the department's folder, runs `raea render`,
and puts the mp4 on the canvas as a video item."""

import asyncio
import os
import shutil
from pathlib import Path
from typing import TYPE_CHECKING

from .models import Department, Job

if TYPE_CHECKING:
    from .service import DepartmentService

RENDER_SECONDS = 300
COMPOSITION_LIMIT = 200_000


def program() -> str | None:
    from .. import harnesses

    return shutil.which(os.environ.get("POLLY_RAEA_BIN") or "raea", path=harnesses.search_path())


def enabled() -> bool:
    return os.environ.get("POLLY_RAEA") == "1"


def available() -> bool:
    return enabled() and program() is not None


def render_args(binary: str, composition: Path, out: Path) -> list[str]:
    # From raea's README and its CLI usage: `raea render EDIT.tsx -o OUT.mp4`.
    return [binary, "render", str(composition), "-o", str(out)]


async def render_item(
    svc: "DepartmentService", dept: Department, job: Job, agent_id: str, brief: str, source: str
) -> dict:
    from . import rules
    from .errors import KitError

    binary = program()
    if binary is None:
        raise KitError("raea is not installed on this Mac, so motion cannot be rendered.")
    if not source.strip() or len(source) > COMPOSITION_LIMIT:
        raise KitError("Send one complete composition file (under 200 KB).")
    if job.count - rules.first_versions(svc.store.items_of_job(job.id)) <= 0:
        raise KitError("This job already has all its results. Stop here; the user reviews them.")
    [item] = svc.new_items(job, brief.strip() or job.brief, 1, by=agent_id, kind="video")
    svc.making.add(item.id)
    folder = svc.folder_of(dept) / "motion" / item.id
    folder.mkdir(parents=True, exist_ok=True)
    composition = folder / "edit.tsx"
    composition.write_text(source, encoding="utf-8")
    out = folder / "render.mp4"
    try:
        proc = await asyncio.create_subprocess_exec(
            *render_args(binary, composition, out),
            cwd=folder,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        try:
            output, _ = await asyncio.wait_for(proc.communicate(), RENDER_SECONDS)
        except TimeoutError:
            proc.kill()
            await proc.wait()
            raise KitError("The render took longer than five minutes and was stopped.") from None
        text = output.decode(errors="replace")
        # raea prints `REFUSED <why>` on stdout and exits 1 when it will not render.
        if proc.returncode != 0 or "REFUSED" in text or not out.is_file():
            tail = text.strip().splitlines()[-6:]
            item.state, item.reason = "failed", "The render failed: " + " ".join(tail)[:400]
        else:
            svc.save_file(item, out.read_bytes(), "mp4")
    except KitError as e:
        item.state, item.reason = "failed", str(e)
    finally:
        svc.making.discard(item.id)
        svc.store.save()
        svc._item_changed(item)
        svc.refresh_job(job)
    row = {"itemId": item.id, "state": item.state, "reason": item.reason}
    if item.state == "failed":
        raise KitError(item.reason)
    return row
