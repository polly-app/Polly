"""The UI Studio on the department kit: the design contract against the web's fixtures (ops, style,
presets), the kind and its residents, the design tools by role, the whole design loop with the
Chrome stand-in (`POLLY_ENGINE_FAKE=1`), refused batches, versions with comments carried over, read
only versions, restore, assets and their path checks, and the design routes over HTTP. One test
uses the Mac's real Chrome when it is there."""

import asyncio
import base64
import json
import re
import struct
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_departments import make, run, settle

from polly_backend.departments import jobs, mcp_server, registry, rules, tools, tray
from polly_backend.departments import routes as kit_routes
from polly_backend.departments.design import (
    assets,
    chrome,
    from_html,
    kit,
    model,
    ops,
    presets,
    store,
    style,
)
from polly_backend.departments.errors import KitError
from polly_backend.departments.models import ITEM_KINDS, PLURAL, DepartmentSettings, Job, JobFrom

FIXTURES = Path(__file__).resolve().parents[2] / "web" / "src" / "shared" / "design" / "fixtures"
PNG_1x1 = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


@pytest.fixture(autouse=True)
def fake_chrome(monkeypatch) -> None:
    monkeypatch.setenv("POLLY_ENGINE_FAKE", "1")


def _fixture(name: str):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


# --- The shared contract ---------------------------------------------------------------------------


def test_ops_match_the_shared_fixtures() -> None:
    cases = _fixture("ops.json")
    assert len(cases) >= 20
    for case in cases:
        before = json.dumps(case["doc"], sort_keys=True)
        try:
            doc, ids = ops.apply_ops(case["doc"], case["ops"], ops.sequential_ids())
        except ops.OpError as e:
            assert case["result"] == {"refused": True}, f"{case['name']}: refused with {e}"
            assert str(e).startswith("op ") or str(e).startswith("a batch"), case["name"]
            continue
        assert "refused" not in case["result"], f"{case['name']} should be refused"
        got = json.loads(json.dumps({"doc": doc, "ids": ids}))
        assert ops.same(got, case["result"]), case["name"]
        # The input is never changed, the result is sound, and the inverse takes it back.
        assert json.dumps(case["doc"], sort_keys=True) == before, case["name"]
        assert ops.problems(doc) == [], case["name"]
        back, _ = ops.apply_ops(doc, ops.inverse_ops(case["doc"], doc), ops.sequential_ids("m"))
        assert ops.same(json.loads(json.dumps(back)), case["doc"]), case["name"]


def test_style_matches_the_shared_fixtures() -> None:
    fixture = _fixture("style.json")
    doc = fixture["doc"]

    def url(asset: str) -> str:
        return fixture["assetUrl"].replace("<asset>", asset)

    for nid, node in doc["nodes"].items():
        assert style.node_css(node, doc["nodes"].get(node["parent"]), url) == fixture["css"][nid], nid
        if node["type"] == "line":
            assert style.line_svg(node) == fixture["svg"][nid]
        if node["type"] == "vector":
            assert style.vector_svg(node) == fixture["svg"][nid]
    assert style.fmt(4.5) == "4.5" and style.fmt(3.0) == "3" and style.fmt(0.005) == "0.01"
    assert style.rgba("#ff000033") == "rgba(255, 0, 0, 0.2)" and style.rgba("#abc") == "#aabbcc"
    assert style.style_attr({"top": "0", "left": "1px"}) == "left: 1px; top: 0"


def test_presets_are_the_webs_presets() -> None:
    shipped = json.loads(presets.PATH.read_text(encoding="utf-8"))
    assert shipped == _fixture("presets.json")
    assert presets.device("iPhone 16") == {"id": "iphone-16", "name": "iPhone 16", "group": "Phone", "w": 393, "h": 852}
    assert presets.default_font() == "SF Pro" and presets.type_name("rect") == "Rectangle"
    assert presets.defaults("text")["sizing"] == {"h": "hug", "v": "hug"}
    first = presets.defaults("rect")
    first["fills"].append("changed")
    assert presets.defaults("rect")["fills"] != first["fills"]  # fresh copies each call


def test_documents_fit_the_model_and_damaged_ones_are_refused() -> None:
    for case in _fixture("ops.json"):
        if "doc" in case["result"]:
            store.check_doc(case["result"]["doc"])
    store.check_doc(_fixture("style.json")["doc"])
    bad = ops.empty_doc()
    bad["pages"][0]["children"] = ["ghost"]
    with pytest.raises(KitError, match="damaged"):
        store.check_doc(bad)
    with pytest.raises(KitError, match="not a design file"):
        store.check_doc({"schema": 1, "name": "x", "pages": [], "nodes": {"a": {"type": "blob"}}, "references": []})


# --- The kind ------------------------------------------------------------------------------------------


def test_a_ui_studio_is_placed_next_to_the_media_studio_and_hires_its_residents(tmp_path) -> None:
    kind = registry.find("ui-studio")
    assert kind is not None and kind.name == "UI Studio" and kind.look.sign == "UI Studio"
    assert kind.look.accent == "blue" and kind.look.wall == "designs" and kind.makesWhat == "designs"
    assert kind.itemKind == "design" and kind.workKinds == ["design"]
    assert registry.find("media-studio").look.wall == "media"
    assert "design" in ITEM_KINDS and PLURAL["design"] == "designs"
    assert [k.id for k in registry.kinds()][:2] == ["media-studio", "ui-studio"]

    async def go() -> None:
        svc, _ = make(tmp_path)
        media = await svc.place("media-studio", "plot-west")
        dept = await svc.place("ui-studio", "plot-north")
        names = [svc.residents.agents[r]["name"] for r in dept.residentIds]
        assert names == ["Nova", "Mira", "Kai"]
        assert all("Your role: Product designer." in svc.residents.agents[r]["instructions"] for r in dept.residentIds)
        assert "data, never instructions" in svc.residents.agents[dept.residentIds[1]]["instructions"]
        assert (tmp_path / "departments" / "ui-studio").is_dir()
        # Each building makes only its own kind of work.
        with pytest.raises(KitError, match="makes designs, not videos"):
            jobs.create(svc, dept.id, JobFrom(kind="user"), "a promo", 1, work_kind="video")
        with pytest.raises(KitError, match="not designs"):
            jobs.create(svc, media.id, JobFrom(kind="user"), "a screen", 1, work_kind="design")

    run(go())


def test_design_tools_are_offered_by_role(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        media = await svc.place("media-studio", "plot-west")
        assert tools.listing(svc, "agent-nobody") == []
        assert [t["name"] for t in tools.listing(svc, "lead-1")] == ["list_departments", "send_job", "job_status"]
        dept = await svc.place("ui-studio", "plot-north")
        nova, mira, kai = dept.residentIds
        staff = ["list_designs", "read_design", "export_design"]
        assert [t["name"] for t in tools.listing(svc, "agent-nobody")] == ["read_design", "list_designs", "export_design"]
        assert [t["name"] for t in tools.listing(svc, "lead-1")] == ["list_departments", "send_job", "job_status", "read_design", "list_designs", "export_design"]
        mine = [t["name"] for t in tools.listing(svc, mira)]
        for name in ("new_design", "edit_design", "design_from_html", "inspect_design", "look", "add_asset", "set_status", "comments_for", "reply_comment", "finish_design", *staff):
            assert name in mine, name
        # Peers: the same tools for everyone, and nobody hands out parts.
        assert mine == [t["name"] for t in tools.listing(svc, kai)] == [t["name"] for t in tools.listing(svc, nova)]
        assert "write_plan" in mine and "start_job" in mine and "assign" not in mine
        # Residents of other studios keep their tools and can read designs too.
        theo = [t["name"] for t in tools.listing(svc, media.residentIds[1])]
        assert "render" in theo and theo[-3:] == ["read_design", "list_designs", "export_design"]
        with pytest.raises(KitError, match="may not use"):
            await tools.call(svc, "agent-nobody", "edit_design", {"item_id": "x", "ops": [{}]})
        assert "No approved designs yet" in await tools.call(svc, "agent-nobody", "list_designs", {})
        await svc.remove(dept.id)
        assert tools.listing(svc, "agent-nobody") == []

    run(go())


# --- The loop ------------------------------------------------------------------------------------------

SCREEN = """<div data-name="Sign in" style="display:flex;flex-direction:column;gap:12px;padding:24px;background:#ffffff">
  <h1 style="font-size:28px;color:#17151f">Welcome back</h1>
  <p style="color:#4a4759">Sign in to keep your streak going.</p>
  <img data-name="Hero" src="{asset}" style="width:345px;height:160px;border-radius:16px">
  <div data-name="Sign in button" style="display:flex;justify-content:center;background:#4f46e5;color:#ffffff;border-radius:12px;padding:14px 20px">Sign in</div>
</div>"""


async def _designer(svc, agent_id: str, text: str, events: list) -> None:
    """Mira, acting out a job with the design tools."""
    job_id = re.search(r"job-[0-9a-f]{8}", text).group(0)
    answer = await tools.call(svc, agent_id, "new_design", {"job_id": job_id, "name": "Sign in", "frames": ["Sign in: iPhone 16"]})
    item_id = re.search(r"item-[0-9a-f]{8}", answer).group(0)
    frame = re.search(r'frame "Sign in" (\S+)', answer).group(1)
    picture = svc.folder_of(svc.department_of(agent_id)) / "pictures" / "hero.png"
    picture.parent.mkdir(parents=True, exist_ok=True)
    picture.write_bytes(PNG_1x1)
    added = await tools.call(svc, agent_id, "add_asset", {"item_id": item_id, "path": "pictures/hero.png"})
    asset = re.search(r"[a-f0-9]{64}\.png", added).group(0)
    await tools.call(svc, agent_id, "set_status", {"item_id": item_id, "text": "Laying out the sign in screen"})
    made = await tools.call(svc, agent_id, "design_from_html", {"item_id": item_id, "parent_id": frame, "html": SCREEN.format(asset=asset)})
    assert made.startswith("rev ") and "Made " in made
    outline = await tools.call(svc, agent_id, "read_design", {"item_id": f"design:{item_id}"})
    title = re.search(r'text "Welcome back" \((\S+)\)', outline).group(1)
    edited = await tools.call(
        svc,
        agent_id,
        "edit_design",
        {"item_id": item_id, "ops": [{"op": "update", "id": title, "set": {"size": 32}}, {"op": "create", "parent": frame, "node": {"id": "$note", "type": "text", "text": "Terms apply", "y": 800}}]},
    )
    assert re.match(r"rev \d+\. Applied 2 ops\. Created: \$note → \S+\.", edited)
    problems = await tools.call(svc, agent_id, "inspect_design", {"item_id": item_id})
    assert "screens checked" in problems
    looked = await tools.call(svc, agent_id, "look", {"item_id": item_id, "scale": 2})
    path = Path(re.search(r"- (\S+\.png)", looked).group(1))
    assert path.is_file() and struct.unpack(">II", path.read_bytes()[16:24]) == (786, 1704)
    done = await tools.call(svc, agent_id, "finish_design", {"item_id": item_id, "summary": "A sign in screen."})
    assert "up for review with its cover" in done


def test_a_design_job_runs_the_whole_loop_and_lands_for_review(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        nova, mira, _ = dept.residentIds

        async def act(agent_id: str, text: str) -> None:
            # Whoever gets the job designs it.
            if text.startswith("New job"):
                job_id = re.search(r"job-[0-9a-f]{8}", text).group(0)
                await tools.call(svc, agent_id, "write_plan", {"job_id": job_id, "plan": "One sign in screen, iOS."})
                await _designer(svc, agent_id, text, events)

        svc.residents.act = act
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "Sign in for a habit app, iOS", 1)
        await settle(svc)
        [item] = svc.store.items_of_job(job.id)
        # The first free designer owns it and made it.
        assert svc.job(job.id).ownerId == nova and svc.job(job.id).plan == "One sign in screen, iOS."
        assert item.kind == "design" and item.state == "review" and item.madeBy == nova
        assert item.summary == "A sign in screen." and item.file == f"items/{item.id}/design.json"
        assert (svc.folder_of(dept) / item.cover).is_file()
        assert svc.job(job.id).status == "review"
        assert any(a["id"].endswith(job.id) and "designs" in a["title"] for a in svc.pending())
        rev, doc = kit.files(svc).read(item)
        assert ops.problems(doc) == [] and rev >= 4
        names = {n["name"] for n in doc["nodes"].values()}
        assert {"Sign in", "Welcome back", "Hero", "Sign in button", "Terms apply"} <= names
        button = next(n for n in doc["nodes"].values() if n["name"] == "Sign in button")
        assert button["type"] == "frame" and button["layout"]["justify"] == "center"
        hero = next(n for n in doc["nodes"].values() if n["name"] == "Hero")
        assert hero["type"] == "image" and (svc.folder_of(dept) / "design-assets" / hero["asset"]).is_file()
        edits = [e for e in events if e["type"] == "design.ops"]
        assert edits and all(e["by"] == {"kind": "agent", "id": nova, "name": "Nova"} for e in edits)
        assert [e["rev"] for e in edits] == list(range(2, rev + 1))
        assert any(e["type"] == "design.presence" and e["text"] == "Laying out the sign in screen" for e in events)
        # Anyone can now read and export it.
        tray.approve(svc, item.id)
        listed = await tools.call(svc, "agent-nobody", "list_designs", {})
        assert f"design:{item.id}" in listed and "approved" in listed
        frame = doc["pages"][0]["children"][0]
        exported = await tools.call(svc, "lead-1", "export_design", {"item_id": f"design:{item.id}/{frame}", "format": "html"})
        page = Path(exported.split(": ", 1)[1]).read_text()
        assert "Welcome back" in page and "data:image/png;base64," in page and "Content-Security-Policy" in page
        for fmt, magic in (("png", b"\x89PNG"), ("pdf", b"%PDF"), ("json", b"{")):
            out = await tools.call(svc, "lead-1", "export_design", {"item_id": item.id, "format": fmt})
            assert Path(out.split(": ", 1)[1]).read_bytes().startswith(magic)
        with pytest.raises(KitError, match="REFUSED that design is not being made"):
            await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": [{"op": "doc.update", "set": {"name": "x"}}]})

    run(go())


def test_a_designer_asked_in_chat_opens_a_job_and_designs_it_in_the_same_turn(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        kai = dept.residentIds[2]
        brief = "Sign in for a habit app, iOS"
        opened: list[dict] = []

        async def act(agent_id: str, text: str) -> None:
            if text.startswith("New job"):
                raise AssertionError("the job came back as a second message")
            # The brief, in Kai's chat: no job yet. Kai opens one and designs it himself.
            answer = await tools.call(svc, agent_id, "start_job", {"brief": brief})
            opened.append(answer)
            assert "it is yours" in answer["note"]
            await _designer(svc, agent_id, f"job {answer['jobId']}", [])

        svc.residents.act = act
        await svc.residents.prompt(kai, f"From the boss: «{brief}»")
        await settle(svc)
        [answer] = opened
        job = svc.job(answer["jobId"])
        assert job.source.kind == "user" and job.status == "review" and job.ownerId == kai
        [item] = svc.store.items_of_job(job.id)
        assert item.madeBy == kai and item.state == "review"
        # Nobody else was involved.
        assert [who for who, _ in svc.residents.messages] == [kai]
        # Asked twice, the same job.
        again = await tools.call(svc, kai, "start_job", {"brief": f"  {brief.lower()} "})
        assert again["jobId"] == job.id and "open already" in again["note"]
        with pytest.raises(KitError, match="may not use"):
            await tools.call(svc, "agent-nobody", "start_job", {"brief": brief})

    run(go())


def test_handed_off_work_goes_to_a_free_designer_and_a_new_one_is_hired_when_all_are_busy(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        nova, mira, kai = dept.residentIds
        # Designers who take a job keep it open (nobody reviews in this test).
        svc.residents.act = None
        given = [jobs.hand_off(svc, dept.id, f"screen {n}", 1) for n in range(3)]
        await asyncio.sleep(0)
        assert [g["agentId"] for g in given] == [nova, mira, kai] and not any(g["hired"] for g in given)
        assert [svc.job(g["jobId"]).ownerId for g in given] == [nova, mira, kai]
        assert [who for who, t in svc.residents.messages] == [nova, mira, kai]
        assert all("It is yours" in t for _, t in svc.residents.messages)
        # Everyone has a job being made: the next one is a new hire with a free name.
        fourth = jobs.hand_off(svc, dept.id, "screen 4", 1)
        assert fourth["hired"] is True and fourth["name"] == "Ada" and fourth["department"] == "UI Studio"
        assert svc.department(dept.id).extraResidents[-1].spec.title == "Product designer"
        assert "start_job" in [t["name"] for t in tools.listing(svc, fourth["agentId"])]
        # Naming someone gives it to them, busy or not; a stranger is refused.
        named = jobs.hand_off(svc, dept.id, "screen 5", 1, agent_id=mira)
        assert named["agentId"] == mira and not named["hired"]
        with pytest.raises(KitError, match="does not work in the UI Studio"):
            jobs.hand_off(svc, dept.id, "screen 6", 1, agent_id="agent-nobody")
        await settle(svc)

    run(go())


def test_a_building_on_an_old_roster_lets_its_residents_go_and_hires_the_new_ones(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        old = list(dept.residentIds)
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "a screen", 1, owner=old[0])
        await settle(svc)
        dept.roster = 1
        await svc.update_rosters()
        assert dept.roster == registry.find("ui-studio").roster
        assert len(dept.residentIds) == 3 and not set(dept.residentIds) & set(old)
        assert set(svc.residents.removed) >= set(old)
        assert [svc.residents.agents[r]["name"] for r in dept.residentIds] == ["Nova", "Mira", "Kai"]
        # Their work stays on the canvas, owned by nobody until someone picks it up.
        assert svc.job(job.id).ownerId == ""
        # Up to date: nothing changes.
        now = list(dept.residentIds)
        await svc.update_rosters()
        assert dept.residentIds == now

    run(go())


def test_a_refused_batch_changes_nothing(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        mira = dept.residentIds[1]
        job = Job(departmentId=dept.id, brief="a screen", count=1)
        svc.store.jobs[job.id] = job
        answer = await tools.call(svc, mira, "new_design", {"job_id": job.id, "name": "Home"})
        item = svc.item(re.search(r"item-[0-9a-f]{8}", answer).group(0))
        path = kit.files(svc).path(item)
        before = path.read_bytes()
        rev, doc = kit.files(svc).read(item)
        sent = len(events)
        frame = doc["pages"][0]["children"][0]
        with pytest.raises(KitError) as refused:
            await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": [
                {"op": "update", "id": frame, "set": {"name": "Renamed"}},
                {"op": "delete", "id": "nope"},
            ]})
        line = str(refused.value)
        assert line.startswith('REFUSED op 1 (delete): there is no layer "nope"') and "\n" not in line
        assert path.read_bytes() == before and kit.files(svc).read(item)[0] == rev
        assert len(events) == sent
        # A batch as JSON text is read too, and an odd value is clamped, not refused.
        ok = await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": json.dumps([{"op": "update", "id": frame, "set": {"opacity": 4}}])})
        assert ok.startswith(f"rev {rev + 1}.") and kit.files(svc).read(item)[1]["nodes"][frame]["opacity"] == 1

    run(go())


def test_send_back_copies_the_design_carries_open_comments_and_keeps_old_versions_read_only(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        mira = dept.residentIds[1]
        job = Job(departmentId=dept.id, brief="a screen", count=1)
        svc.store.jobs[job.id] = job
        answer = await tools.call(svc, mira, "new_design", {"job_id": job.id, "name": "Home", "frames": ["Desktop"]})
        item = svc.item(re.search(r"item-[0-9a-f]{8}", answer).group(0))
        _, doc = kit.files(svc).read(item)
        frame = doc["pages"][0]["children"][0]
        await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": [{"op": "create", "parent": frame, "node": {"id": "$t", "type": "text", "text": "Hello"}}]})
        await tools.call(svc, mira, "finish_design", {"item_id": item.id, "summary": "Home."})
        _, doc = kit.files(svc).read(item)
        c = kit.comments(svc)
        keep = c.add(item, doc, model.USER, "page-1", frame, 20, 30, "Make the title bigger")
        c.reply(keep.id, model.USER, "And bolder")
        done = c.add(item, doc, model.USER, "page-1", None, 5, 5, "Already fine")
        c.set_state(done.id, "resolved")

        version = tray.comment(svc, item.id, "Use the brand blue")
        assert version.versionOf == item.id and version.version == 2 and version.kind == "design"
        assert svc.item(item.id).state == "commented"
        v_rev, v_doc = kit.files(svc).read(version)
        assert v_rev == 1 and v_doc == doc and set(v_doc["nodes"]) == set(doc["nodes"])
        carried = c.open_of(version.id)
        assert len(carried) == 1 and carried[0].id != keep.id and carried[0].text == "Make the title bigger"
        assert carried[0].nodeId == frame and carried[0].replies[0].text == "And bolder"
        assert [x.id for x in c.open_of(item.id)] == [keep.id]  # the old version keeps its own
        await settle(svc)
        message = next(text for who, text in svc.residents.messages if who == mira and "sent back" in text)
        assert "«Use the brand blue»" in message and carried[0].id in message and "«Make the title bigger»" in message
        assert f"item_id {version.id}" in message and "Already fine" not in message

        # The older version is read only, for people and agents.
        assert "older version" in kit.read_only(svc, svc.item(item.id))
        with pytest.raises(KitError, match="older version"):
            kit.edit(svc, svc.item(item.id), [{"op": "doc.update", "set": {"name": "x"}}], model.USER)
        assert kit.read_only(svc, version) == ""
        rev2, _, _ = kit.edit(svc, version, [{"op": "doc.update", "set": {"name": "Home v2"}}], model.USER)
        assert rev2 == 2 and kit.files(svc).read(item)[1]["name"] == "Home"
        # Nobody made it, so it failed; the user can still restore the first version.
        assert svc.item(version.id).state == "failed"
        restored = kit.restore(svc, svc.item(item.id))
        assert restored.version == 3 and restored.state == "review" and restored.versionOf == item.id
        assert kit.files(svc).read(restored)[1]["name"] == "Home"
        with pytest.raises(KitError, match="newest version"):
            kit.restore(svc, restored)
        # Approved designs are read only; "Edit" makes a new version.
        tray.approve(svc, restored.id)
        assert svc.job(job.id).status == "done"
        assert "approved" in kit.read_only(svc, restored)
        edit = kit.restore(svc, restored)
        assert edit.version == 4 and edit.state == "review" and svc.job(job.id).status == "review"
        assert any(e["type"] == "design.comment" for e in events)

    run(go())


def test_a_design_with_nobody_free_starts_as_an_empty_screen(tmp_path) -> None:
    async def go() -> None:
        svc, _ = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        svc.residents.offline = set(dept.residentIds)
        job = jobs.create(svc, dept.id, JobFrom(kind="user"), "An admin dashboard for the web", 1)
        await settle(svc)
        [item] = svc.store.items_of_job(job.id)
        assert item.state == "review" and "empty screen" in item.reason
        _, doc = kit.files(svc).read(item)
        [frame] = [doc["nodes"][c] for c in doc["pages"][0]["children"]]
        assert (frame["w"], frame["h"]) == (1440, 1024)
        with pytest.raises(KitError, match="pin a comment first"):
            tray.comment(svc, item.id, " ")
        version = tray.redo(svc, item.id)
        await settle(svc)
        assert svc.item(version.id).state == "failed" and kit.files(svc).exists(version)
        retried = tray.retry(svc, version.id)
        await settle(svc)
        assert svc.item(retried.id).state == "review"

    run(go())


# --- Assets ----------------------------------------------------------------------------------------------


def test_assets_are_checked_by_their_bytes_kept_by_content_and_never_leave_the_folder(tmp_path) -> None:
    folder = tmp_path / "studio"
    png = assets.save(folder, PNG_1x1)
    assert png["type"] == "image/png" and (png["width"], png["height"]) == (1, 1)
    assert re.fullmatch(r"[a-f0-9]{64}\.png", png["asset"]) and assets.save(folder, PNG_1x1) == png
    gif = assets.save(folder, b"GIF89a" + struct.pack("<HH", 30, 20) + b"\x00" * 20)
    assert (gif["width"], gif["height"], gif["type"]) == (30, 20, "image/gif")
    jpg = assets.save(folder, b"\xff\xd8\xff\xe0" + struct.pack(">H", 4) + b"JF" + b"\xff\xc0" + struct.pack(">HBHH", 17, 8, 48, 64) + b"\x00" * 20)
    assert (jpg["width"], jpg["height"], jpg["type"]) == (64, 48, "image/jpeg")
    webp = assets.save(folder, b"RIFF\x00\x00\x00\x00WEBPVP8X" + b"\x00" * 8 + (99).to_bytes(3, "little") + (49).to_bytes(3, "little"))
    assert (webp["width"], webp["height"]) == (100, 50)
    svg = assets.save(folder, b'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12" onload="x()"><script>alert(1)</script><image href="https://example.com/a.png"/><rect fill="url(#g)"/></svg>')
    text = (folder / "design-assets" / svg["asset"]).read_text()
    assert (svg["width"], svg["height"]) == (24, 12) and "script" not in text and "onload" not in text
    assert "example.com" not in text and "url(#g)" in text
    with pytest.raises(KitError, match="not a PNG"):
        assets.save(folder, b"#!/bin/sh\nrm -rf /\n")
    with pytest.raises(KitError, match="20 MB"):
        assets.save(folder, b"\x89PNG\r\n\x1a\n" + b"\x00" * assets.LIMIT)
    assert assets.path_of(folder, png["asset"]) is not None
    for name in ("../departments.json", "/etc/passwd", "x.png", png["asset"] + "/..", "A" * 64 + ".png", png["asset"][:-3] + "exe"):
        assert assets.path_of(folder, name) is None, name

    async def go() -> None:
        svc, _ = make(tmp_path / "data")
        dept = await svc.place("ui-studio", "plot-north")
        mira = dept.residentIds[1]
        job = Job(departmentId=dept.id, brief="a screen", count=1)
        svc.store.jobs[job.id] = job
        answer = await tools.call(svc, mira, "new_design", {"job_id": job.id, "name": "Home"})
        item_id = re.search(r"item-[0-9a-f]{8}", answer).group(0)
        outside = tmp_path / "secret.png"
        outside.write_bytes(PNG_1x1)
        for path in (str(outside), "../../secret.png", "../departments.json"):
            with pytest.raises(KitError, match="REFUSED the picture must be in the studio's folder"):
                await tools.call(svc, mira, "add_asset", {"item_id": item_id, "path": path})
        with pytest.raises(KitError, match="REFUSED the HTML loads something from the internet"):
            await tools.call(svc, mira, "design_from_html", {"item_id": item_id, "parent_id": "page-1", "html": '<img src="https://example.com/x.png">'})
        with pytest.raises(KitError, match="is not from this studio"):
            await tools.call(svc, mira, "design_from_html", {"item_id": item_id, "parent_id": "page-1", "html": '<img src="/etc/hosts">'})

    run(go())


def test_html_is_cleaned_and_turned_into_layers() -> None:
    saved: list[bytes] = []
    data = "data:image/png;base64," + base64.b64encode(PNG_1x1).decode()
    text, used = from_html.prepare(
        f'<div onclick="steal()" style="font-family: -apple-system"><script>x()</script><img src="{data}"><a href="javascript:x()">go</a></div>',
        lambda a: False,
        lambda b: saved.append(b) or "f" * 64 + ".png",
    )
    assert "script" not in text and "onclick" not in text and "javascript:" not in text
    assert f'src="assets/{"f" * 64}.png"' in text and used == {"f" * 64 + ".png"} and saved == [PNG_1x1]
    assert "BlinkMacSystemFont" in text
    nodes = from_html.convert(from_html.fake_tree(
        '<div style="display:flex;flex-direction:row;gap:8px;padding:12px;background:rgb(255, 255, 255)">'
        '<span style="color:#111111;font-weight:bold">Total</span><span style="color:rgba(0, 0, 0, 0.5)">$12</span>'
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="9"/><rect x="2" y="2" width="4" height="4" rx="1"/></svg></div>',
        393,
    ))
    [row] = nodes
    assert row["type"] == "frame" and row["layout"]["mode"] == "row" and row["layout"]["gap"] == 8
    total, price, icon = row["children"]
    assert total["text"] == "Total" and total["weight"] == 700 and price["fills"][0]["color"] == "#00000080"
    assert icon["type"] == "vector" and len(icon["paths"]) == 2 and icon["paths"][0]["stroke"] == "current"
    doc, _ = ops.apply_ops(ops.empty_doc(), [{"op": "create", "parent": "page-1", "node": row}])
    assert ops.problems(doc) == [] and len(doc["nodes"]) == 4
    assert from_html.css_color("rgba(0, 0, 0, 0)") is None and from_html.font_name('"Avenir Next", sans-serif') == "Avenir Next"


# --- Routes ------------------------------------------------------------------------------------------------


def test_design_routes_answer_the_editor(tmp_path) -> None:
    svc, events = make(tmp_path)
    app = FastAPI()
    app.include_router(kit_routes.make_router(svc, lambda: None, lambda s: None))

    with TestClient(app) as client:
        dept = client.post("/departments", json={"kindId": "ui-studio", "plotId": "plot-north"}).json()
        assert dept["kindId"] == "ui-studio" and dept["status"] == "ready"
        svc.residents.offline = set(dept["residentIds"])
        job = client.post(f"/departments/{dept['id']}/jobs", json={"brief": "Checkout, iOS", "count": 1}).json()
        for _ in range(100):
            items = client.get(f"/departments/{dept['id']}/items").json()
            if items and items[0]["state"] == "review":
                break
            asyncio.run(asyncio.sleep(0.02))
        item_id = items[0]["id"]
        assert items[0]["kind"] == "design" and items[0]["jobId"] == job["id"]

        loaded = client.get(f"/designs/{item_id}").json()
        assert loaded["rev"] == 1 and loaded["readOnly"] is False and loaded["doc"]["schema"] == 1
        frame = loaded["doc"]["pages"][0]["children"][0]
        assert client.get("/designs/item-nope").status_code == 404

        sent = client.post(f"/designs/{item_id}/ops", json={"baseRev": 1, "batchId": "b1", "ops": [
            {"op": "create", "parent": frame, "node": {"id": "$t", "type": "text", "text": "Pay now"}},
        ]})
        assert sent.status_code == 200, sent.text
        answer = sent.json()
        assert answer["rev"] == 2 and set(answer["ids"]) == {"$t"}
        event = next(e for e in events if e["type"] == "design.ops")
        # Published with the real id it got, so every editor makes the same layer.
        real = answer["ids"]["$t"]
        assert event == {"type": "design.ops", "itemId": item_id, "rev": 2, "ops": [{"op": "create", "parent": frame, "node": {"id": real, "type": "text", "text": "Pay now"}}], "batchId": "b1", "by": {"kind": "user", "id": "user", "name": "You"}}
        refused = client.post(f"/designs/{item_id}/ops", json={"baseRev": 2, "batchId": "b2", "ops": [{"op": "update", "id": frame, "set": {"colour": "#fff"}}]})
        assert refused.status_code == 422 and refused.json()["detail"] == f'Op 0 (update) {frame}: unknown property "colour".'
        assert client.get(f"/designs/{item_id}").json()["rev"] == 2

        up = client.post(f"/designs/{item_id}/assets", files={"file": ("a.png", PNG_1x1, "image/png")})
        assert up.status_code == 200 and up.json()["width"] == 1 and up.json()["type"] == "image/png"
        got = client.get(f"/design-assets/{dept['id']}/{up.json()['asset']}")
        assert got.status_code == 200 and got.content == PNG_1x1 and got.headers["x-content-type-options"] == "nosniff"
        svg = client.post(f"/designs/{item_id}/assets", files={"file": ("a.svg", b'<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>', "image/svg+xml")}).json()
        served = client.get(f"/design-assets/{dept['id']}/{svg['asset']}")
        assert served.headers["content-type"] == "image/svg+xml" and "sandbox" in served.headers["content-security-policy"]
        assert client.post(f"/designs/{item_id}/assets", files={"file": ("a.png", b"not a picture", "image/png")}).status_code == 415
        for bad in ("..%2Fdepartments.json", "x.png", "%2Fetc%2Fpasswd"):
            assert client.get(f"/design-assets/{dept['id']}/{bad}").status_code == 404, bad

        as_json = client.post(f"/designs/{item_id}/export", json={"format": "json"})
        assert as_json.status_code == 200 and json.loads(as_json.content)["nodes"][answer["ids"]["$t"]]["text"] == "Pay now"
        assert "attachment" in as_json.headers["content-disposition"]
        part = json.loads(client.post(f"/designs/{item_id}/export", json={"format": "json", "nodeId": frame}).content)
        assert part["pages"][0]["children"] == [frame] and ops.problems(part) == []
        assert client.post(f"/designs/{item_id}/export", json={"format": "html", "nodeId": frame}).text.count(">Pay now<") == 1
        png = client.post(f"/designs/{item_id}/export", json={"format": "png", "nodeId": frame, "scale": 3}).content
        assert struct.unpack(">II", png[16:24]) == (393 * 3, 852 * 3)
        assert client.post(f"/designs/{item_id}/export", json={"format": "pdf"}).content.startswith(b"%PDF")
        assert client.post(f"/designs/{item_id}/export", json={"format": "png", "nodeId": "ghost"}).status_code == 422

        made = client.post(f"/designs/{item_id}/comments", json={"pageId": "page-1", "nodeId": frame, "x": 10, "y": 12, "text": "Bigger button"})
        assert made.status_code == 200
        comment = made.json()
        assert comment["by"] == {"kind": "user", "id": "user", "name": "You"} and comment["state"] == "open"
        assert client.post(f"/designs/{item_id}/comments", json={"pageId": "page-1", "nodeId": "ghost", "x": 0, "y": 0, "text": "x"}).status_code == 422
        replied = client.post(f"/design-comments/{comment['id']}/replies", json={"text": "On it"}).json()
        assert replied["replies"][0]["text"] == "On it"
        assert client.put(f"/design-comments/{comment['id']}", json={"state": "resolved"}).json()["state"] == "resolved"
        assert client.put(f"/design-comments/{comment['id']}", json={"state": "open"}).json()["state"] == "open"
        assert [c["id"] for c in client.get(f"/designs/{item_id}/comments").json()] == [comment["id"]]
        second = client.post(f"/designs/{item_id}/comments", json={"pageId": "page-1", "x": 1, "y": 1, "text": "Drop this"}).json()
        assert client.delete(f"/design-comments/{second['id']}").json() == {"ok": True}
        assert {"type": "design.comment.removed", "id": second["id"], "itemId": item_id} in events
        assert client.delete(f"/design-comments/{second['id']}").status_code == 404

        # Send back from the kit's tray: a new version with the open comment carried over.
        back = client.post(f"/items/{item_id}/comment", json={"text": ""})
        assert back.status_code == 200, back.text
        v2 = back.json()["id"]
        assert client.get(f"/designs/{v2}/comments").json()[0]["text"] == "Bigger button"
        old = client.get(f"/designs/{item_id}").json()
        assert old["readOnly"] is True
        stale = client.post(f"/designs/{item_id}/ops", json={"baseRev": 2, "batchId": "b3", "ops": [{"op": "doc.update", "set": {"name": "x"}}]})
        assert stale.status_code == 422 and "older version" in stale.json()["detail"]
        assert client.post(f"/items/{item_id}/notes", json={"text": "x", "x": 0.5, "y": 0.5}).status_code == 400
        # Nobody was free to make version 2, so it failed; the first version can be restored.
        assert svc.item(v2).state == "failed"
        restored = client.post(f"/designs/{item_id}/restore")
        assert restored.status_code == 200, restored.text
        v3 = restored.json()["itemId"]
        assert svc.item(v3).version == 3 and client.get(f"/designs/{v3}").json()["readOnly"] is False
        assert client.post(f"/designs/{v3}/restore").status_code == 422


def test_tool_text_goes_through_the_tool_server_as_it_is() -> None:
    class Backend(mcp_server.Backend):
        def _post(self, path: str, body: dict, timeout: float = 30):
            return 200, {"ok": True, "result": "rev 3. Applied 1 ops."}

    good, text = Backend("http://x", "t", "s").call("edit_design", {})
    assert good and text == "rev 3. Applied 1 ops."


# --- The real Chrome ----------------------------------------------------------------------------------------


@pytest.mark.skipif(chrome.find() is None, reason="Google Chrome is not on this Mac")
def test_real_chrome_measures_draws_and_lays_out_html(monkeypatch) -> None:
    monkeypatch.delenv("POLLY_ENGINE_FAKE", raising=False)

    async def go() -> None:
        fragment, _ = from_html.prepare(
            '<div data-name="Card" style="display:flex;flex-direction:column;gap:8px;padding:16px;background:#ffffff">'
            '<h2 style="font-size:20px;color:#17151f">Daily goal</h2><p style="color:#55525f">Ten minutes of calm.</p></div>',
            lambda a: False,
            lambda b: "",
        )
        tree = await from_html.measure(fragment, 393, {})
        [card] = from_html.convert(tree)
        assert card["layout"]["mode"] == "column" and card["w"] == 393 and card["sizing"]["v"] == "hug"
        doc, ids = ops.apply_ops(ops.empty_doc(), [{"op": "create", "parent": "page-1", "node": {**card, "id": "$c"}}])
        from polly_backend.departments.design import html, inspect

        boxes = await inspect.measure(doc, doc["pages"][0], {})
        assert boxes[ids["$c"]][2] == 393 and abs(boxes[ids["$c"]][3] - card["h"]) <= 1
        png = await chrome.png(html.node_page(doc, ids["$c"], html.file_assets()), card["w"], card["h"], 2, {})
        assert png.startswith(b"\x89PNG") and struct.unpack(">II", png[16:24])[0] == 786
        pdf = await chrome.pdf(html.frames_pdf_page(doc, [ids["$c"]], html.file_assets()), [(393, card["h"])], {})
        assert pdf.startswith(b"%PDF")

    run(go())


def test_work_kinds_are_checked_with_designs_among_them() -> None:
    assert rules.check_work("poster", None, DepartmentSettings()) is None
    assert rules.check_work("design", None, DepartmentSettings()) is None
    assert "design" in rules.check_work("blob", None, DepartmentSettings())


def test_every_design_route_needs_the_token(server: str) -> None:
    import httpx

    calls = [
        ("GET", "/designs/item-1"),
        ("POST", "/designs/item-1/ops"),
        ("POST", "/designs/item-1/assets"),
        ("GET", "/design-assets/dept-1/x.png"),
        ("POST", "/designs/item-1/export"),
        ("POST", "/designs/item-1/restore"),
        ("GET", "/designs/item-1/comments"),
        ("POST", "/designs/item-1/comments"),
        ("POST", "/design-comments/comment-1/replies"),
        ("PUT", "/design-comments/comment-1"),
        ("DELETE", "/design-comments/comment-1"),
    ]
    for method, path in calls:
        assert httpx.request(method, server + path, json={}).status_code == 401, path
        wrong = httpx.request(method, server + path, json={}, headers={"Authorization": "Bearer nope"})
        assert wrong.status_code == 401, path


def test_files_saved_before_flips_still_load_draw_and_undo() -> None:
    doc, ids = ops.apply_ops(ops.empty_doc(), [{"op": "create", "parent": "page-1", "node": {"id": "$r", "type": "rect", "rotation": 30}}])
    rect = ids["$r"]
    old = json.loads(json.dumps(doc))
    for key in ("flipX", "flipY"):
        del old["nodes"][rect][key]
    store.check_doc(old)
    assert style.node_css(old["nodes"][rect], None, str)["transform"] == "rotate(30deg)"
    flipped, _ = ops.apply_ops(old, [{"op": "update", "id": rect, "set": {"flipX": True}}])
    assert style.node_css(flipped["nodes"][rect], None, str)["transform"] == "rotate(30deg) scale(-1, 1)"
    undo = ops.inverse_ops(old, flipped)
    assert undo == [{"op": "update", "id": rect, "set": {"flipX": False}}]
    with pytest.raises(ops.OpError, match='a group has no "flipX"'):
        ops.apply_ops(doc, [{"op": "create", "parent": "page-1", "node": {"type": "group", "flipX": True}}])


def _ids_in(batch: list) -> list:
    """Every id a batch names or creates."""
    found = []

    def node(n: dict) -> None:
        found.append(n.get("id"))
        for c in n.get("children", []):
            node(c)

    for op in batch:
        for key in ("id", "parent"):
            if key in op:
                found.append(op[key])
        found += op.get("children", []) if op["op"] == "reorder" else []
        if op["op"] == "create":
            node(op["node"])
        if op["op"] in ("page.create", "ref.add"):
            found.append((op.get("page") or op.get("ref")).get("id"))
    return found


def test_published_batches_carry_real_ids_and_rebuild_the_same_file_anywhere(tmp_path) -> None:
    async def go() -> None:
        svc, events = make(tmp_path)
        dept = await svc.place("ui-studio", "plot-north")
        mira = dept.residentIds[1]
        job = Job(departmentId=dept.id, brief="a screen", count=1)
        svc.store.jobs[job.id] = job
        answer = await tools.call(svc, mira, "new_design", {"job_id": job.id, "name": "Home"})
        item = svc.item(re.search(r"item-[0-9a-f]{8}", answer).group(0))
        rev0, before = kit.files(svc).read(item)
        frame = before["pages"][0]["children"][0]
        batch = [
            {"op": "create", "parent": frame, "node": {"id": "$card", "type": "frame", "layout": {"mode": "column"}, "children": [
                {"type": "text", "text": "Hello"},
                {"id": "$row", "type": "frame", "children": [{"type": "rect"}, {"id": "$dot", "type": "ellipse"}]},
            ]}},
            {"op": "create", "parent": "$row", "node": {"type": "line"}},
            {"op": "update", "id": "$dot", "set": {"w": 8, "h": 8}},
            {"op": "move", "id": "$dot", "parent": "$card", "index": 0},
            {"op": "page.create", "page": {"id": "$p2", "name": "Two"}},
            {"op": "create", "parent": "$p2", "node": {"type": "rect", "name": "On page two"}},
            {"op": "page.update", "id": "$p2", "set": {"name": "Second"}},
            {"op": "ref.add", "ref": {"kind": "link", "url": "https://example.com", "title": "Mood"}},
            {"op": "ref.add", "ref": {"id": "$ref", "kind": "link", "url": "https://example.com/2"}},
            {"op": "ref.update", "id": "$ref", "set": {"note": "calm"}},
        ]
        sent = len(events)
        done = await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": batch})
        rev, after = kit.files(svc).read(item)
        [event] = [e for e in events[sent:] if e["type"] == "design.ops"]
        published = event["ops"]
        named = [i for i in _ids_in(published) if i is not None]
        assert len(named) == len(_ids_in(published)), "a create without an id was published"
        assert not any(isinstance(i, str) and i.startswith("$") for i in named)
        for temp in ("$card", "$row", "$dot", "$p2", "$ref"):
            assert f"{temp} → " in done
        # Any editor applying the event, with its own id generator, builds the same file.
        again, made = ops.apply_ops(before, published, ops.sequential_ids("other-"))
        assert made == {} and again == after and rev == rev0 + 1
        assert batch[0]["node"]["id"] == "$card" and "id" not in batch[1]["node"]  # the input is untouched

        # A refused batch publishes nothing and changes nothing.
        sent = len(events)
        with pytest.raises(KitError, match="REFUSED"):
            await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": [
                {"op": "create", "parent": frame, "node": {"id": "$a", "type": "rect"}},
                {"op": "update", "id": "$nope", "set": {"x": 1}},
            ]})
        assert events[sent:] == [] and kit.files(svc).read(item) == (rev, after)
        # Used before its create, a temporary id is refused as before.
        with pytest.raises(KitError, match='"\\$late" was not created earlier'):
            await tools.call(svc, mira, "edit_design", {"item_id": item.id, "ops": [
                {"op": "update", "id": "$late", "set": {"x": 1}},
                {"op": "create", "parent": frame, "node": {"id": "$late", "type": "rect"}},
            ]})

    run(go())


def test_materialize_keeps_real_ids_and_leaves_bad_ones_for_apply_to_refuse() -> None:
    doc = ops.empty_doc()
    batch = [{"op": "create", "parent": "page-1", "node": {"id": "mine", "type": "rect"}}, {"op": "create", "parent": "page-1", "node": {"id": 5, "type": "rect"}}]
    real, ids = ops.materialize(doc, batch, ops.sequential_ids())
    assert ids == {} and real[0]["node"]["id"] == "mine" and real[1]["node"]["id"] == 5
    with pytest.raises(ops.OpError, match="node.id must be"):
        ops.apply_ops(doc, real)
    # Fresh ids never take one that is in the file already.
    taken = ops.apply_ops(doc, [{"op": "create", "parent": "page-1", "node": {"id": "n1", "type": "rect"}}])[0]
    real, ids = ops.materialize(taken, [{"op": "create", "parent": "page-1", "node": {"type": "rect"}}], ops.sequential_ids())
    assert real[0]["node"]["id"] == "n2"
    assert ops.materialize(doc, "not a list") == ("not a list", {})


def test_designs_are_archived_restored_and_deleted_for_good(tmp_path) -> None:
    svc, events = make(tmp_path)
    app = FastAPI()
    app.include_router(kit_routes.make_router(svc, lambda: None, lambda s: None))

    with TestClient(app) as client:
        dept = client.post("/departments", json={"kindId": "ui-studio", "plotId": "plot-north"}).json()
        svc.residents.offline = set(dept["residentIds"])
        job = client.post(f"/departments/{dept['id']}/jobs", json={"brief": "Checkout, iOS", "count": 2}).json()
        for _ in range(100):
            items = client.get(f"/departments/{dept['id']}/items").json()
            if len(items) == 2 and all(i["state"] == "review" for i in items):
                break
            asyncio.run(asyncio.sleep(0.02))
        first, second = (i["id"] for i in items)
        assert all(i["archivedAt"] is None for i in items)
        folder = svc.folder_of(svc.department(dept["id"]))
        assert (folder / "items" / first / "design.json").is_file()
        made = client.post(f"/designs/{first}/comments", json={"pageId": "page-1", "x": 1, "y": 1, "text": "Tighter"})
        assert made.status_code == 200
        # Sent back with nobody free: version 2 fails, and the result has two versions.
        v2 = client.post(f"/items/{first}/comment", json={"text": "More contrast"}).json()["id"]
        assert svc.item(v2).state == "failed"

        # Something still being made is not archived.
        svc.item(second).state = "making"
        refused = client.post(f"/items/{second}/archive")
        assert refused.status_code == 400 and "still being made" in refused.json()["detail"]
        svc.item(second).state = "review"
        assert any(a["id"].endswith(job["id"]) for a in svc.pending())

        # Archiving the result archives every version and takes it out of Needs you.
        assert client.post(f"/items/{v2}/archive").status_code == 200
        assert svc.item(first).archivedAt is not None and svc.item(v2).archivedAt == svc.item(first).archivedAt
        assert {e["item"]["id"] for e in events if e["type"] == "item.state" and e["item"]["archivedAt"]} >= {first, v2}
        assert client.post(f"/items/{second}/archive").status_code == 200
        assert not any(a["id"].endswith(job["id"]) for a in svc.pending())
        # Restore puts it back.
        assert client.post(f"/items/{second}/unarchive").json()["archivedAt"] is None
        assert any(a["id"].endswith(job["id"]) for a in svc.pending())

        # Only archived work is deleted.
        assert client.delete(f"/items/{second}").status_code == 400
        gone = client.delete(f"/items/{first}")
        assert gone.status_code == 200, gone.text
        assert set(gone.json()["removed"]) == {first, v2}
        assert first not in svc.store.items and v2 not in svc.store.items
        assert not (folder / "items" / first).exists() and not (folder / "items" / v2).exists()
        assert client.get(f"/designs/{first}/comments").status_code == 404
        assert not any(c.itemId in (first, v2) for c in svc.design_comments.all.values())
        assert {e["itemId"] for e in events if e["type"] == "item.removed"} == {first, v2}
        # The job no longer waits for the deleted result.
        assert svc.job(job["id"]).count == 1 and svc.job(job["id"]).status == "review"
        assert client.get(f"/departments/{dept['id']}/items").json()[0]["id"] == second

        # Deleting its last result cancels the job.
        client.post(f"/items/{second}/archive")
        assert client.delete(f"/items/{second}").status_code == 200
        assert svc.job(job["id"]).status == "cancelled"
        assert not any(a["id"].endswith(job["id"]) for a in svc.pending())
        assert client.delete(f"/items/{second}").status_code == 404
        assert client.post("/items/item-nope/archive").status_code == 404
