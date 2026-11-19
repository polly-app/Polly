"""The Media Studio's work on top of the kit: compositions, quick checks, stills, renders (one at
a time per department, with progress and cancel), voice-over, captions, loudness and game
play-tests. The engine does the running (`engine/`); this decides which item, which folder and
what lands on the canvas.

Each result has its own folder inside the department's folder:

    items/<item id>/index.html      the composition the agent writes (video, clip, poster, game)
    items/<item id>/assets/         pictures, voice-over and other files it uses
    items/<item id>/inputs/         copies of the job's inputs
    items/<item id>/stills/         stills the agent asked for
    items/<item id>/<name>-v1.mp4   the render (and .webm, .png, .pdf, .wav)
    items/<item id>/cover.png       the still for lists and screens
    items/<item id>/report.json     the render report
"""

import asyncio
import contextlib
import json
import shutil
import time
from pathlib import Path
from typing import TYPE_CHECKING

from . import engine, inputs, rules
from .engine import checks, play, report, templates
from .engine.port import Cancelled, Finding
from .engine.refusal import Refusal, drift, first, from_finding, remember_good
from .errors import KitError, NotFound
from .models import Department, Format, Item, Job, RenderProgress, now, wire
from .store import inside

if TYPE_CHECKING:
    from .service import DepartmentService

ITEMS = "items"
ENTRY = templates.ENTRY
PAGE_LIMIT = 2_000_000
EDITABLE = {".html", ".js", ".mjs", ".css", ".json", ".svg", ".txt", ".glsl"}
COMPOSED = ("video", "clip", "poster", "game")
# Default lengths when the job says none.
SECONDS = {"video": 15.0, "clip": 6.0}
# Default format names per kind.
FORMAT_FOR = {"video": "Landscape", "clip": "Story", "poster": "Square", "game": "Landscape", "audio": ""}
# At most this many progress events a second per item.
PROGRESS_PER_SECOND = 4
MAX_STILLS = 8
TEXT_LIMIT = 5000
VOICES = "af_heart"


def slug(text: str) -> str:
    from .service import _slug

    return _slug(text)


# --- Places --------------------------------------------------------------------------------------


def folder(svc: "DepartmentService", item: Item) -> Path:
    dept = svc.department(item.departmentId)
    path = svc.folder_of(dept) / ITEMS / item.id
    path.mkdir(parents=True, exist_ok=True)
    return path


def relative(svc: "DepartmentService", item: Item, path: Path) -> str:
    """`path` as a name inside the department's folder (what items store)."""
    base = svc.folder_of(svc.department(item.departmentId)).resolve()
    return path.resolve().relative_to(base).as_posix()


def has_page(svc: "DepartmentService", item: Item) -> bool:
    dept = svc.store.departments.get(item.departmentId)
    if dept is None:
        return False
    return (svc.folder_of(dept) / ITEMS / item.id / ENTRY).is_file()


def need_engine() -> None:
    now_status = engine.status()
    if not now_status["ready"]:
        raise KitError(now_status["message"])


def own_item(svc: "DepartmentService", agent_id: str, item_id: str) -> tuple[Department, Item]:
    dept = svc.department_of(agent_id)
    item = svc.store.items.get(item_id)
    if dept is None or item is None or item.departmentId != dept.id:
        raise NotFound("There is no item with that id in your department.")
    return dept, item


def being_made(svc: "DepartmentService", item: Item) -> None:
    if item.state != "making":
        raise KitError(
            "That result is not being made now (it is "
            f"{item.state}). A new version is started when the user sends notes or a redo."
        )
    job = svc.store.jobs.get(item.jobId)
    if job is None or job.status in ("done", "cancelled"):
        raise KitError("That result's job is finished.")


def pick_format(
    dept: Department, job: Job, kind: str, name: str = "", seconds: float | None = None
) -> Format:
    """The format for a new result: a name from the department's formats ("Square") or
    "WIDTHxHEIGHT", else the job's, else the default for the kind."""
    settings = dept.settings
    base: Format | None = None
    name = name.strip()
    if name:
        base = next((f for f in settings.formats if f.name.lower() == name.lower()), None)
        if base is None and "x" in name.lower():
            try:
                w, h = (int(v) for v in name.lower().split("x", 1))
                base = Format(width=w, height=h)
            except ValueError:
                base = None
        if base is None:
            known = ", ".join(f.name for f in settings.formats)
            raise KitError(f"There is no format called {name!r}. Use one of {known}, or WIDTHxHEIGHT.")
    elif job.format is not None:
        base = job.format
    else:
        want = FORMAT_FOR.get(kind, "")
        base = next((f for f in settings.formats if f.name == want), None) or Format(width=1920, height=1080)
    length: float | None = None
    if kind in ("video", "clip"):
        length = seconds or base.seconds or (job.format.seconds if job.format else None) or SECONDS[kind]
        length = min(float(length), settings.maxSeconds)
    return Format(width=base.width, height=base.height, seconds=length, name=base.name)


# --- Progress ------------------------------------------------------------------------------------


def set_progress(svc: "DepartmentService", item: Item, done: float, stage: str, force: bool = False) -> None:
    """Records how far a render is and publishes it, at most `PROGRESS_PER_SECOND` a second
    (a new stage always goes out)."""
    old = svc.progress.get(item.id)
    progress = RenderProgress(itemId=item.id, done=max(0.0, min(1.0, done)), stage=stage)  # type: ignore[arg-type]
    svc.progress[item.id] = progress
    clock = time.monotonic()
    last = svc.progress_sent.get(item.id, 0.0)
    if not force and old is not None and old.stage == stage and clock - last < 1 / PROGRESS_PER_SECOND:
        return
    svc.progress_sent[item.id] = clock
    svc.publish({"type": "render.progress", "progress": wire(progress)})


def clear_progress(svc: "DepartmentService", item: Item) -> None:
    sent = svc.progress.pop(item.id, None)
    svc.progress_sent.pop(item.id, None)
    if sent is not None:
        svc.publish({"type": "render.done", "itemId": item.id})


# --- Compositions -------------------------------------------------------------------------------


def new_composition(
    svc: "DepartmentService",
    agent_id: str,
    job: Job,
    kind: str,
    title: str,
    format_name: str = "",
    seconds: float | None = None,
) -> dict:
    need_engine()
    kind = kind or job.workKind or "video"
    if kind == "image":
        kind = "poster"
    if kind not in COMPOSED:
        raise KitError("A composition is a video, clip, poster or game. Audio is made with voice_over.")
    left = job.count - rules.first_versions(svc.store.items_of_job(job.id))
    if left <= 0:
        raise KitError("This job already has all its results. Stop here; the user reviews them.")
    dept = svc.department(job.departmentId)
    fmt = pick_format(dept, job, kind, format_name, seconds)
    title = title.strip()[:200] or job.brief[:200]
    [item] = svc.new_items(job, title, 1, by=agent_id, kind=kind, fmt=fmt)
    path = folder(svc, item)
    page = templates.write(kind, path, fmt.width, fmt.height, fmt.seconds, title, engine.gsap())
    copied = inputs.copy_into(svc, job, path / "inputs")
    return {
        "itemId": item.id,
        "kind": kind,
        "format": {"width": fmt.width, "height": fmt.height, "seconds": fmt.seconds},
        "folder": str(path),
        "page": str(page),
        "inputs": [f"inputs/{name}" for name in copied],
        "next": (
            "Write the page (keep its root element and data-* attributes), then save it with "
            f"`check` and item_id {item.id}. Put every file it uses in this folder."
        ),
    }


def save(svc: "DepartmentService", item: Item, text: str, name: str = ENTRY) -> Path:
    """Writes one file of the composition. Only text files, only inside its folder."""
    if len(text.encode()) > PAGE_LIMIT:
        raise KitError("Keep each file under 2 MB; put pictures and sound in separate files.")
    base = folder(svc, item)
    path = inside(base, name or ENTRY)
    if path is None or path.suffix.lower() not in EDITABLE:
        raise KitError("Save text files (html, js, css, json, svg) inside the composition's folder, by a plain name.")
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name("." + path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)
    return path


def _page_findings(svc: "DepartmentService", item: Item, html: str) -> list[Finding]:
    dept = svc.department(item.departmentId)
    fmt = item.format or Format(width=1920, height=1080)
    return checks.page(html, item.kind, fmt.width, fmt.height, fmt.seconds, dept.settings.maxSeconds)


def _line(f: Finding) -> str:
    return from_finding(f).line.removeprefix("REFUSED ")


async def check(svc: "DepartmentService", item: Item, text: str | None = None, name: str = "") -> dict:
    """Saves (when given text) and runs the quick checks. Raises `Refusal` on the first
    blocking finding, pointing to the change since the last good save."""
    need_engine()
    being_made(svc, item)
    base = folder(svc, item)
    if text is not None:
        save(svc, item, text, name or ENTRY)
    page = base / ENTRY
    if not page.is_file():
        raise KitError("This result has no composition. Start one with new_composition.")
    html = page.read_text(encoding="utf-8", errors="replace")
    started = time.monotonic()
    found = _page_findings(svc, item, html)
    if not any(f.severity == "error" for f in found):
        found += await engine.get().check(base, ENTRY)
    refusal = first(found)
    if refusal is not None:
        raise refusal.with_drift(drift(base, ENTRY))
    remember_good(base, ENTRY)
    return {
        "ok": True,
        "page": str(page),
        "seconds": round(time.monotonic() - started, 2),
        "warnings": [_line(f) for f in found if f.severity == "warning"][:8],
        "next": "Look at stills at the moments that matter, then render.",
    }


async def stills(svc: "DepartmentService", item: Item, times: list) -> dict:
    need_engine()
    base = folder(svc, item)
    if not (base / ENTRY).is_file():
        raise KitError("This result has no composition to look at.")
    if not isinstance(times, list) or not times or not all(isinstance(t, int | float) for t in times):
        raise KitError("Send at: a list of moments in seconds, like [0.5, 4, 9].")
    length = (item.format.seconds if item.format else None) or 0
    if item.kind == "poster":
        times = [0]
    moments = sorted({round(max(0.0, min(float(t), length or float(t))), 3) for t in times})[:MAX_STILLS]
    out = base / "stills"
    paths = await engine.get().stills(base, ENTRY, moments, out)
    return {"stills": [{"at": t, "file": str(p)} for t, p in zip(moments, paths, strict=False)], "next": "Open the pictures and look at them before you render."}


# --- Rendering -------------------------------------------------------------------------------


def _lock(svc: "DepartmentService", dept_id: str) -> asyncio.Lock:
    return svc.render_locks.setdefault(dept_id, asyncio.Lock())


async def _acquire(svc: "DepartmentService", item: Item, lock: asyncio.Lock) -> None:
    """Waits for the department's render slot, giving up when the render is cancelled."""
    while True:
        if item.id in svc.cancelled:
            raise Cancelled()
        try:
            await asyncio.wait_for(lock.acquire(), 0.2)
            return
        except TimeoutError:
            continue


def _ignore_outputs(item: Item):
    names = {Path(item.file).name, Path(item.cover).name, Path(item.report).name}
    stem = Path(item.file).stem if item.file else ""

    def ignore(dirname: str, entries: list[str]) -> set[str]:
        top = Path(dirname).name == item.id
        if not top:
            return set()
        drop = {"stills", "play", "notes", "cover.png", "report.json", "captions.srt", "captions.vtt"}
        drop |= {e for e in entries if e in names or (stem and Path(e).stem == stem)}
        return drop

    return ignore


def copy_for_version(svc: "DepartmentService", old: Item, new: Item) -> bool:
    """Starts a new version's folder as a copy of the old one's composition (its renders left
    out). True when there was one to copy."""
    if not has_page(svc, old):
        return False
    src = folder(svc, old)
    dst = folder(svc, new)
    shutil.copytree(src, dst, ignore=_ignore_outputs(old), dirs_exist_ok=True)
    return True


async def render(
    svc: "DepartmentService", item: Item, *, pdf: bool = False, help_text: str = "", by: str | None = None
) -> Item:
    """Checks, renders, checks the file, writes the report and the cover, and puts the item up
    for review. One render at a time per department; others wait their turn.

    Raises `Refusal` when a check or the render refuses (the item stays `making`, for the maker
    to fix), and `KitError` when cancelled (the item is failed, with a Retry)."""
    need_engine()
    dept = svc.department(item.departmentId)
    base = folder(svc, item)
    if not (base / ENTRY).is_file():
        raise KitError("This result has no composition. Start one with new_composition.")
    help_text = help_text.strip()[:600]
    if item.kind == "game" and not (help_text or item.help):
        raise Refusal("game", "it has no controls help", "send help: one or two short lines on the keys and the goal")
    if item.id in svc.making:
        raise KitError("This result is being rendered already.")
    eng = engine.get()
    svc.making.add(item.id)
    svc.cancelled.discard(item.id)
    if by is not None:
        item.madeBy = by
    item.state, item.reason, item.updatedAt = "making", "", now()
    svc._item_changed(item)
    set_progress(svc, item, 0.0, "check", force=True)
    lock = _lock(svc, dept.id)
    made: list[Path] = []
    try:
        await _acquire(svc, item, lock)
        try:
            svc.store.rendering.add(item.id)
            svc.store.save()
            set_progress(svc, item, 0.02, "check", force=True)
            html = (base / ENTRY).read_text(encoding="utf-8", errors="replace")
            found = _page_findings(svc, item, html)
            if not any(f.severity == "error" for f in found):
                found += await eng.check(base, ENTRY)
            if item.kind != "game" and not any(f.severity == "error" for f in found):
                found += await eng.full_check(base)
            refusal = first(found)
            if refusal is not None:
                raise refusal.with_drift(drift(base, ENTRY))
            remember_good(base, ENTRY)
            await _outputs(svc, eng, item, base, pdf, help_text, made)
        finally:
            lock.release()
    except Refusal:
        for path in made:
            path.unlink(missing_ok=True)
        item.updatedAt = now()
        raise
    except Cancelled:
        for path in made:
            path.unlink(missing_ok=True)
        item.state, item.reason = "failed", "The render was cancelled. Press Retry to render it again."
        raise KitError("The user cancelled this render. Stop here.") from None
    finally:
        svc.making.discard(item.id)
        svc.cancelled.discard(item.id)
        svc.store.rendering.discard(item.id)
        clear_progress(svc, item)
        item.updatedAt = now()
        if item.id in svc.store.items:
            svc.store.save()
            svc._item_changed(item)
            job = svc.store.jobs.get(item.jobId)
            if job is not None:
                svc.refresh_job(job)
    return item


async def _outputs(
    svc: "DepartmentService", eng, item: Item, base: Path, pdf: bool, help_text: str, made: list[Path]
) -> None:
    """Renders what the kind needs and fills in the item. Adds each file it makes to `made`, so
    they are removed again if a later step refuses."""
    name = f"{slug(item.brief)}-v{item.version}"

    def span(lo: float, hi: float):
        return lambda done, stage: set_progress(svc, item, lo + done * (hi - lo), stage)

    sound = None
    found: list[Finding] = []
    if item.kind in ("video", "clip"):
        mp4, webm = base / f"{name}.mp4", base / f"{name}.webm"
        made.append(mp4)
        await eng.render(item.id, base, ENTRY, mp4, span(0.05, 0.6))
        made.append(webm)
        await eng.render(item.id, base, ENTRY, webm, span(0.6, 0.85))
        set_progress(svc, item, 0.88, "file_checks", force=True)
        found = await eng.file_checks(mp4)
        refusal = first(found)
        if refusal is not None:
            raise refusal
        with contextlib.suppress(Refusal):
            sound = await eng.analyse_audio(mp4)
        length = (item.format.seconds if item.format else None) or 3
        set_progress(svc, item, 0.92, "stills", force=True)
        cover = await _cover(eng, base, [round(min(1.0, length / 3), 2)])
        file = mp4
    elif item.kind == "poster":
        png = base / f"{name}.png"
        made.append(png)
        await eng.render(item.id, base, ENTRY, png, span(0.05, 0.8))
        if pdf:
            await eng.pdf(base, ENTRY, base / f"{name}.pdf")
            made.append(base / f"{name}.pdf")
        cover = base / "cover.png"
        shutil.copyfile(png, cover)
        file = png
    elif item.kind == "game":
        set_progress(svc, item, 0.1, "render", force=True)
        result = await eng.play_test(item.id, base, ENTRY, [{"wait": 600}, {"snap": "cover"}], base / "play")
        if result.errors:
            raise Refusal("game", f"the page fails: {result.errors[0]}", "fix the script error, check again, then render")
        shot = result.snapshots.get("cover")
        if shot is None or not shot.is_file():
            raise Refusal("game", "no cover picture could be taken", "make sure the game draws on load")
        cover = base / "cover.png"
        shutil.copyfile(shot, cover)
        file = base / ENTRY
        item.help = help_text or item.help
    else:
        raise Refusal(item.kind, "it is not rendered from a composition", "make audio with voice_over")
    made.append(cover)
    set_progress(svc, item, 0.96, "file_checks", force=True)
    layout = None
    html = (base / ENTRY).read_text(encoding="utf-8", errors="replace")
    fmt = item.format or Format(width=1920, height=1080)
    with contextlib.suppress(Refusal, OSError, ValueError, KeyError):
        layout = await eng.layout(base, ENTRY, report.sample_times(html, fmt.seconds))
    data = report.build(html, item.kind, fmt.width, fmt.height, fmt.seconds, layout, found, sound)
    (base / "report.json").write_text(json.dumps(data, indent=1), encoding="utf-8")
    item.file = relative(svc, item, file)
    item.cover = relative(svc, item, cover)
    item.report = relative(svc, item, base / "report.json")
    item.state, item.reason = "review", ""


async def _cover(eng, base: Path, times: list[float]) -> Path:
    cover = base / "cover.png"
    paths = await eng.stills(base, ENTRY, times, base / "stills")
    if not paths:
        raise Refusal("cover", "no still could be taken for the cover", "check the composition shows something early on")
    shutil.copyfile(paths[0], cover)
    return cover


def cancel(svc: "DepartmentService", item_id: str) -> Item:
    """Stops a render that is waiting or running. The item is failed with a Retry."""
    item = svc.item(item_id)
    if item.id not in svc.making:
        raise KitError("Nothing is being rendered for this.")
    svc.cancelled.add(item.id)
    engine.get().cancel(item.id)
    return item


def stop_all(svc: "DepartmentService", dept_id: str) -> None:
    """Stops every run for a department's items (it is being removed)."""
    for item in svc.store.items_of(dept_id):
        if item.id in svc.making:
            svc.cancelled.add(item.id)
            engine.get().cancel(item.id)


# --- Sound --------------------------------------------------------------------------------------


def _sound_of(svc: "DepartmentService", item: Item) -> Path:
    """The sound to listen to: the item's file, else the newest voice-over in its folder."""
    path = svc.file_of(item)
    if path is not None and path.is_file() and path.suffix.lower() in (".mp4", ".webm", ".wav", ".mp3", ".m4a"):
        return path
    voices = sorted((folder(svc, item) / "assets").glob("voice-*.wav"), key=lambda p: p.stat().st_mtime)
    if voices:
        return voices[-1]
    raise KitError("This result has no sound yet: render it or make its voice-over first.")


async def voice_over(
    svc: "DepartmentService", agent_id: str, text: str, item_id: str = "", job_id: str = "", voice: str = ""
) -> dict:
    """Speech from text. With `item_id` of a video or clip being made: a voice file in its
    folder for the composition to use. With `item_id` of an audio result being made, or with
    `job_id`: the result itself, up for review."""
    need_engine()
    text = text.strip()
    if not text or len(text) > TEXT_LIMIT:
        raise KitError(f"Send the words to speak (at most {TEXT_LIMIT} characters).")
    eng = engine.get()
    voice = voice.strip() or VOICES
    if item_id:
        _, item = own_item(svc, agent_id, item_id)
        being_made(svc, item)
        base = folder(svc, item)
        if item.kind != "audio":
            n = len(list((base / "assets").glob("voice-*.wav"))) + 1
            out = base / "assets" / f"voice-{n}.wav"
            await eng.tts(text, voice, out)
            facts = await eng.analyse_audio(out)
            return {
                "file": f"assets/{out.name}",
                "path": str(out),
                "seconds": facts.seconds,
                "loudness": checks.loudness_words(facts.lufs),
                "next": f'Use it in the composition: <audio id="voice" src="assets/{out.name}" data-start="0" data-track-index="9"></audio>.',
            }
    elif job_id:
        dept = svc.department_of(agent_id)
        job = svc.store.jobs.get(job_id)
        if dept is None or job is None or job.departmentId != dept.id:
            raise NotFound("There is no job with that id in your department.")
        if job.status != "making":
            raise KitError("This job is not being made now.")
        if job.count - rules.first_versions(svc.store.items_of_job(job.id)) <= 0:
            raise KitError("This job already has all its results. Stop here; the user reviews them.")
        [item] = svc.new_items(job, text[:200], 1, by=agent_id, kind="audio")
    else:
        raise KitError("Give item_id (a result being made) or job_id (a new audio result).")
    return await _audio_result(svc, eng, item, text, voice)


async def _audio_result(svc: "DepartmentService", eng, item: Item, text: str, voice: str) -> dict:
    if item.id in svc.making:
        raise KitError("This result is being made already.")
    svc.making.add(item.id)
    base = folder(svc, item)
    out = base / f"{slug(item.brief)}-v{item.version}.wav"
    try:
        set_progress(svc, item, 0.1, "render", force=True)
        await eng.tts(text, voice, out)
        facts = await eng.analyse_audio(out)
        found = [f for f in checks.file_findings([], [], facts.lufs, expects_sound=True)]
        data = report.build("", "audio", 0, 0, facts.seconds, None, found, facts)
        (base / "report.json").write_text(json.dumps(data, indent=1), encoding="utf-8")
        (base / "words.txt").write_text(text, encoding="utf-8")
        item.file = relative(svc, item, out)
        item.report = relative(svc, item, base / "report.json")
        item.state, item.reason = "review", ""
    except Refusal as r:
        item.state, item.reason = "failed", r.line
        raise
    finally:
        svc.making.discard(item.id)
        clear_progress(svc, item)
        item.updatedAt = now()
        svc.store.save()
        svc._item_changed(item)
        job = svc.store.jobs.get(item.jobId)
        if job is not None:
            svc.refresh_job(job)
    return {"itemId": item.id, "state": item.state, "file": str(out), "seconds": facts.seconds, "loudness": checks.loudness_words(facts.lufs)}


async def captions(svc: "DepartmentService", item: Item, kind: str = "srt") -> dict:
    need_engine()
    if kind not in ("srt", "vtt"):
        raise KitError("Captions are srt or vtt.")
    media = _sound_of(svc, item)
    out = folder(svc, item) / f"captions.{kind}"
    words = await engine.get().transcribe(media, out)
    return {"file": str(out), "relative": out.name, "words": words[:4000]}


async def audio_check(svc: "DepartmentService", item: Item) -> dict:
    need_engine()
    media = _sound_of(svc, item)
    facts = await engine.get().analyse_audio(media)
    return {
        "file": str(media),
        "seconds": facts.seconds,
        "lufs": facts.lufs,
        "loudness": checks.loudness_words(facts.lufs),
        "truePeak": facts.true_peak,
        "beats": facts.beats[:64],
        "bpm": facts.bpm,
    }


def not_set_up(what: str) -> str:
    return (
        f"{what} are not set up: Polly has no {what.lower()} provider yet. Make the work without "
        "them, or use a voice-over."
    )


# --- Games --------------------------------------------------------------------------------------


async def play_test(svc: "DepartmentService", item: Item, raw_steps: object) -> dict:
    need_engine()
    if item.kind != "game":
        raise KitError("Play-tests are for games.")
    base = folder(svc, item)
    if not (base / ENTRY).is_file():
        raise KitError("This game has no page yet. Start it with new_composition.")
    steps = play.steps(raw_steps)
    out = base / "play"
    result = await engine.get().play_test(item.id, base, ENTRY, steps, out)
    return {
        "snapshots": {name: str(path) for name, path in result.snapshots.items()},
        "errors": result.errors[:10],
        "seconds": round(result.seconds, 2),
        "next": "Look at the snapshots. Fix any error, then render with short controls help.",
    }
