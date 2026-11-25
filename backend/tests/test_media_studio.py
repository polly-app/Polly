"""The Media Studio on the department kit, with the stand-in engine (`POLLY_ENGINE_FAKE=1`) and
stand-in pictures: the move from the Design Studio, the pure checks, refusal lines and the
render report, the full loop (plan, assign, write, check, look, render), notes to a new version,
one render per department with progress and cancel, restart, job inputs, signed paths, a video's
sound, audio pieces and games no longer made, and the new routes. No Chrome, no HyperFrames, no network, no keys."""

import asyncio
import json
import os
import stat
import time
from pathlib import Path

import pytest

os.environ["POLLY_IMAGES_FAKE"] = "1"

from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from test_departments import make, run, settle

from polly_backend.departments import (
    engine,
    fake_images,
    inputs,
    jobs,
    notes,
    registry,
    routes,
    signing,
    studio,
    tools,
    tray,
)
from polly_backend.departments.engine import checks, fake, report
from polly_backend.departments.engine.hyperframes import HyperFrames
from polly_backend.departments.engine.port import Box, Cancelled, Finding, Layout
from polly_backend.departments.engine.refusal import (
    Refusal,
    drift,
    first,
    from_finding,
    remember_good,
)
from polly_backend.departments.models import Format, Item, Job, JobFrom, NoteEdit
from polly_backend.departments.service import REVIEW_ASK, KitError
from polly_backend.departments.store import STOPPED, DepartmentStore, migrate

fake_images.DELAY = 0.0


@pytest.fixture(autouse=True)
def fake_engine(monkeypatch):
    monkeypatch.setenv("POLLY_ENGINE_FAKE", "1")
    monkeypatch.setattr(fake, "DELAY", 0.0)
    eng = engine.get()
    eng.refuse.clear()
    eng.calls.clear()
    return eng


LAYOUT = {
    "width": 1920,
    "height": 1080,
    "elements": [
        {"id": "title", "at": 4, "text": "Launch", "box": [600, 400, 700, 200], "scroll": [700, 200], "client": [700, 200], "color": "#ffffff", "background": "#14111f", "fontSize": 72},
        {"id": "scene-1", "at": 4, "text": "", "box": [0, 0, 1920, 1080]},
    ],
}


def _job_id(text: str, marker: str) -> str:
    return text.split(marker)[1].split(" ")[0].rstrip(":.")


# --- Rename and move -----------------------------------------------------------------------------


def test_the_design_studio_moves_to_the_media_studio_once_and_keeps_everything(tmp_path) -> None:
    root = tmp_path / "departments"
    (root / "design-studio").mkdir(parents=True)
    (root / "design-studio" / "fox-item-1-v1.png").write_bytes(b"\x89PNG old")
    old = {
        "version": 1,
        "departments": [{"id": "dept-1", "kindId": "design-studio", "plotId": "plot-west", "name": "Design Studio", "status": "ready", "residentIds": ["a1", "a2"], "settings": {"teamsWithoutAsking": True}}],
        "jobs": [{"id": "job-1", "departmentId": "dept-1", "from": {"kind": "user"}, "brief": "a fox", "count": 1, "status": "review"}],
        "items": [{"id": "item-1", "jobId": "job-1", "departmentId": "dept-1", "kind": "image", "brief": "a fox", "group": "item-1", "file": "fox-item-1-v1.png", "state": "review"}],
    }
    (root / "departments.json").write_text(json.dumps(old))
    store = DepartmentStore(tmp_path)
    dept, item = store.departments["dept-1"], store.items["item-1"]
    assert dept.kindId == "media-studio" and dept.name == "Media Studio" and dept.plotId == "plot-west"
    assert dept.residentIds == ["a1", "a2"] and dept.settings.teamsWithoutAsking and dept.settings.maxSeconds == 60
    assert item.kind == "poster" and item.file == "fox-item-1-v1.png" and item.state == "review"
    saved = json.loads((root / "departments.json").read_text())
    assert saved["schema"] == 2 and saved["items"][0]["kind"] == "poster"
    assert saved["departments"][0]["kindId"] == "media-studio"
    # Safe to run again: nothing changes.
    assert migrate(saved) is False
    again = DepartmentStore(tmp_path)
    assert again.items["item-1"].model_dump() == item.model_dump()
    # The old picture still shows: same folder, same file.
    assert store.file_path(registry.find("design-studio").workspace, item.file).read_bytes() == b"\x89PNG old"

    # A studio from before the move gets the residents its kind added since.
    svc, _ = make(tmp_path)
    assert len(svc.store.departments["dept-1"].residentIds) == 3
    assert [a["name"] for a in svc.residents.agents.values()] == ["Juno"]


def test_old_kinds_and_ids_read_as_the_new_ones() -> None:
    assert registry.find("design-studio").id == "media-studio"
    assert Item(jobId="j", departmentId="d", brief="b", kind="image").kind == "poster"
    assert Job(departmentId="d", brief="b", count=1, workKind="image").workKind == "poster"
    fmt = Format(width=100, height=9000, seconds=0)
    assert (fmt.width, fmt.height, fmt.seconds) == (256, 4096, 0.5)


# --- Pure parts ------------------------------------------------------------------------------


def _page(**over) -> str:
    attrs = {"data-width": "1920", "data-height": "1080", "data-duration": "8"} | over
    root = " ".join(f'{k}="{v}"' for k, v in attrs.items())
    return f'<html><head><script src="gsap.min.js"></script></head><body><div id="root" data-composition-id="main" {root}><h1 id="title" data-start="0" data-duration="8">Hi</h1></div><script>window.__timelines = {{}};</script></body></html>'


def test_page_checks_refuse_the_internet_a_wrong_size_and_a_bad_length() -> None:
    assert checks.page(_page(), "video", 1920, 1080, 8, 60) == []
    net = checks.page(_page().replace("gsap.min.js", "https://cdn.example.com/gsap.js"), "video", 1920, 1080, 8, 60)
    assert [f.code for f in net] == ["network"] and "cdn.example.com" in net[0].why
    assert checks.network("body { background: url('//evil.example/x.png') }")
    assert checks.network('import x from "https://esm.sh/three"')
    assert [f.code for f in checks.page(_page(), "video", 1080, 1080, 8, 60)] == ["wrong_size"]
    assert [f.code for f in checks.page(_page(**{"data-duration": "90"}), "video", 1920, 1080, 8, 60)] == ["too_long"]
    length = checks.page(_page(), "video", 1920, 1080, 15, 60)
    assert [(f.code, f.severity) for f in length] == [("length", "warning")]
    assert [f.code for f in checks.page("<html><body></body></html>", "poster", 1080, 1080, None, 60)] == ["no_root"]


def test_layout_checks_find_cut_off_text_safe_areas_contrast_and_size() -> None:
    assert checks.layout(LAYOUT, 1920, 1080) == []
    el = dict(LAYOUT["elements"][0])
    bad = {"width": 1080, "height": 1080, "elements": [
        el | {"id": "cut", "scroll": [900, 200]},
        el | {"id": "edge", "box": [10, 400, 700, 200]},
        el | {"id": "dim", "color": "#333333", "background": "#222222"},
        el | {"id": "small", "color": "#777777", "background": "#ffffff", "fontSize": 16},
    ]}
    found = {(f.code, f.element) for f in checks.layout(bad, 1920, 1080)}
    assert found == {("wrong_size", ""), ("text_cut_off", "cut"), ("outside_safe_area", "edge"), ("poor_contrast", "dim"), ("poor_contrast", "small")}
    assert round(checks.contrast("#000000", "#ffffff")) == 21
    assert checks.contrast("rgba(0, 0, 0, 0)", "#fff") is None


def test_refusal_lines_are_one_line_with_a_fix_and_point_to_the_change(tmp_path) -> None:
    f = Finding("text_cut_off", "text cut off", "shorten it or lower the font size", element="title", at=4.2)
    assert from_finding(f).line == "REFUSED title: text cut off at 0:04 (element #title). Fix: shorten it or lower the font size."
    assert first([Finding("x", "warn", severity="warning")]) is None
    two = first([f, Finding("network", "it loads x from the internet", "copy it")])
    assert two.line.endswith("(1 more after this one).") and "\n" not in two.line
    (tmp_path / "index.html").write_text("a\nb\nc\n")
    remember_good(tmp_path, "index.html")
    assert drift(tmp_path, "index.html") == ""
    (tmp_path / "index.html").write_text("a\nB is bigger\nc\n")
    assert drift(tmp_path, "index.html") == "It last passed before you changed line 2 (B is bigger)"
    assert "It last passed" in Refusal("title", "cut off", "shorten it").with_drift(drift(tmp_path, "index.html")).line


def test_hyperframes_reports_flashes_freezes_and_loudness_become_findings() -> None:
    hf = {"lint": {"findings": [{"code": "missing_id", "severity": "error", "message": "Clip has no id — it cannot be addressed", "selector": "#intro", "time": 2, "fixHint": "add an id"}]},
          "craft": {"findings": [{"code": "first_frame_empty", "severity": "warning", "message": "empty"}]},
          "contrast": {"findings": [{"code": "low_contrast", "severity": "warning", "message": "low", "selector": ".x"}]}}
    found = checks.from_hyperframes(hf)
    assert [(f.code, f.severity, f.element, f.at) for f in found] == [("missing_id", "error", "intro", 2.0), ("low_contrast", "warning", "", None)]
    assert found[0].why == "Clip has no id"
    # Eight flashes in one second at 30 fps.
    strobe = ([0.0] * 2 + [255.0] * 2) * 8 + [0.0] * 30
    assert checks.flash_times(strobe, 30) == [0.13]
    assert checks.flash_times([0.0, 255.0, 0.0] + [0.0] * 60, 30) == []
    assert checks.freezes("lavfi.freezedetect.freeze_start: 2.5\nlavfi.freezedetect.freeze_duration: 3.1\n") == [(2.5, 3.1)]
    assert [checks.loudness_words(v) for v in (None, -30, -14, -6)] == ["silent", "too quiet", "good", "too loud"]
    file = checks.file_findings([(2.5, 3.1)], [0.07], -30, expects_sound=True)
    assert [(f.code, f.severity) for f in file] == [("flashing", "error"), ("frozen", "warning"), ("loudness", "warning")]


def test_the_render_report_knows_scenes_elements_and_what_is_under_a_spot() -> None:
    html = """<div id="root" data-composition-id="main" data-duration="10" data-width="1920" data-height="1080">
      <section id="intro" class="scene" data-title="Intro" data-start="0" data-duration="4"><h1 id="title" data-start="0" data-duration="4">Hi</h1></section>
      <section id="logo-scene" data-scene="Logo" data-start="4" data-duration="6"><img id="logo" data-start="4" data-duration="6"></section></div>"""
    layout = Layout(1920, 1080, {2.0: [Box("title", 100, 100, 800, 200)], 7.0: [Box("logo", 800, 400, 300, 300)]})
    data = report.build(html, "video", 1920, 1080, None, layout)
    assert data["seconds"] == 10 and [s["title"] for s in data["scenes"]] == ["Intro", "Logo"]
    assert [e["id"] for e in data["scenes"][0]["elements"]] == ["title"]
    assert report.element_at(data, 2.5, 200 / 1920, 150 / 1080) == "title"
    assert report.element_at(data, 7.0, 900 / 1920, 500 / 1080) == "logo"
    assert report.element_at(data, 7.0, 200 / 1920, 150 / 1080) is None  # the title is gone by then
    assert report.scene_at(data, 5)["title"] == "Logo"
    assert report.sample_times(html, 10) == [2.0, 7.0]
    # Every timed element once, with its tag and track, for the editor's timeline.
    rows = {e["id"]: e for e in data["elements"]}
    assert rows["logo"]["tag"] == "img" and rows["logo"]["from"] == 4 and rows["logo"]["to"] == 10
    assert rows["intro"]["scene"] is True and rows["title"]["scene"] is False
    assert data["scenes"][0]["elements"][0]["tag"] == "h1"


def test_signed_paths_name_one_item_and_expire() -> None:
    sig, expires = signing.sign("item-0123abcd", clock=1000)
    assert expires == 1600
    assert signing.item_of(sig, clock=1500) == "item-0123abcd"
    assert signing.item_of(sig, clock=1601) is None
    forged = sig.replace("item-0123abcd", "item-ffffffff")
    assert signing.item_of(forged, clock=1500) is None
    assert signing.item_of("item-0123abcd.99999999999.nope") is None


# --- The loop --------------------------------------------------------------------------------


def _maker(svc, dept, seen: list[str]):
    """Whoever is given the job plans it and makes it, start to finish."""

    async def act(agent_id: str, text: str) -> None:
        if text.startswith("New job"):
            motion = agent_id
            seen.append(text)
            job_id = _job_id(text, "New job ")
            await tools.call(svc, motion, "write_plan", {"job_id": job_id, "plan": "One 8 s landscape video: the title, then the logo."})
            made = await tools.call(svc, motion, "new_composition", {"job_id": job_id, "kind": "video", "title": "Launch"})
            page = Path(made["page"]).read_text()
            (Path(made["folder"]) / "layout.json").write_text(json.dumps(LAYOUT))
            # A page that loads something from the internet is refused, with a fix.
            bad = page.replace("</head>", '<link rel="stylesheet" href="https://fonts.example.com/a.css"></head>')
            with pytest.raises(KitError, match=r"^REFUSED .*from the internet.*Fix: copy the file"):
                await tools.call(svc, motion, "check", {"item_id": made["itemId"], "html": bad})
            ok = await tools.call(svc, motion, "check", {"item_id": made["itemId"], "html": page})
            assert ok["ok"] is True
            # Breaking a page that passed points to the change.
            with pytest.raises(KitError, match="It last passed before you changed line"):
                await tools.call(svc, motion, "check", {"item_id": made["itemId"], "html": page.replace('data-width="1920"', 'data-width="1000"')})
            await tools.call(svc, motion, "check", {"item_id": made["itemId"], "html": page})
            looked = await tools.call(svc, motion, "stills", {"item_id": made["itemId"], "at": [1, 4, 99]})
            assert [s["at"] for s in looked["stills"]] == [1, 4, 8] and all(Path(s["file"]).is_file() for s in looked["stills"])
            row = await tools.call(svc, motion, "render", {"item_id": made["itemId"]})
            assert row["state"] == "review"

    return act


def test_a_video_job_runs_the_whole_loop_and_lands_for_review(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        seen: list[str] = []
        svc.residents.act = _maker(svc, dept, seen)
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "a launch video", 1, work_kind="video", fmt=Format(width=1920, height=1080, seconds=8))
        await settle(svc)
        assert job.plan.startswith("One 8 s landscape video")
        assert "It is yours: make it yourself." in seen[0] and "Format: 1920x1080, 8 s long." in seen[0]
        assert len(seen) == 1 and job.ownerId == dept.residentIds[0]
        [item] = svc.store.items_of_job(job.id)
        assert item.kind == "video" and item.state == "review" and item.madeBy == dept.residentIds[0]
        folder = studio.folder(svc, item)
        assert item.file == f"items/{item.id}/launch-v1.mp4" and (folder / "launch-v1.webm").is_file()
        assert item.cover == f"items/{item.id}/cover.png" and svc.file_of(item).read_bytes().startswith(b"\x00\x00\x00\x18ftyp")
        data = json.loads((folder / "report.json").read_text())
        assert data["scenes"][0]["title"] == "Opening" and [e["id"] for e in data["scenes"][0]["elements"]] == ["title"]
        assert job.status == "review" and [a["id"] for a in svc.pending()] == [REVIEW_ASK + job.id]
        stages = [e["progress"]["stage"] for e in events if e["type"] == "render.progress"]
        assert stages[0] == "check" and "render" in stages and "file_checks" in stages
        assert {"type": "render.done", "itemId": item.id} in events
        assert data["duration"] == 8 and data["fps"] == 30
        title = data["scenes"][0]["elements"][0]
        assert title["id"] == "title" and title["label"] == "title"
        assert title["box"] == [round(600 / 1920, 4), round(400 / 1080, 4), round(700 / 1920, 4), round(200 / 1080, 4)]
        assert svc.progress == {} and svc.store.rendering == set()
        assert {"render:mp4", "render:webm", "full_check", "file_checks"} <= set(engine.get().calls)

    run(go())


def test_progress_is_sent_at_most_four_times_a_second(tmp_path) -> None:
    svc, events = make(tmp_path)
    item = Item(jobId="j", departmentId="d", brief="b")
    for i in range(20):
        studio.set_progress(svc, item, i / 20, "render")
    studio.set_progress(svc, item, 0.99, "file_checks")
    sent = [e["progress"] for e in events]
    assert [p["stage"] for p in sent] == ["render", "file_checks"]
    assert svc.progress[item.id].done == 0.99


def test_a_note_at_a_moment_and_spot_makes_a_new_version_the_maker_deals_with(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        motion = dept.residentIds[0]
        svc.residents.act = _maker(svc, dept, [])
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "a launch video", 1, work_kind="video", fmt=Format(width=1920, height=1080, seconds=8))
        await settle(svc)
        [first_version] = svc.store.items_of_job(job.id)
        assert first_version.state == "review"

        async def remake(agent_id: str, text: str) -> None:
            if agent_id != motion or "was sent back" not in text:
                return
            version = _job_id(text, "The new version is item_id ")
            found = await tools.call(svc, motion, "notes_for", {"item_id": version})
            row = next(n for n in found["notes"] if n["noteId"] == note.id)
            assert len(found["notes"]) == 2 and row["onVersion"] == 1 and row["element"] == "title" and Path(row["still"]).is_file()
            page = Path(text.split("version 1: ")[1].splitlines()[0])
            page.write_text(page.read_text().replace("font-size: 75px", "font-size: 120px"))
            await tools.call(svc, motion, "check", {"item_id": version})
            await tools.call(svc, motion, "render", {"item_id": version})
            await tools.call(svc, motion, "mark_note", {"note_id": row["noteId"], "dealt": True, "reply": "bigger title"})

        svc.residents.act = remake
        note = await notes.add(svc, first_version.id, "Make the title bigger", 4.0, 0.5, 0.45)
        assert note.element == "title" and note.at == 4.0 and note.still.endswith(f"notes/{note.id}.png")
        # A note only pins; nothing is sent until Send back.
        assert first_version.state == "review" and first_version.notes == [note.id] and note.versionId == ""
        assert len(svc.store.items_of_job(job.id)) == 1
        other = await notes.add(svc, first_version.id, "Keep the colours", 1.0, 0.1, 0.1)
        v2 = tray.comment(svc, first_version.id, "")
        assert first_version.state == "commented" and other.versionId == v2.id
        assert note.versionId == v2.id and v2.kind == "video" and v2.versionOf == first_version.id
        v2_folder = studio.folder(svc, v2)
        # The new version starts as a copy of the composition, without the old renders.
        assert (v2_folder / "index.html").is_file() and not (v2_folder / "launch-v1.mp4").exists()
        assert not (v2_folder / "report.json").exists()
        await settle(svc)
        told = [t for a, t in svc.residents.messages if a == motion][-1]
        assert "at 0:04" in told and "element #title" in told and "«Make the title bigger»" in told and "the frame: " in told
        assert "«Keep the colours»" in told
        assert v2.state == "review" and v2.file.endswith("launch-v2.mp4")
        assert "font-size: 120px" in (v2_folder / "index.html").read_text()
        assert svc.store.notes[note.id].state == "dealt" and svc.store.notes[note.id].reply == "bigger title"
        kinds = [e["type"] for e in events if e["type"].startswith("note.")]
        assert kinds[0] == "note.added" and kinds[-1] == "note.updated"
        assert [n.id for n in notes.listing(svc, first_version.id)] == [note.id, other.id]
        # Send back needs words or a pinned note.
        with pytest.raises(KitError, match="pin a note"):
            tray.comment(svc, v2.id, " ")
        # The old version takes no more notes; the new one does.
        with pytest.raises(KitError, match="newer version"):
            await notes.add(svc, first_version.id, "again", 1.0, 0.1, 0.1)

    run(go())


def test_notes_over_a_stretch_with_a_drawing_a_picked_element_or_a_hand_edit(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        motion = dept.residentIds[0]
        svc.residents.act = _maker(svc, dept, [])
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "a launch video", 1, work_kind="video", fmt=Format(width=1920, height=1080, seconds=8))
        await settle(svc)
        [v1] = svc.store.items_of_job(job.id)
        svc.residents.act = None

        stretch = await notes.add(svc, v1.id, "Tighten this part", 2.0, 0.5, 0.5, to=5.5)
        assert stretch.at == 2.0 and stretch.to == 5.5
        # A stretch shorter than a frame or two is a moment.
        assert (await notes.add(svc, v1.id, "x", 3.0, 0.5, 0.5, to=3.01)).to is None
        drawn = await notes.add(svc, v1.id, "Circle: move this up", 4.0, 0.4, 0.4, marks=[[[0.3, 0.3], [0.5, 0.3], [2.0, -1.0]], []])
        assert drawn.marks == [[[0.3, 0.3], [0.5, 0.3], [1.0, 0.0]]]
        assert notes.drawing_box(drawn.marks) == [0.3, 0.0, 0.7, 0.3]
        # Select names the element; one the report does not know falls back to the spot.
        picked = await notes.add(svc, v1.id, "Warmer", 4.0, 0.9, 0.9, element="scene-1")
        assert picked.element == "scene-1"
        assert (await notes.add(svc, v1.id, "Warmer", 4.0, 0.5, 0.45, element="nope")).element == "title"
        edit = await notes.add(svc, v1.id, "Move the title", 1.0, 0.5, 0.5, edit=NoteEdit(op="move", element="title", start=2.0, end=6.0, wasStart=0.0, wasEnd=8.0))
        assert edit.element == "title"
        with pytest.raises(KitError, match="no element #ghost"):
            await notes.add(svc, v1.id, "x", 1.0, 0.5, 0.5, edit=NoteEdit(op="delete", element="ghost"))
        with pytest.raises(KitError, match="start before its end"):
            await notes.add(svc, v1.id, "x", 1.0, 0.5, 0.5, edit=NoteEdit(op="trim", element="title", start=5, end=2))

        # Until sent back, a note can be changed or removed.
        assert notes.change(svc, v1.id, picked.id, "Warmer colours").text == "Warmer colours"
        notes.remove(svc, v1.id, picked.id)
        assert picked.id not in svc.store.notes and picked.id not in v1.notes
        assert any(e["type"] == "note.removed" and e["noteId"] == picked.id for e in events)

        told: list[str] = []

        async def remake(agent_id: str, text: str) -> None:
            if agent_id == motion and "was sent back" in text:
                told.append(text)

        svc.residents.act = remake
        v2 = tray.comment(svc, v1.id, "")
        await settle(svc)
        line = told[-1]
        assert "over the stretch from 0:02 (2 s) to 0:05 (5.5 s)" in line
        assert "a drawing around 30-100% across, 0-30% down (drawn on the frame's picture)" in line
        assert "a timeline edit to apply: move #title to run from 0:02 (2 s) to 0:06 (6 s) (it was 0:00 (0 s) to 0:08 (8 s))" in line
        found = await tools.call(svc, motion, "notes_for", {"item_id": v2.id})
        row = next(n for n in found["notes"] if n["noteId"] == edit.id)
        assert row["edit"].startswith("move #title") and next(n for n in found["notes"] if n["noteId"] == stretch.id)["to"] == 5.5
        with pytest.raises(KitError, match="already sent back"):
            notes.change(svc, v1.id, stretch.id, "again")

        # The maker says it is dealt with; the user disagrees and reopens it on the newest version.
        await tools.call(svc, motion, "mark_note", {"note_id": drawn.id, "dealt": True, "reply": "moved up"})
        v2.state = "review"
        again = await notes.reopen(svc, v1.id, drawn.id)
        assert again.itemId == v2.id and again.reopens == drawn.id and again.marks == drawn.marks and again.state == "open"
        with pytest.raises(KitError, match="already reopened"):
            await notes.reopen(svc, v1.id, drawn.id)
        assert "reopened: an earlier version marked it dealt with" in notes.describe(svc, again, v2)

    run(go())


def _two_compositions(svc, dept, kind: str = "video"):
    """A job with two compositions started before its runner gets a turn."""
    job = jobs.create(svc, dept.id, JobFrom(kind="user"), "two clips", 2, work_kind=kind)
    motion = dept.residentIds[1]
    return job, motion


def test_one_render_at_a_time_per_department_and_cancel_stops_waiting_and_running(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(fake, "DELAY", 0.05)

    async def go() -> None:
        svc, _events = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        job, motion = _two_compositions(svc, dept)
        a = await tools.call(svc, motion, "new_composition", {"job_id": job.id, "title": "A"})
        b = await tools.call(svc, motion, "new_composition", {"job_id": job.id, "title": "B"})
        eng = engine.get()
        active, peak = [0], [0]
        real = eng.render

        async def counted(*args, **kwargs):
            active[0] += 1
            peak[0] = max(peak[0], active[0])
            try:
                await real(*args, **kwargs)
            finally:
                active[0] -= 1

        monkeypatch.setattr(eng, "render", counted)
        ta = asyncio.create_task(tools.call(svc, motion, "render", {"item_id": a["itemId"]}))
        tb = asyncio.create_task(tools.call(svc, motion, "render", {"item_id": b["itemId"]}))
        await asyncio.sleep(0.08)
        assert (svc.progress[b["itemId"]].stage, svc.progress[b["itemId"]].done) == ("check", 0.0)
        assert svc.progress[a["itemId"]].stage == "render"
        studio.cancel(svc, b["itemId"])
        with pytest.raises(KitError, match="cancelled"):
            await tb
        studio.cancel(svc, a["itemId"])
        with pytest.raises(KitError, match="cancelled"):
            await ta
        item_a, item_b = svc.item(a["itemId"]), svc.item(b["itemId"])
        assert item_a.state == item_b.state == "failed" and "Retry" in item_a.reason
        assert svc.making == set() and svc.store.rendering == set() and svc.progress == {}
        assert not list(studio.folder(svc, item_a).glob("*.mp4"))
        with pytest.raises(KitError, match="Nothing is being rendered"):
            studio.cancel(svc, a["itemId"])
        # Retry renders the composition again as it is; both render, one after the other.
        tray.retry(svc, item_a.id)
        tray.retry(svc, item_b.id)
        await settle(svc)
        assert item_a.state == item_b.state == "review" and peak[0] == 1
        assert job.status == "review"

    run(go())


def test_removing_a_studio_mid_render_leaves_nothing_running(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(fake, "DELAY", 0.05)

    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        job, motion = _two_compositions(svc, dept)
        a = await tools.call(svc, motion, "new_composition", {"job_id": job.id})
        task = asyncio.create_task(tools.call(svc, motion, "render", {"item_id": a["itemId"]}))
        await asyncio.sleep(0.02)
        await svc.remove(dept.id)
        with pytest.raises(KitError):
            await task
        assert engine.get()._running == set() and svc.making == set() and svc.store.items == {}

    run(go())


def test_cancel_stops_the_whole_process_group(tmp_path, monkeypatch) -> None:
    """The real engine with a stand-in `hyperframes` that starts a child and waits."""
    pid_file = tmp_path / "child.pid"
    program = tmp_path / "hyperframes"
    program.write_text(f'#!/bin/sh\nsleep 30 &\necho $! > "{pid_file}"\nsleep 30\n')
    program.chmod(program.stat().st_mode | stat.S_IEXEC)
    monkeypatch.setenv("POLLY_HYPERFRAMES_BIN", str(program))
    monkeypatch.setenv("HYPERFRAMES_BROWSER_PATH", str(program))
    folder = tmp_path / "items" / "item-0000abcd"
    folder.mkdir(parents=True)

    async def go() -> int:
        hf = HyperFrames()
        assert hf.ready() == ""
        task = asyncio.create_task(hf.render("item-0000abcd", folder, "index.html", folder / "out.mp4", lambda d, s: None))
        for _ in range(200):
            if pid_file.exists() and pid_file.read_text().strip():
                break
            await asyncio.sleep(0.02)
        child = int(pid_file.read_text())
        assert hf.cancel("item-0000abcd") is True
        with pytest.raises(Cancelled):
            await task
        assert hf._procs == {}
        return child

    child = run(go())
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        try:
            os.kill(child, 0)
        except ProcessLookupError:
            break
        time.sleep(0.05)
    else:
        pytest.fail("the render's child process is still running")


def test_a_restart_fails_a_render_that_was_running_with_a_retry(tmp_path) -> None:
    async def go() -> tuple[str, str]:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        job, motion = _two_compositions(svc, dept)
        a = await tools.call(svc, motion, "new_composition", {"job_id": job.id})
        b = await tools.call(svc, motion, "new_composition", {"job_id": job.id})
        svc.store.rendering.add(a["itemId"])  # as if Polly closed mid-render
        svc.store.save()
        await settle(svc)
        return a["itemId"], b["itemId"]

    rendering, writing = run(go())
    svc, _ = make(tmp_path)
    assert svc.item(rendering).state == "failed" and svc.item(rendering).reason == STOPPED
    assert svc.item(writing).state == "failed" and "closed" in svc.item(writing).reason
    assert svc.store.rendering == set()

    async def again() -> None:
        tray.retry(svc, rendering)
        await settle(svc)

    run(again())
    assert svc.item(rendering).state == "review"


def test_without_hyperframes_the_studio_says_so_and_pictures_still_work(tmp_path, monkeypatch) -> None:
    monkeypatch.delenv("POLLY_ENGINE_FAKE")
    monkeypatch.setenv("POLLY_HYPERFRAMES_BIN", str(tmp_path / "no-such-program"))
    assert engine.status()["ready"] is False and "not installed" in engine.status()["message"]

    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        video = jobs.create(svc, dept.id, JobFrom(kind="user"), "a video", 1, work_kind="video")
        with pytest.raises(KitError, match="HyperFrames is not installed"):
            await tools.call(svc, dept.residentIds[1], "new_composition", {"job_id": video.id})
        await settle(svc)
        [item] = svc.store.items_of_job(video.id)
        assert item.state == "failed" and "Pictures still work" in item.reason
        picture = jobs.create(svc, dept.id, JobFrom(kind="user"), "a fox", 1)
        await settle(svc)
        [poster] = svc.store.items_of_job(picture.id)
        assert poster.kind == "poster" and poster.state == "review" and poster.file.endswith(".png")

    run(go())


# --- Inputs ------------------------------------------------------------------------------------


def test_job_inputs_are_copied_into_the_job_folder_and_escapes_are_refused(tmp_path) -> None:
    async def chunks(*parts: bytes):
        for p in parts:
            yield p

    async def go() -> None:
        svc, _events = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        earlier = jobs.create(svc, dept.id, JobFrom(kind="user"), "a fox", 1)
        await settle(svc)
        [fox] = svc.store.items_of_job(earlier.id)
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "a video with the fox", 1, work_kind="video", items=[fox.id])
        await inputs.upload(svc, job.id, "../../evil/logo?.png", chunks(b"\x89PNG", b"logo"))
        base = svc.folder_of(dept) / "jobs" / job.id / "inputs"
        assert sorted(p.name for p in base.iterdir()) == sorted([Path(fox.file).name, "logo-.png"])
        assert (base / "logo-.png").read_bytes() == b"\x89PNGlogo"
        assert [i.source for i in job.inputs] == ["item", "upload"]
        assert not (svc.folder_of(dept).parent / "evil").exists()
        # A saved input whose name would leave the folder is never read.
        assert inputs.path_of(svc, job, job.inputs[1].model_copy(update={"ref": "../../departments.json"})) is None
        with pytest.raises(KitError, match="empty"):
            await inputs.upload(svc, job.id, "nothing.txt", chunks())
        made = await tools.call(svc, dept.residentIds[1], "new_composition", {"job_id": job.id})
        assert sorted(made["inputs"]) == sorted([f"inputs/{Path(fox.file).name}", "inputs/logo-.png"])
        assert (Path(made["folder"]) / "inputs" / "logo-.png").is_file()
        # The job's owner is told about inputs, as data.
        await settle(svc)
        assert job.ownerId and any("«logo-.png»" in t for a, t in svc.residents.messages if a == job.ownerId)

    run(go())


# --- A video's sound, and kinds no longer made ---------------------------------------------------


def test_a_videos_sound_gets_a_voice_over_captions_and_a_loudness_check(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        maker = dept.residentIds[2]
        video = jobs.create(svc, dept.id, JobFrom(kind="user"), "a welcome video", 1, work_kind="video")
        made = await tools.call(svc, maker, "new_composition", {"job_id": video.id})
        # A voice-over for a video goes into the video's folder, for its page to use.
        voice = await tools.call(svc, maker, "voice_over", {"item_id": made["itemId"], "text": "Welcome to the island."})
        assert voice["file"] == "assets/voice-1.wav" and (Path(made["folder"]) / "assets" / "voice-1.wav").is_file()
        assert voice["loudness"] == "good" and '<audio id="voice"' in voice["next"]
        # Captions and the loudness check read the video's sound (here its newest voice-over).
        caps = await tools.call(svc, maker, "captions", {"item_id": made["itemId"], "format": "vtt"})
        assert Path(caps["file"]).read_text().startswith("WEBVTT") and caps["words"]
        check = await tools.call(svc, maker, "audio_check", {"item_id": made["itemId"]})
        assert check["loudness"] == "good" and check["bpm"] == 120
        for tool in ("make_music", "sound_effect"):
            with pytest.raises(KitError, match="not set up"):
                await tools.call(svc, maker, tool, {})
        # A voice-over is never a result of its own: it needs a video or clip being made.
        with pytest.raises(KitError, match="Missing arguments: item_id"):
            await tools.call(svc, maker, "voice_over", {"text": "Hello."})
        with pytest.raises(KitError, match="Unknown arguments: job_id"):
            await tools.call(svc, maker, "voice_over", {"job_id": video.id, "item_id": made["itemId"], "text": "Hello."})
        poster = jobs.create(svc, dept.id, JobFrom(kind="user"), "a poster", 1, work_kind="poster")
        still = await tools.call(svc, dept.residentIds[1], "new_composition", {"job_id": poster.id})
        with pytest.raises(KitError, match="A voice-over goes into a video or clip"):
            await tools.call(svc, dept.residentIds[1], "voice_over", {"item_id": still["itemId"], "text": "Hello."})
        assert not any(i.kind == "audio" for i in svc.store.items.values())
        await settle(svc)

    run(go())


def test_audio_pieces_and_games_are_no_longer_made_in_the_media_studio(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        maker = dept.residentIds[0]
        assert registry.find("media-studio").workKinds == ["poster", "video", "clip"]
        # Nobody can start one: the user, a resident's start_job or a Lead's send_job.
        with pytest.raises(KitError, match="Audio pieces on their own are no longer made"):
            jobs.create(svc, dept.id, JobFrom(kind="user"), "a jingle", 1, work_kind="audio")
        with pytest.raises(KitError, match="Games are no longer made"):
            jobs.create(svc, dept.id, JobFrom(kind="user"), "a tiny dodge game", 1, work_kind="game")
        with pytest.raises(KitError, match="Audio pieces on their own are no longer made"):
            await tools.call(svc, maker, "start_job", {"brief": "a jingle", "kind": "audio"})
        with pytest.raises(KitError, match="Games are no longer made"):
            await tools.call(svc, maker, "start_job", {"brief": "a tiny game", "kind": "game"})
        assert not svc.store.jobs
        # The tools offer neither: no play-tests, and no audio or game kind to ask for.
        listed = {t["name"]: t for t in tools.listing(svc, maker)}
        assert "play_test" not in listed
        assert listed["start_job"]["inputSchema"]["properties"]["kind"]["enum"] == ["poster", "video", "clip", "design"]
        # A composition cannot be a game either.
        video = jobs.create(svc, dept.id, JobFrom(kind="user"), "a video", 1, work_kind="video")
        with pytest.raises(KitError, match="Games are no longer made"):
            await tools.call(svc, maker, "new_composition", {"job_id": video.id, "kind": "game"})
        with pytest.raises(KitError, match="Audio pieces on their own are no longer made"):
            await tools.call(svc, maker, "new_composition", {"job_id": video.id, "kind": "audio"})
        await settle(svc)

    run(go())


def test_audio_pieces_and_games_saved_before_still_load_and_can_only_be_approved(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        jobs_by_kind = {}
        for kind in ("audio", "game"):
            job = Job(departmentId=dept.id, brief=f"an old {kind}", count=1, status="review", workKind=kind)
            item = Item(jobId=job.id, departmentId=dept.id, kind=kind, brief=job.brief, state="review", help="Arrows move." if kind == "game" else "")
            item.group = item.id
            svc.store.jobs[job.id], svc.store.items[item.id] = job, item
            jobs_by_kind[kind] = (job, item)
        svc.store.save()
        again = DepartmentStore(tmp_path)
        audio, game = (again.items[jobs_by_kind[k][1].id] for k in ("audio", "game"))
        assert audio.kind == "audio" and game.kind == "game" and game.help == "Arrows move."
        assert again.jobs[jobs_by_kind["game"][0].id].workKind == "game"
        _, item = jobs_by_kind["audio"]
        with pytest.raises(KitError, match="This audio cannot be made again"):
            tray.redo(svc, item.id)
        _, item = jobs_by_kind["game"]
        with pytest.raises(KitError, match="This game cannot be made again. Games are no longer made"):
            tray.comment(svc, item.id, "faster")
        assert tray.approve(svc, item.id).state == "approved"
        assert len(svc.store.items) == 2
        await settle(svc)

    run(go())


def test_a_render_that_flashes_is_refused_and_leaves_no_file(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("media-studio", "plot-west")
        job, motion = _two_compositions(svc, dept)
        a = await tools.call(svc, motion, "new_composition", {"job_id": job.id})
        engine.get().refuse["file_checks"] = Finding("flashing", "it flashes more than three times in one second", "slow the flashes down", at=2.0)
        with pytest.raises(KitError, match=r"^REFUSED flashing: it flashes more than three times in one second at 0:02\. Fix: slow"):
            await tools.call(svc, motion, "render", {"item_id": a["itemId"]})
        item = svc.item(a["itemId"])
        assert item.state == "making" and item.file == "" and not list(studio.folder(svc, item).glob("*.mp4"))
        await settle(svc)

    run(go())


# --- Routes ------------------------------------------------------------------------------------


def _app(tmp_path):
    svc, events = make(tmp_path)

    def require_token(authorization: str = Header(default="")) -> None:
        if authorization != "Bearer t":
            raise HTTPException(401, "no")

    app = FastAPI()
    app.include_router(routes.make_router(svc, require_token, lambda session: session or None))
    return svc, events, app


def test_notes_cancel_inputs_files_and_signed_paths_over_http(tmp_path) -> None:
    svc, events, app = _app(tmp_path)
    auth = {"Authorization": "Bearer t"}
    with TestClient(app) as http:
        for method, path in (("POST", "/items/i/notes"), ("GET", "/items/i/notes"), ("POST", "/items/i/cancel"), ("POST", "/jobs/j/inputs"), ("POST", "/items/i/signed"), ("GET", "/items/i/file?part=cover")):
            assert http.request(method, path).status_code == 401, path
        dept = http.post("/departments", headers=auth, json={"kindId": "media-studio", "plotId": "plot-west"}).json()
        dept["residentIds"][1]
        svc.residents.act = _maker(svc, svc.department(dept["id"]), [])
        job = http.post(f"/departments/{dept['id']}/jobs", headers=auth, json={"brief": "a launch video", "count": 1, "workKind": "video", "format": {"width": 1920, "height": 1080, "seconds": 8}}).json()
        assert job["workKind"] == "video" and job["format"]["seconds"] == 8

        def item() -> dict | None:
            rows = http.get(f"/departments/{dept['id']}/items", headers=auth).json()
            return rows[0] if rows and rows[0]["state"] == "review" else None

        deadline = time.monotonic() + 10
        while (row := item()) is None and time.monotonic() < deadline:
            time.sleep(0.05)
        assert row is not None and row["cover"] and row["report"]
        snap = http.get("/departments/snapshot", headers=auth).json()
        assert snap["engine"] == {"ready": True, "engine": "fake", "message": ""} and snap["notes"] == [] and snap["progress"] == []

        assert http.get(f"/items/{row['id']}/file", headers=auth).content.startswith(b"\x00\x00\x00\x18ftyp")
        assert http.get(f"/items/{row['id']}/file?part=report", headers=auth).json()["scenes"][0]["elements"][0]["box"]
        snap_kind = snap["kinds"][0]
        assert snap_kind["workKinds"] == ["poster", "video", "clip"]
        assert [(f["id"], f["width"], f["height"]) for f in snap_kind["formats"]] == [("square", 1080, 1080), ("story", 1080, 1920), ("landscape", 1920, 1080)]
        assert snap["departments"][0]["settings"]["maxSeconds"] == 60
        for part, start in (("main", b"\x00\x00\x00\x18ftyp"), ("webm", b"\x1a\x45\xdf\xa3"), ("cover", b"\x89PNG"), ("report", b"{")):
            got = http.get(f"/items/{row['id']}/file?part={part}", headers=auth)
            assert got.status_code == 200 and got.content.startswith(start), part
        assert http.get(f"/items/{row['id']}/file?part=../departments.json", headers=auth).status_code == 400
        assert http.post(f"/items/{row['id']}/cancel", headers=auth).status_code == 400

        upload = http.post(f"/jobs/{job['id']}/inputs", headers=auth, files={"file": ("../brand.png", b"\x89PNGbrand", "image/png")})
        assert upload.status_code == 200 and upload.json()["inputs"][-1] == {"source": "upload", "ref": "brand.png", "name": "brand.png"}

        sent = http.post(f"/items/{row['id']}/notes", headers=auth, json={"text": "Bigger title", "at": 4, "x": 0.5, "y": 0.45})
        assert sent.status_code == 200, sent.text
        note = sent.json()
        assert note["element"] == "title" and note["versionId"] == "" and note["state"] == "open"
        extra = http.post(f"/items/{row['id']}/notes", headers=auth, json={"text": "Tighten", "at": 1, "to": 3, "x": 0.5, "y": 0.5, "edit": {"op": "trim", "element": "title", "start": 1, "end": 3}}).json()
        assert extra["to"] == 3 and extra["edit"]["op"] == "trim"
        assert http.patch(f"/items/{row['id']}/notes/{extra['id']}", headers=auth, json={"text": "Shorter"}).json()["text"] == "Shorter"
        assert http.delete(f"/items/{row['id']}/notes/{extra['id']}", headers=auth).json() == {"ok": True}
        assert http.delete(f"/items/{row['id']}/notes/{extra['id']}", headers=auth).status_code == 404
        assert http.post(f"/items/{row['id']}/notes", headers=auth, json={"text": "x", "x": 0, "y": 0, "edit": {"op": "move", "element": "a b"}}).status_code == 422
        back = http.post(f"/items/{row['id']}/comment", headers=auth, json={"text": ""})
        assert back.status_code == 200 and back.json()["versionOf"] == row["id"]
        note = http.get(f"/items/{row['id']}/notes", headers=auth).json()[0]
        assert note["versionId"] == back.json()["id"]
        assert http.patch(f"/items/{row['id']}/notes/{note['id']}", headers=auth, json={"text": "late"}).status_code == 400
        listed = http.get(f"/items/{row['id']}/notes", headers=auth).json()
        assert [n["id"] for n in listed] == [note["id"]]
        still = http.get(f"/items/{row['id']}/file?part=still:{note['id']}", headers=auth)
        assert still.status_code == 200 and still.content.startswith(b"\x89PNG")
        assert {"note.added", "note.updated"} <= {e["type"] for e in events}
        assert http.post(f"/items/{row['id']}/notes", headers=auth, json={"text": "x", "x": 2, "y": 0}).status_code == 422

        signed = http.post(f"/items/{row['id']}/signed", headers=auth, json={}).json()
        assert signed["url"] == signed["path"] + "index.html" and signed["path"].startswith("/signed/")
        assert signed["expiresAt"] > time.time() + 500
        cover = http.post(f"/items/{row['id']}/signed", headers=auth, json={"part": "cover"}).json()
        assert cover["url"].endswith("/cover") and http.get(cover["url"]).content.startswith(b"\x89PNG")
        page = http.get(signed["url"])
        assert page.status_code == 200 and b"data-composition-id" in page.content
        assert page.headers["content-security-policy"].startswith("sandbox allow-scripts")
        assert "allow-same-origin" not in page.headers["content-security-policy"]
        assert http.get(signed["path"] + "file").content.startswith(b"\x00\x00\x00\x18ftyp")
        assert http.get(signed["path"] + "../../departments.json").status_code in (403, 404)
        assert http.get(signed["path"] + ".last-good.html").status_code == 404
        assert http.get("/signed/item-00000000.9999999999.bad/index.html").status_code == 403
        other = signing.sign(note["versionId"])[0]
        assert http.get(f"/signed/{other}/main").status_code == 404  # the new version has no render yet
