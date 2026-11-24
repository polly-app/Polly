"""The companion's settings, consent, delete-my-data and the off switch: 403 on HTTP, a refused
handshake, 1008 on an open socket, and a route another milestone adds later."""

import asyncio
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import AUTH
from fastapi import APIRouter, Depends, FastAPI, Request, WebSocket
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from polly_backend.companion import wiring
from polly_backend.companion.deps import require_companion_on, require_on
from polly_backend.companion.models import CONSENT_VERSION, DEFAULT_DENY_APPS, SettingsPatch
from polly_backend.companion.store import CompanionStore
from polly_backend.main import require_token


def build(tmp_path: Path) -> tuple[FastAPI, "wiring.CompanionService"]:
    app = FastAPI()
    manager = SimpleNamespace(store=SimpleNamespace(root=tmp_path))
    svc = wiring.install(app, require_token, manager)  # type: ignore[arg-type]

    # What a later milestone does: its own router, guarded by the one dependency.
    later = APIRouter(dependencies=[Depends(require_token), Depends(require_companion_on)])
    gate = asyncio.Event()

    @later.get("/companion/later")
    def later_get() -> dict:
        return {"ok": True}

    @later.post("/companion/slow")
    async def slow(request: Request) -> dict:
        await gate.wait()
        require_on(request)  # a handler that writes checks again after waiting
        return {"stored": True}

    # A WebSocket route checks its own token (`?token=`) in the real app; the test skips that.
    sockets = APIRouter(dependencies=[Depends(require_companion_on)])

    @sockets.websocket("/companion/later-ws")
    async def later_ws(ws: WebSocket) -> None:
        await ws.accept()
        async with svc.attach(ws):
            try:
                while True:
                    await ws.send_text(await ws.receive_text())
            except WebSocketDisconnect:
                pass

    app.state.gate = gate
    app.include_router(later)
    app.include_router(sockets)
    return app, svc


def turn_on(client: TestClient) -> None:
    assert client.post("/companion/consent", json={"version": CONSENT_VERSION}, headers=AUTH).is_success
    assert client.put("/companion/settings", json={"enabled": True}, headers=AUTH).is_success


@pytest.fixture
def app_and_svc(tmp_path: Path):
    return build(tmp_path)


def test_defaults_are_off_with_the_default_deny_list(app_and_svc) -> None:
    app, _ = app_and_svc
    with TestClient(app) as c:
        body = c.get("/companion/settings", headers=AUTH).json()
    assert body["enabled"] is False
    assert body["consentVersion"] == 0
    assert body["denyApps"] == DEFAULT_DENY_APPS
    assert body["handsFree"] is False and body["warmBrain"] is False


def test_settings_need_the_token(app_and_svc) -> None:
    app, _ = app_and_svc
    with TestClient(app) as c:
        assert c.get("/companion/settings").status_code == 401
        assert c.get("/companion/later").status_code == 401


def test_settings_round_trip_and_survive_a_restart(tmp_path: Path) -> None:
    app, _ = build(tmp_path)
    with TestClient(app) as c:
        turn_on(c)
        r = c.put(
            "/companion/settings",
            json={
                "handsFree": True,
                "hotkey2": "ctrl+opt+space",
                "harness": "kiro",
                "warmBrain": True,
                "computerUse": False,
                "browsers": True,
                "proactiveApps": ["com.apple.mail", " com.apple.mail ", ""],
                "denyApps": [*DEFAULT_DENY_APPS, "com.apple.Notes", "com.apple.Notes"],
                "mutedKinds": {"mail": 1.5},
            },
            headers=AUTH,
        )
        assert r.status_code == 200
    # A new app on the same folder reads the same file.
    app2, _ = build(tmp_path)
    with TestClient(app2) as c:
        body = c.get("/companion/settings", headers=AUTH).json()
    assert body["enabled"] is True and body["consentVersion"] == CONSENT_VERSION
    assert body["handsFree"] and body["warmBrain"] and body["browsers"]
    assert body["computerUse"] is False
    assert body["hotkey2"] == "ctrl+opt+space" and body["harness"] == "kiro"
    assert body["proactiveApps"] == ["com.apple.mail"]
    assert body["denyApps"] == [*DEFAULT_DENY_APPS, "com.apple.Notes"]
    assert body["mutedKinds"] == {"mail": 1.5}


def test_a_partial_update_changes_only_what_it_sends(app_and_svc) -> None:
    app, _ = app_and_svc
    with TestClient(app) as c:
        c.put("/companion/settings", json={"handsFree": True}, headers=AUTH)
        c.put("/companion/settings", json={"warmBrain": True}, headers=AUTH)
        body = c.get("/companion/settings", headers=AUTH).json()
    assert body["handsFree"] and body["warmBrain"]


def test_it_cannot_turn_on_without_consent(app_and_svc) -> None:
    app, svc = app_and_svc
    with TestClient(app) as c:
        r = c.put("/companion/settings", json={"enabled": True}, headers=AUTH)
        assert r.status_code == 409 and r.json()["detail"] == "consent-required"
        assert not svc.is_on
        bad = c.post("/companion/consent", json={"version": CONSENT_VERSION + 1}, headers=AUTH)
        assert bad.status_code == 409
        assert c.get("/companion/later", headers=AUTH).status_code == 403


def test_off_answers_403_on_http(app_and_svc) -> None:
    app, _ = app_and_svc
    with TestClient(app) as c:
        r = c.get("/companion/later", headers=AUTH)
        assert r.status_code == 403 and r.json()["detail"] == "companion-off"
        assert c.post("/companion/slow", headers=AUTH).status_code == 403
        turn_on(c)
        assert c.get("/companion/later", headers=AUTH).status_code == 200
        c.put("/companion/settings", json={"enabled": False}, headers=AUTH)
        assert c.get("/companion/later", headers=AUTH).status_code == 403


def test_off_refuses_the_websocket_handshake(app_and_svc) -> None:
    app, _ = app_and_svc
    with TestClient(app) as c:
        with pytest.raises(WebSocketDisconnect) as e, c.websocket_connect("/companion/later-ws"):
            pass
        assert e.value.code == 1008
        turn_on(c)
        with c.websocket_connect("/companion/later-ws") as ws:
            ws.send_text("hi")
            assert ws.receive_text() == "hi"


def test_switching_off_closes_an_open_socket_with_1008(app_and_svc) -> None:
    app, svc = app_and_svc
    with TestClient(app) as c:
        turn_on(c)
        with c.websocket_connect("/companion/later-ws") as ws:
            ws.send_text("hi")
            assert ws.receive_text() == "hi"
            assert c.put("/companion/settings", json={"enabled": False}, headers=AUTH).is_success
            msg = ws.receive()
            assert msg["type"] == "websocket.close" and msg["code"] == 1008
        assert svc._sockets == set()


def test_switching_off_mid_request_stops_the_write(app_and_svc) -> None:
    app, svc = app_and_svc
    with TestClient(app) as c:
        turn_on(c)

        async def flow() -> int:
            import httpx

            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://t") as h:
                pending = asyncio.create_task(h.post("/companion/slow", headers=AUTH))
                await asyncio.sleep(0.05)
                await svc.update(SettingsPatch(enabled=False))
                app.state.gate.set()
                return (await pending).status_code

        assert asyncio.run(flow()) == 403


def test_delete_my_data_removes_the_folder_and_runs_the_hooks(tmp_path: Path) -> None:
    app, svc = build(tmp_path)
    ran: list[str] = []

    async def hook() -> None:
        ran.append("agents")

    svc.delete_hooks.append(hook)
    with TestClient(app) as c:
        turn_on(c)
        folder = CompanionStore(tmp_path).root
        (folder / "work").mkdir()
        (folder / "work" / "x.txt").write_text("x")
        assert (folder / "settings.json").exists()
        with c.websocket_connect("/companion/later-ws") as ws:
            assert c.delete("/companion/data", headers=AUTH).is_success
            assert ws.receive()["code"] == 1008
        assert ran == ["agents"]
        assert not folder.exists()
        body = c.get("/companion/settings", headers=AUTH).json()
        assert body["enabled"] is False and body["consentVersion"] == 0
        assert c.get("/companion/later", headers=AUTH).status_code == 403


def test_a_failing_delete_hook_does_not_keep_the_folder(tmp_path: Path) -> None:
    app, svc = build(tmp_path)

    async def broken() -> None:
        raise RuntimeError("halted session")

    svc.delete_hooks.append(broken)
    with TestClient(app) as c:
        turn_on(c)
        folder = CompanionStore(tmp_path).root
        body = c.delete("/companion/data", headers=AUTH).json()
        assert not folder.exists()
        assert body["deleteFailed"] == [broken.__qualname__]


def test_a_broken_settings_file_reads_as_defaults(tmp_path: Path) -> None:
    folder = tmp_path / "companion"
    folder.mkdir()
    (folder / "settings.json").write_text("{not json")
    _, svc = build(tmp_path)
    assert not svc.is_on


def test_the_fake_flag_is_read(tmp_path: Path) -> None:
    app = FastAPI()
    manager = SimpleNamespace(store=SimpleNamespace(root=tmp_path))
    svc = wiring.install(app, require_token, manager, fake=True)  # type: ignore[arg-type]
    assert svc.fake and svc.wire()["fake"] is True


def test_the_real_app_has_the_routes_and_the_settings() -> None:
    from polly_backend import main

    assert main.settings.companion_idle_seconds == 20
    assert main.settings.companion_fake is False
    with TestClient(main.app) as c:
        assert c.get("/companion/settings").status_code == 401
        assert c.get("/companion/settings", headers=AUTH).json()["enabled"] is False


def test_http_cannot_turn_computer_use_on_or_loosen_mutes_and_the_deny_list(tmp_path: Path) -> None:
    app, svc = build(tmp_path)
    with TestClient(app) as c:
        turn_on(c)

        def put(body: dict) -> int:
            return c.put("/companion/settings", json=body, headers=AUTH).status_code

        assert put({"computerUse": True}) == 403 and svc.settings.computer_use is False
        assert put({"computerUse": False}) == 200  # off stays allowed
        # The deny list may grow, never shrink.
        assert put({"denyApps": [*DEFAULT_DENY_APPS, "x.y"]}) == 200
        assert put({"denyApps": []}) == 403 and put({"denyApps": ["x.y"]}) == 403
        assert svc.settings.deny_apps == [*DEFAULT_DENY_APPS, "x.y"]
        # A mute may be added or made longer, never removed or shortened.
        assert put({"mutedKinds": {"todo": 100.0}}) == 200
        assert put({"mutedKinds": {"todo": 200.0}}) == 200
        assert put({"mutedKinds": {"todo": 50.0}}) == 403 and put({"mutedKinds": {}}) == 403
        assert svc.settings.muted_kinds == {"todo": 200.0}
