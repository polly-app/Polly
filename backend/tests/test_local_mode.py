"""Private Intelligence: the switch and its rules, setup, Repair and delete, downloads (resume and
hashes, on a mock transport), the fill, the ask box, suggestions on the local path, the build's
timing, no network while on, and no screen or source text in any file but the encrypted memory."""

import asyncio
import hashlib
import json
import socket
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
import local_fixtures as fx
import pytest
from conftest import AUTH
from fastapi import FastAPI
from fastapi.testclient import TestClient

from polly_backend.companion import local, native, suggest, wiring
from polly_backend.companion.local import ask as ask_mod
from polly_backend.companion.local import download, manifest
from polly_backend.companion.local import fill as fill_mod
from polly_backend.companion.local.runtime import FakeRuntime, clean_answer
from polly_backend.companion.local.settings import LOCAL_CONSENT_VERSION
from polly_backend.companion.models import CONSENT_VERSION
from polly_backend.main import require_token

SECRET_LINE = "The quarterly launch codename is Bluefin Harbor"


def build(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, fake: bool = True) -> tuple[TestClient, "local.service.__class__"]:
    monkeypatch.setenv("POLLY_LOCAL_FAKE", "1" if fake else "0")
    app = FastAPI()
    events: list[dict] = []
    manager = SimpleNamespace(store=SimpleNamespace(root=tmp_path), hub=SimpleNamespace(publish=events.append))
    wiring.install(app, require_token, manager)  # type: ignore[arg-type]
    client = TestClient(app)
    client.events = events  # type: ignore[attr-defined]
    return client, local.service


def companion_on(client: TestClient) -> None:
    assert client.post("/companion/consent", json={"version": CONSENT_VERSION}, headers=AUTH).is_success
    assert client.put("/companion/settings", json={"enabled": True}, headers=AUTH).is_success


def mode_on(client: TestClient) -> None:
    companion_on(client)
    licences = client.get("/companion/local/status", headers=AUTH).json()["needsLicence"]
    assert client.post("/companion/local/consent", json={"version": LOCAL_CONSENT_VERSION, "licences": licences}, headers=AUTH).is_success
    r = client.put("/companion/local/settings", json={"on": True}, headers=AUTH)
    assert r.is_success, r.text


@pytest.fixture(autouse=True)
def _reset():
    yield
    local.service = None
    native.bridge = None
    ask_mod.reset()


# --- The switch ---------------------------------------------------------------------------------


def test_routes_need_the_companion_on(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = build(tmp_path, monkeypatch)
    assert client.get("/companion/local/status", headers=AUTH).status_code == 403
    assert client.get("/companion/local/status").status_code in (401, 403)


def test_turning_on_needs_consent_and_licences(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _svc = build(tmp_path, monkeypatch)
    companion_on(client)
    r = client.put("/companion/local/settings", json={"on": True}, headers=AUTH)
    assert r.status_code == 409 and r.json()["detail"] == "consent-required"
    client.post("/companion/local/consent", json={"version": LOCAL_CONSENT_VERSION, "licences": []}, headers=AUTH)
    r = client.put("/companion/local/settings", json={"on": True}, headers=AUTH)
    assert r.json()["detail"] == "licence-required"
    assert client.post("/companion/local/consent", json={"version": 99}, headers=AUTH).status_code == 400
    mode_on(client)
    status = client.get("/companion/local/status", headers=AUTH).json()
    assert status["on"] and status["problem"] == ""
    assert local.is_on()
    assert client.get("/companion/settings", headers=AUTH).json()["privateMode"] is True


def test_real_mode_needs_verified_models(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _svc = build(tmp_path, monkeypatch, fake=False)
    companion_on(client)
    licences = client.get("/companion/local/status", headers=AUTH).json()["needsLicence"]
    client.post("/companion/local/consent", json={"version": LOCAL_CONSENT_VERSION, "licences": licences}, headers=AUTH)
    r = client.put("/companion/local/settings", json={"on": True}, headers=AUTH)
    assert r.status_code == 409 and r.json()["detail"] == "models-missing"
    assert not local.is_on()


def test_companion_off_turns_the_mode_off_and_others_come_back(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _svc = build(tmp_path, monkeypatch)
    mode_on(client)
    assert suggest.engine._source() is not None
    from polly_backend.companion.local.suggest import local_source

    assert suggest.engine._source() is local_source
    client.put("/companion/settings", json={"enabled": False}, headers=AUTH)
    assert not local.is_on()
    companion_on(client)
    assert local.is_on()
    client.put("/companion/local/settings", json={"on": False}, headers=AUTH)
    assert not local.is_on()
    assert suggest.engine._source() is not local_source


def test_bad_model_and_folder_refused(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _ = build(tmp_path, monkeypatch)
    companion_on(client)
    monkeypatch.setenv("POLLY_LOCAL_RAM_GB", "8")
    assert client.put("/companion/local/settings", json={"assistant": "gemma-4-26b-a4b"}, headers=AUTH).json()["detail"] == "bad-model"
    assert client.put("/companion/local/settings", json={"folders": ["/etc"]}, headers=AUTH).json()["detail"] == "bad-folder"
    r = client.put("/companion/local/settings", json={"sources": {"notes": {"on": True, "days": 30}}}, headers=AUTH)
    assert r.json()["sources"]["notes"]["on"] is True and r.json()["sources"]["notes"]["days"] == 30


def test_ram_pick() -> None:
    man = manifest.load()
    assert man.recommended(8 * manifest.GB).id == "gemma-4-e2b"
    assert man.recommended(16 * manifest.GB).id == "gemma-4-e4b"
    assert man.recommended(24 * manifest.GB).id == "gemma-4-e4b"
    assert man.recommended(64 * manifest.GB).id == "gemma-4-26b-a4b"
    assert man.search.id == "embeddinggemma-300m"
    for m in man.models:
        assert len(m.revision) == 40 and all(len(f.sha256) == 64 for f in m.files)


def test_delete_my_data_removes_models_and_memory(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, svc = build(tmp_path, monkeypatch)
    mode_on(client)
    assert svc.ensure_memory() is not None
    assert (tmp_path / "companion" / "local" / "memory.db").exists()
    assert client.delete("/companion/data", headers=AUTH).is_success
    assert not (tmp_path / "companion" / "local").exists()
    assert not svc.settings.on and svc.memory is None


def test_fake_download_publishes_progress(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POLLY_LOCAL_FAKE_MISSING", "1")
    client, svc = build(tmp_path, monkeypatch)
    companion_on(client)
    assert not svc.models_ready
    licences = client.get("/companion/local/status", headers=AUTH).json()["needsLicence"]
    assert client.post("/companion/local/download", headers=AUTH).json()["detail"] == "licence-required"
    client.post("/companion/local/consent", json={"version": LOCAL_CONSENT_VERSION, "licences": licences}, headers=AUTH)

    async def run() -> None:
        await svc.start_download()
        await svc.download_task

    asyncio.run(run())
    assert svc.models_ready
    kinds = [e["state"] for e in client.events if e["type"] == "companion.local.download"]  # type: ignore[attr-defined]
    assert kinds[-1] == "done" and "running" in kinds


# --- Downloads ----------------------------------------------------------------------------------


def tiny_model(blobs: dict[str, bytes]) -> manifest.Model:
    files = tuple(manifest.ModelFile(p, len(b), hashlib.sha256(b).hexdigest()) for p, b in blobs.items())
    return manifest.Model("tiny", "assistant", "Tiny", "x/tiny", "0" * 40, "Apache 2.0", "https://x", 1, files)


def serving(blobs: dict[str, bytes], seen: list) -> httpx.MockTransport:
    def handler(request: httpx.Request) -> httpx.Response:
        name = request.url.path.rsplit("/", 1)[-1]
        data = blobs[name]
        rng = request.headers.get("range")
        seen.append((name, rng))
        if rng:
            start = int(rng.split("=")[1].rstrip("-"))
            return httpx.Response(206, content=data[start:])
        return httpx.Response(200, content=data)

    return httpx.MockTransport(handler)


def test_download_resumes_and_verifies(tmp_path: Path) -> None:
    blobs = {"config.json": b"{}" * 10, "model.safetensors": bytes(range(256)) * 64}
    model = tiny_model(blobs)
    folder = tmp_path / "tiny"
    folder.mkdir()
    (folder / "model.safetensors.part").write_bytes(blobs["model.safetensors"][:1000])
    seen: list = []
    progress: list = []
    asyncio.run(download.download(tmp_path, [model], lambda d, t: progress.append((d, t)), download.Fetcher(serving(blobs, seen))))
    assert ("model.safetensors", "bytes=1000-") in seen
    assert download.verify(tmp_path, model) == []
    assert progress[-1][0] == progress[-1][1] == model.bytes
    marks = json.loads((folder / download.VERIFIED).read_text())
    assert set(marks) == set(blobs)
    # A changed file is found by the deep check.
    (folder / "config.json").write_bytes(b"[]" * 10)
    assert download.verify(tmp_path, model) == ["config.json"]
    assert download.verify(tmp_path, model, deep=False) == []


def test_download_refuses_a_wrong_hash(tmp_path: Path) -> None:
    blobs = {"a.bin": b"good bytes"}
    model = tiny_model(blobs)
    with pytest.raises(download.DownloadError) as e:
        asyncio.run(download.download(tmp_path, [model], None, download.Fetcher(serving({"a.bin": b"evil bytes"}, []))))
    assert e.value.code == "hash-mismatch"
    assert not (tmp_path / "tiny" / "a.bin").exists()


def test_download_checks_space(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    model = tiny_model({"a.bin": b"x" * 100})
    monkeypatch.setattr(download.shutil, "disk_usage", lambda _p: SimpleNamespace(free=10))
    with pytest.raises(download.DownloadError) as e:
        asyncio.run(download.download(tmp_path, [model], None, download.Fetcher(serving({}, []))))
    assert e.value.code == "no-space"


def test_manifest_rejects_paths_outside() -> None:
    raw = json.loads(manifest.MANIFEST.read_text())
    raw["models"][0]["files"][0]["path"] = "../escape"
    with pytest.raises(ValueError):
        manifest.parse(raw)


# --- The fill and the ask box -------------------------------------------------------------------

FIELD = {"role": "AXTextArea", "label": "Message", "value": ""}


def test_fill_drafts_and_refuses(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, svc = build(tmp_path, monkeypatch)
    off = asyncio.run(fill_mod.draft(svc, {"field": FIELD}))
    assert off == {"error": "off"}
    mode_on(client)
    got = asyncio.run(fill_mod.draft(svc, {"app": "Messages", "bundle": "com.apple.MobileSMS", "window": "Jordan", "field": FIELD, "around": "Jordan: lunch Thursday?"}))
    assert got["text"] and got["kind"] == "chat reply"
    assert asyncio.run(fill_mod.draft(svc, {"field": {**FIELD, "secure": True}})) == {"error": "secure"}
    assert asyncio.run(fill_mod.draft(svc, {"bundle": "com.1password.1password", "field": FIELD})) == {"error": "denied"}
    svc.ensure_runtime().scripts["fill"] = lambda s, u: "NOT_A_FIELD"
    assert asyncio.run(fill_mod.draft(svc, {"field": FIELD}))["error"] == "not-a-field"
    svc.ensure_runtime().scripts["fill"] = lambda s, u: '"Sounds good — see you then"\n'
    assert asyncio.run(fill_mod.draft(svc, {"field": FIELD}))["text"] == "Sounds good, see you then"


def test_fill_frame_answers_on_the_socket(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _svc = build(tmp_path, monkeypatch)
    mode_on(client)
    sent: list[dict] = []

    class Bridge:
        async def emit(self, m: dict) -> None:
            sent.append(m)

    native.bridge = Bridge()  # type: ignore[assignment]

    async def run() -> None:
        native.frame_handlers["local.fill"]({"id": "f1", "field": FIELD, "around": "Can you send the deck?"})
        for _ in range(50):
            if sent:
                return
            await asyncio.sleep(0.01)

    asyncio.run(run())
    assert sent[0]["type"] == "local.fill.draft" and sent[0]["id"] == "f1" and sent[0]["text"]


def test_field_kinds() -> None:
    assert fill_mod.field_kind("com.apple.mail", "Re: Plan", {"role": "AXTextArea"}, "") == "email body"
    assert fill_mod.field_kind("com.apple.mail", "New Message", {"role": "AXTextField", "label": "Subject:"}, "") == "subject"
    assert fill_mod.field_kind("com.google.Chrome", "x", {"role": "AXTextField", "placeholder": "Search mail"}, "") == "search"
    assert fill_mod.field_kind("com.example", "Apply", {"role": "AXTextField", "label": "First name"}, "") == "form field"
    assert clean_answer("<think>hmm</think>Hello") == "Hello"


def test_ask_answers_and_needs_use_for_actions(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, svc = build(tmp_path, monkeypatch)
    mode_on(client)
    svc.ensure_runtime().scripts["ask"] = lambda s, u: json.dumps({"say": "Opening Mail.", "actions": [{"op": "open_app", "name": "Mail"}]})
    r = client.post("/companion/local/request", json={"text": "open mail"}, headers=AUTH).json()
    assert r["say"].startswith("Opening Mail.") and "Let Polly use my Mac" in r["say"] and r["done"] == []
    svc.ensure_runtime().scripts["ask"] = lambda s, u: "plain words, not json"
    assert client.post("/companion/local/request", json={"text": "hi"}, headers=AUTH).json()["say"] == "plain words, not json"
    client.put("/companion/local/settings", json={"on": False}, headers=AUTH)
    assert client.post("/companion/local/request", json={"text": "hi"}, headers=AUTH).status_code == 409


def test_suggestions_on_the_local_path_use_the_same_rules(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.companion.adapters import Item
    from polly_backend.companion.local.suggest import local_source

    client, svc = build(tmp_path, monkeypatch)
    mode_on(client)
    req = suggest.build_request("draft_reply", Item("k", "Subject: Lunch\nMessage:\nCan you send me a slot this week?"), "local")
    assert json.loads(asyncio.run(local_source(req)))["kind"] == "draft_reply"
    assert asyncio.run(local_source(req)) == asyncio.run(suggest.fake_source(req))
    rt = svc.ensure_runtime()
    rt.scripts["suggest"] = lambda s, u: '{"kind":"none"}'
    assert asyncio.run(local_source(req)) == '{"kind":"none"}'
    assert any(task == "suggest" for task, _ in rt.calls)


# --- The build's timing -------------------------------------------------------------------------


def test_build_now_route_runs_the_stand_in_build(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, _svc = build(tmp_path, monkeypatch)
    mode_on(client)
    assert client.post("/companion/local/build", headers=AUTH).json()["detail"] == "no-sources"
    client.put("/companion/local/settings", json={"sources": {"mail": {"on": True}, "notes": {"on": True}}}, headers=AUTH)
    assert client.post("/companion/local/build", headers=AUTH).json()["state"] == "running"
    for _ in range(100):
        st = client.get("/companion/local/status", headers=AUTH).json()
        if st["build"]["state"] != "running":
            break
        time.sleep(0.02)
    assert st["build"]["state"] == "done", st["build"]
    assert st["memory"]["items"] >= 3 and st["memory"]["people"] >= 1 and st["lastBuild"] > 0
    people = client.get("/companion/local/memory", headers=AUTH).json()["people"]
    maya = next(p for p in people if p["name"] == "Maya Chen")
    detail = client.get(f"/companion/local/memory/entities/{maya['id']}", headers=AUTH).json()
    assert detail["facts"] and detail["facts"][0]["source"]["kind"] == "mail"
    assert client.delete(f"/companion/local/memory/entities/{maya['id']}", headers=AUTH).is_success
    assert all(p["name"] != "Maya Chen" for p in client.get("/companion/local/memory", headers=AUTH).json()["people"])



def test_build_due_rules(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    client, svc = build(tmp_path, monkeypatch)
    mode_on(client)
    client.put("/companion/local/settings", json={"sources": {"notes": {"on": True}}, "buildHour": 1}, headers=AUTH)
    now = time.mktime(time.strptime("2026-12-02 03:00", "%Y-%m-%d %H:%M"))
    svc.idle = {"idle": 900, "power": True, "thermal": "nominal", "at": now}
    svc.settings = svc.settings.model_copy(update={"last_build": now - 5 * 3600})
    assert svc.build_due(now)
    svc.idle["power"] = False
    assert not svc.build_due(now)
    svc.idle.update(power=True, idle=30)
    assert not svc.build_due(now)
    svc.idle.update(idle=900, thermal="serious")
    assert not svc.build_due(now)
    svc.idle["thermal"] = "nominal"
    svc.settings = svc.settings.model_copy(update={"last_build": now - 3600})  # already built tonight
    assert not svc.build_due(now)
    noon = now + 9 * 3600
    svc.idle["at"] = noon
    svc.settings = svc.settings.model_copy(update={"last_build": noon - 21 * 3600})  # overdue
    assert svc.build_due(noon)
    svc.idle["at"] = noon - 400  # the app stopped reporting
    assert not svc.build_due(noon)


# --- No network and no plain text on disk -------------------------------------------------------


def test_no_network_and_no_plain_text_on_disk(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.companion.adapters import Item
    from polly_backend.companion.local.memory.readers.notes import NotesReader
    from polly_backend.companion.local.suggest import local_source

    client, svc = build(tmp_path / "data", monkeypatch)
    mode_on(client)
    fx.NOTES.append((3, "Launch", SECRET_LINE))
    try:
        notes = fx.make_notes(tmp_path / "src")
    finally:
        fx.NOTES.pop()
    real_connect = socket.socket.connect
    tried: list = []

    def guarded(self, address):
        host = address[0] if isinstance(address, tuple) else str(address)
        if host not in ("127.0.0.1", "::1", "localhost") and not str(host).startswith("/"):
            tried.append(host)
            raise OSError("network is off in this test")
        return real_connect(self, address)

    monkeypatch.setattr(socket.socket, "connect", guarded)
    client.put("/companion/local/settings", json={"sources": {"notes": {"on": True}}}, headers=AUTH)
    monkeypatch.setattr(svc, "readers", lambda: {"notes": NotesReader(path=notes)})
    monkeypatch.setattr(svc, "fake", False)  # use the readers above; the runtime stays the stand-in
    svc.runtime = FakeRuntime()

    async def run() -> None:
        svc.start_build(manual=True)
        await svc.build_task
        await fill_mod.draft(svc, {"field": FIELD, "around": SECRET_LINE})
        await ask_mod.answer(svc, f"what is {SECRET_LINE}?")
        await local_source(suggest.build_request("summarise", Item("k", SECRET_LINE * 30), "local"))

    asyncio.run(run())
    assert tried == []
    assert svc.build_state["state"] == "done", svc.build_state
    assert svc.memory is not None and svc.memory.stats()["items"] == 2
    svc.memory.db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    leaked = [p for p in (tmp_path / "data").rglob("*") if p.is_file() and b"Bluefin Harbor" in p.read_bytes()]
    assert leaked == []
