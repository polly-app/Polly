"""The native bridge and grants: id matching and the 5 s timeout, grants (one JSON fixture shared
with XCTest), the fake bridge refusing an `ask` op with no grant, no HTTP way to approve a companion
ask, mic frames to the Live session, and the off switch. No socket opens except the test client's."""

import asyncio
import concurrent.futures
import functools
import json
import time
from pathlib import Path

import pytest
from conftest import AUTH, TOKEN
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from polly_backend.agents.events import EventHub
from polly_backend.agents.manager import AgentManager
from polly_backend.agents.routes import build_router
from polly_backend.agents.store import StaffStore
from polly_backend.companion import native, wiring
from polly_backend.companion.models import CONSENT_VERSION
from polly_backend.companion.native import (
    AskLedger,
    FakeNativeBridge,
    GrantStore,
    SocketBridge,
    action_digest,
)
from polly_backend.main import require_token

FIXTURE = Path(__file__).parents[2] / "apps/macos/PollyTests/Fixtures/companion_grants.json"
TABLE = json.loads(FIXTURE.read_text(encoding="utf-8"))


def arun(fn):
    @functools.wraps(fn)
    def run() -> None:
        asyncio.run(fn())

    return run


@pytest.fixture(autouse=True)
def clean_native():
    native.bridge = None
    native.ledger = AskLedger()
    native.mic_sinks.clear()
    yield
    native.bridge = None
    native.mic_sinks.clear()


@pytest.mark.parametrize("case", TABLE["cases"], ids=lambda c: c["name"])
def test_grant_cases_from_the_shared_fixture(case: dict) -> None:
    store = GrantStore(ttl_ms=TABLE["ttlMs"])
    for step in case["steps"]:
        if "mint" in step:
            m = step["mint"]
            store.mint(m["askId"], m["digest"], m["app"], step["t"])
        else:
            u = step["use"]
            assert store.use(u["askId"], u["digest"], u["app"], step["t"]) == step["expect"]


def test_the_digest_is_the_fixture_one() -> None:
    for d in TABLE["digests"]:
        assert action_digest(d["op"], d["app"], d["target"]) == d["sha256"]


@arun
async def test_an_ask_op_with_no_grant_is_refused_by_the_fake_bridge() -> None:
    fake = FakeNativeBridge()
    assert await fake.call("click", {}, "Mail", "Send") == {"ok": False, "error": "no-grant"}
    assert await fake.call("click", {}, "Mail", "Send", ask_id="cask_x") == {"ok": False, "error": "no-grant"}
    assert fake.ran == []
    assert (await fake.call("snapshot", {}))["ok"] is True  # an allow-class op needs none


@arun
async def test_an_allowed_ask_runs_once_and_a_second_use_is_refused() -> None:
    fake = FakeNativeBridge()
    native.bridge = fake
    task = asyncio.create_task(native.run_op("click", {"el": "e1"}, "Mail", "Send"))
    for _ in range(5):
        await asyncio.sleep(0)
    (ask,) = native.ledger.pending()
    fake.press_allow(ask)  # the user's press, which only Swift can see
    assert native.ledger.resolve(ask.id, True)
    assert (await task)["ok"] is True
    again = await fake.call("click", {}, "Mail", "Send", ask_id=ask.id)
    assert again == {"ok": False, "error": "used"}
    wrong = await fake.call("click", {}, "Mail", "Delete", ask_id=ask.id)
    assert wrong["ok"] is False


@arun
async def test_a_denied_ask_never_reaches_the_bridge() -> None:
    fake = FakeNativeBridge()
    native.bridge = fake
    task = asyncio.create_task(native.run_op("type", {"text": "hi"}, "Mail", "hi"))
    for _ in range(5):
        await asyncio.sleep(0)
    native.ledger.resolve(native.ledger.pending()[0].id, False)
    assert await task == {"ok": False, "error": "refused"}
    assert fake.ran == []


@arun
async def test_answers_match_by_id_and_a_silent_app_times_out() -> None:
    sent: list[dict] = []

    async def send(msg: dict) -> None:
        sent.append(msg)

    bridge = SocketBridge(send, timeout=0.05)
    first = asyncio.create_task(bridge.call("snapshot", {}))
    second = asyncio.create_task(bridge.call("snapshot", {"deep": True}))
    for _ in range(5):
        await asyncio.sleep(0)
    assert [m["id"] for m in sent] == [1, 2]
    assert bridge.answer({"id": 2, "ok": True, "snapshot": "two"})
    assert not bridge.answer({"id": 99, "ok": True})  # no one waits for 99
    assert (await second) == {"ok": True, "snapshot": "two"}
    assert await first == {"ok": False, "error": "timeout"}  # id 1 got no answer
    assert not bridge.answer({"id": 1, "ok": True})  # a late answer is dropped


@arun
async def test_the_default_timeout_is_five_seconds() -> None:
    assert native.TIMEOUT_SECONDS == 5.0
    assert SocketBridge(lambda m: asyncio.sleep(0)).timeout == 5.0  # type: ignore[arg-type,return-value]


@arun
async def test_a_ledger_ask_that_gets_no_answer_is_refused() -> None:
    ask, granted = await AskLedger().ask("click", "Mail", "Send", "Click Send", wait_seconds=0.01)
    assert granted is False and ask.digest == action_digest("click", "Mail", "Send")


# --- Over the real route ---------------------------------------------------------------------


def build(tmp_path: Path) -> tuple[FastAPI, TestClient]:
    app = FastAPI()
    manager = AgentManager(EventHub(), StaffStore(tmp_path))
    wiring.install(app, require_token, manager, fake=True)
    app.include_router(build_router(manager))
    client = TestClient(app)
    assert client.post("/companion/consent", json={"version": CONSENT_VERSION}, headers=AUTH).is_success
    assert client.put("/companion/settings", json={"enabled": True}, headers=AUTH).is_success
    return app, client


URL = f"/companion/native?token={TOKEN}"


def test_an_op_round_trips_over_the_socket(tmp_path: Path) -> None:
    _app, client = build(tmp_path)
    with client, client.websocket_connect(URL) as ws:
        import threading

        out: dict = {}
        loop_ready = threading.Event()

        def call() -> None:
            async def go() -> None:
                loop_ready.set()
                out["r"] = await native.bridge.call("snapshot", {})  # type: ignore[union-attr]

            client.portal.call(go)

        t = threading.Thread(target=call)
        t.start()
        loop_ready.wait()
        msg = ws.receive_json()
        assert msg["op"] == "snapshot"
        ws.send_json({"id": msg["id"], "ok": True, "snapshot": "tree"})
        t.join(5)
        assert out["r"] == {"ok": True, "snapshot": "tree"}


def test_an_ask_is_published_and_only_the_socket_resolves_it(tmp_path: Path) -> None:
    import threading

    _app, client = build(tmp_path)
    with client, client.websocket_connect(URL) as ws:
        out: dict = {}

        def call() -> None:
            async def go() -> None:
                while native.bridge is None:
                    await asyncio.sleep(0.01)
                out["r"] = await native.run_op("click", {}, "Mail", "Send", "Click Send")

            client.portal.call(go)

        t = threading.Thread(target=call)
        t.start()
        ask = ws.receive_json()
        assert ask["type"] == "ask" and ask["digest"] == action_digest("click", "Mail", "Send")
        # The HTTP approvals routes cannot approve it: not found, and the ask still waits.
        for path in (f"/approvals/{ask['askId']}", f"/companion/asks/{ask['askId']}"):
            r = client.post(path, json={"decision": "allow", "optionId": "allow"}, headers=AUTH)
            assert r.status_code in (404, 405, 422), (path, r.status_code)
        assert [a.id for a in native.ledger.pending()] == [ask["askId"]]
        assert client.get("/approvals", headers=AUTH).json() == []
        # The app's frame does resolve it, and the op goes out with the askId.
        ws.send_json({"type": "grant", "askId": ask["askId"]})
        op = ws.receive_json()
        assert op == {"type": "ask-ended", "askId": ask["askId"]}
        op = ws.receive_json()
        assert op["op"] == "click" and op["askId"] == ask["askId"]
        ws.send_json({"id": op["id"], "ok": True})
        t.join(5)
        assert out["r"] == {"ok": True}


def test_no_http_route_can_resolve_an_ask(tmp_path: Path) -> None:
    app, _ = build(tmp_path)
    for path, ops in app.openapi()["paths"].items():
        if path.startswith("/companion") and "post" in ops:
            assert not any(w in path for w in ("approve", "ask", "grant", "native")), path


def test_mic_frames_go_to_the_live_session(tmp_path: Path) -> None:
    _app, client = build(tmp_path)
    got: list[bytes] = []

    async def sink(data: bytes) -> None:
        got.append(data)

    native.mic_sinks.add(sink)
    with client, client.websocket_connect(URL) as ws:
        ws.send_bytes(b"\x01\x02\x03\x04")
        ws.send_json({"type": "fact"})  # a frame that is not an answer is ignored
        ws.send_bytes(b"\x05\x06")
    assert got == [b"\x01\x02\x03\x04", b"\x05\x06"]


def test_off_refuses_the_handshake_and_closes_an_open_socket(tmp_path: Path) -> None:
    _app, client = build(tmp_path)
    with client:
        with client.websocket_connect(URL) as ws:
            assert client.put("/companion/settings", json={"enabled": False}, headers=AUTH).is_success
            with pytest.raises(WebSocketDisconnect) as closed:
                ws.receive_json()
            assert closed.value.code == 1008
        with pytest.raises(WebSocketDisconnect), client.websocket_connect(URL):
            pass


def test_a_wrong_token_is_closed(tmp_path: Path) -> None:
    _app, client = build(tmp_path)
    with client, pytest.raises(WebSocketDisconnect), client.websocket_connect("/companion/native?token=nope") as ws:
        ws.receive_json()


@pytest.mark.parametrize("case", TABLE["targets"], ids=lambda c: f"{c['op']}:{c['target'][:24]}")
def test_the_target_string_is_the_fixture_one(case: dict) -> None:
    assert native.target_of(case["op"], case["args"], case["label"]) == case["target"]


def test_a_second_native_connection_cannot_take_the_bridge(tmp_path: Path) -> None:
    _app, client = build(tmp_path)
    with client, client.websocket_connect(URL) as first:
        mine = native.bridge
        assert mine is not None
        with pytest.raises(WebSocketDisconnect) as refused, client.websocket_connect(URL):
            pass
        assert refused.value.code == 1008
        assert native.bridge is mine  # still the first one
        # And a grant frame from the refused client could not have reached the ledger; the first still works.
        first.send_json({"type": "fact"})
    assert native.bridge is None
    with client.websocket_connect(URL):  # once it is gone, the app can connect again
        assert native.bridge is not None


def test_the_per_launch_secret_is_needed_and_is_not_left_in_the_environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import os

    monkeypatch.setenv("POLLY_COMPANION_NATIVE_SECRET", "s3cret-per-launch")
    _app, client = build(tmp_path)
    assert "POLLY_COMPANION_NATIVE_SECRET" not in os.environ  # no harness it starts can read it
    with client:
        for url in (URL, URL + "&secret=wrong"):
            with pytest.raises(WebSocketDisconnect) as refused, client.websocket_connect(url):
                pass
            assert refused.value.code == 1008
        assert native.bridge is None
        with client.websocket_connect(URL + "&secret=s3cret-per-launch"):
            assert native.bridge is not None


def test_an_ask_that_ends_sends_ask_ended_so_the_app_can_drop_the_card(tmp_path: Path) -> None:
    import threading

    _app, client = build(tmp_path)
    with client, client.websocket_connect(URL) as ws:
        out: dict = {}

        def call() -> None:
            async def go() -> None:
                while native.bridge is None:
                    await asyncio.sleep(0.01)
                out["r"] = await native.ledger.ask("click", "Mail", "Send", "Click Send", wait_seconds=0.3)

            client.portal.call(go)

        t = threading.Thread(target=call)
        t.start()
        ask = ws.receive_json()
        assert ask["type"] == "ask"
        # Nobody answered: the wait ran out. A regression must fail, not hang (review-3, minor 7).
        with concurrent.futures.ThreadPoolExecutor(1) as pool:
            try:
                ended = pool.submit(ws.receive_json).result(timeout=3)
            except concurrent.futures.TimeoutError:
                pytest.fail("no ask-ended frame within 3 s")
        assert ended == {"type": "ask-ended", "askId": ask["askId"]}
        t.join(5)
        assert out["r"][1] is False


def test_a_set_computer_use_frame_from_the_app_turns_it_on_and_http_cannot(tmp_path: Path) -> None:
    _app, client = build(tmp_path)

    def computer_use() -> bool:
        return client.get("/companion/settings", headers=AUTH).json()["computerUse"]

    with client:
        assert client.post("/companion/consent", json={"version": CONSENT_VERSION}, headers=AUTH).is_success
        assert client.put("/companion/settings", json={"enabled": True}, headers=AUTH).is_success
        assert client.put("/companion/settings", json={"computerUse": True}, headers=AUTH).status_code == 403
        assert computer_use() is False
        with client.websocket_connect(URL) as ws:
            ws.send_json({"type": "set-computer-use", "on": True})
            for _ in range(100):
                if computer_use():
                    break
                time.sleep(0.02)
            assert computer_use() is True
        # Turning it off over HTTP stays allowed.
        assert client.put("/companion/settings", json={"computerUse": False}, headers=AUTH).status_code == 200
        assert computer_use() is False
