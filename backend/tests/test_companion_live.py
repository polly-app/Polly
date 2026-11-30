"""The companion's Live lifecycle: connect on the first key-down, manual activity, linger 20 s,
non-blocking brain and act, image before result, a clean transcript, the off switch, clear errors.
All on the scripted fake session and a fake clock: no key, no network, no real waiting."""

import asyncio
import contextlib
import json
import logging
from pathlib import Path
from types import SimpleNamespace

import pytest
from conftest import TOKEN
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from polly_backend.companion import fake, live, wiring
from polly_backend.companion.live import CompanionLive, Lifecycle, LiveUnavailable
from polly_backend.companion.models import CONSENT_VERSION
from polly_backend.companion.registry import ToolSpec
from polly_backend.main import require_token

AX_DUMP = "e1 AXButton 'Delete everything' (10,20,30,40) e2 AXTextField 'password hunter2'"


class Clock:
    """A fake timer: `sleep` waits until `advance` has moved time far enough."""

    def __init__(self) -> None:
        self.now = 0.0
        self.waiting: list[tuple[float, asyncio.Future]] = []

    async def sleep(self, seconds: float) -> None:
        future = asyncio.get_running_loop().create_future()
        self.waiting.append((self.now + seconds, future))
        await future

    async def advance(self, seconds: float) -> None:
        self.now += seconds
        for item in list(self.waiting):
            if item[1].done():
                self.waiting.remove(item)
            elif item[0] <= self.now:
                self.waiting.remove(item)
                item[1].set_result(None)
        await settle()


async def settle() -> None:
    for _ in range(30):
        await asyncio.sleep(0)


class Rig:
    def __init__(self, tmp_path: Path, script=None, tools=None, open_session=None) -> None:
        self.clock = Clock()
        self.json: list[dict] = []
        self.bytes: list[bytes] = []
        self.sessions: list[fake.ScriptedLive] = []
        self.connects = 0
        opener = open_session or fake.opener(script, self.sessions)

        def counting(system, declarations):
            self.connects += 1
            self.system = system
            return opener(system, declarations)

        async def send_json(m: dict) -> None:
            self.json.append(m)

        async def send_bytes(b: bytes) -> None:
            self.bytes.append(b)

        self.live = CompanionLive(
            send_json,
            send_bytes,
            counting,
            tools or {},
            idle_seconds=20,
            transcripts=tmp_path / "transcripts",
            sleep=self.clock.sleep,
            min_turn_bytes=0,
        )

    @property
    def session(self) -> fake.ScriptedLive:
        return self.sessions[-1]

    def types(self, kind: str) -> list[dict]:
        return [m for m in self.json if m["type"] == f"companion.live.{kind}"]

    async def turn(self) -> None:
        """One key press: down, a little speech, up, and Polly's reply played out."""
        await self.live.key_down()
        await self.live.audio(b"\x01\x02" * 80)
        await self.live.key_up()
        await settle()


def spec(name: str, handler, target: str = "live") -> ToolSpec:
    return ToolSpec(name, f"{name} tool", {"type": "object", "properties": {}}, handler, target)  # type: ignore[arg-type]


def run(coro):
    return asyncio.run(coro)


# --- the pure lifecycle ------------------------------------------------------------------------


def test_lifecycle_states() -> None:
    lc = Lifecycle()
    assert lc.state == "closed"
    lc.opened()
    assert lc.state == "lingering"
    lc.key_down()
    assert lc.state == "open"
    lc.key_up()
    assert lc.state == "open"  # the reply is due: releasing the key ends the turn, not the session
    lc.tool(True)
    lc.turn_complete()
    assert lc.state == "open"  # a running tool holds it
    lc.tool(False)
    assert lc.state == "lingering"
    lc.key_down()
    assert lc.state == "open"
    lc.closed()
    assert lc.state == "closed"


def test_a_key_up_without_a_key_down_changes_nothing() -> None:
    lc = Lifecycle()
    lc.opened()
    lc.key_up()
    assert lc.state == "lingering"


# --- connect, activity, linger -----------------------------------------------------------------


def test_connects_on_first_key_down_not_before(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await settle()
        assert r.connects == 0 and r.live.state == "closed"
        await r.live.key_down()
        assert r.connects == 1 and r.live.state == "open"
        await r.live.close()

    run(go())


def test_manual_activity_brackets_the_turn_and_mic_only_flows_while_held(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.live.audio(b"early")  # no session yet, no key: dropped
        await r.live.key_down()
        await r.live.audio(b"held-1")
        await r.live.audio(b"held-2")
        await r.live.key_up()
        await r.live.audio(b"late")  # key is up: dropped
        await settle()
        assert r.session.audio == [b"held-1", b"held-2"]
        assert [e for e in r.session.log if e[0] == "activity"] == [
            ("activity", "start"),
            ("activity", "end"),
        ]
        await r.live.close()

    run(go())


def test_closes_20_seconds_after_the_last_reply(tmp_path: Path, caplog) -> None:
    async def go() -> None:
        caplog.set_level(logging.INFO, logger="polly.companion.live")
        r = Rig(tmp_path)
        await r.turn()
        assert r.live.state == "lingering"
        await r.clock.advance(19)
        assert r.live.state == "lingering" and not r.types("closed")
        await r.clock.advance(1)
        assert r.live.state == "closed" and len(r.types("closed")) == 1
        assert "closed after 20" in caplog.text

    run(go())


def test_a_second_question_in_the_linger_uses_the_same_session(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.turn()
        await r.clock.advance(10)
        await r.live.key_down()
        assert r.connects == 1 and r.live.state == "open"
        await r.clock.advance(60)  # held key: the idle timer is not running
        assert r.live.state == "open"
        await r.live.key_up()
        await settle()
        await r.clock.advance(19)
        assert r.live.state == "lingering"
        await r.clock.advance(1)
        assert r.live.state == "closed"

    run(go())


def test_after_the_idle_close_the_next_key_down_connects_again(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.turn()
        await r.clock.advance(20)
        assert r.live.state == "closed"
        await r.turn()
        assert r.connects == 2 and len(r.sessions) == 2 and r.live.state == "lingering"
        await r.live.close()

    run(go())


# --- tools -------------------------------------------------------------------------------------


def test_only_ask_brain_is_non_blocking() -> None:
    async def noop(args: dict) -> dict:
        return {}

    tools = live.live_tools(
        [spec(n, noop) for n in ("ask_brain", "explain_close", "guide_next", "guide_clear")]
        + [spec("hidden", noop, "brain")]
    )
    assert set(tools) == {"ask_brain", "explain_close", "guide_next", "guide_clear"}
    r = Rig(Path("."), tools=tools)
    declared = {d["name"]: d for d in r.live.interpreter.declarations()}
    assert declared["ask_brain"]["behavior"] == "NON_BLOCKING"
    assert all("behavior" not in declared[n] for n in ("explain_close", "guide_next", "guide_clear"))
    assert declared["guide_next"]["parameters"]["type"] == "OBJECT"


def test_the_voice_has_only_ask_brain_and_the_stop_and_next_controls() -> None:
    from polly_backend.companion import registry

    assert {t.name for t in registry.tools("live")} == {"ask_brain", "explain_close", "guide_next", "guide_clear"}
    assert "ask_brain" in live.SYSTEM_PROMPT and "only carry words" in live.SYSTEM_PROMPT


def test_a_running_brain_extends_the_linger_and_polly_keeps_talking(tmp_path: Path) -> None:
    async def go() -> None:
        release = asyncio.Event()

        async def ask_brain(args: dict) -> dict:
            await release.wait()
            return {"reply": "The sheet has 12 rows. More on screen."}

        script = [
            [
                {"input_text": "read my sheet"},
                {"tool_call": {"id": "c1", "name": "ask_brain", "args": {"task": "read"}}},
            ]
        ]
        r = Rig(tmp_path, script, live.live_tools([spec("ask_brain", ask_brain)]))
        await r.turn()
        # Polly said something and ended her turn while the brain still works.
        spoken = [m["text"] for m in r.types("transcript") if m["role"] == "voice"]
        assert spoken == ["On it."] and r.bytes
        assert r.session.responses == []
        await r.clock.advance(300)
        assert r.live.state == "open" and not r.types("closed")
        release.set()
        await settle()
        _, name, _, scheduling = r.session.responses[0]
        assert (name, scheduling) == ("ask_brain", "WHEN_IDLE")
        spoken = [m["text"] for m in r.types("transcript") if m["role"] == "voice"]
        assert spoken[-1] == "The sheet has 12 rows"
        await r.clock.advance(19)
        assert r.live.state == "lingering"
        await r.clock.advance(1)
        assert r.live.state == "closed"

    run(go())


def test_a_blocking_tool_has_no_scheduling(tmp_path: Path) -> None:
    async def go() -> None:
        async def look(args: dict) -> dict:
            return {"reply": "A spreadsheet."}

        script = [[{"tool_call": {"id": "c1", "name": "look", "args": {}}}]]
        r = Rig(tmp_path, script, live.live_tools([spec("look", look)]))
        await r.turn()
        assert r.session.responses[0][3] is None
        await r.live.close()

    run(go())


def test_an_image_goes_in_before_its_tool_result(tmp_path: Path) -> None:
    async def go() -> None:
        async def look(args: dict) -> dict:
            return {"frame": {"x": 0, "y": 0, "w": 100, "h": 50}, "image": b"JPEGDATA"}

        script = [[{"tool_call": {"id": "c1", "name": "look", "args": {}}}]]
        r = Rig(tmp_path, script, live.live_tools([spec("look", look)]))
        await r.turn()
        order = [e[0] for e in r.session.log if e[0] in ("image", "response")]
        assert order == ["image", "response"]
        assert "image" not in r.session.responses[0][2]
        assert r.session.responses[0][2]["frame"]["w"] == 100
        await r.live.close()

    run(go())


def test_unknown_tool_and_a_failing_tool_answer_with_an_error(tmp_path: Path) -> None:
    async def go() -> None:
        async def boom(args: dict) -> dict:
            raise RuntimeError("it broke")

        script = [
            [
                {"tool_call": {"id": "c1", "name": "nope", "args": {}}},
            ],
            [{"tool_call": {"id": "c2", "name": "boom", "args": {}}}],
        ]
        r = Rig(tmp_path, script, live.live_tools([spec("boom", boom)]))
        await r.turn()
        assert r.session.responses[0][2] == {"error": "unknown tool"}
        await r.turn()
        assert "it broke" in r.session.responses[1][2]["error"]
        assert r.live.state == "lingering"  # a failed tool is no longer running
        await r.live.close()

    run(go())


# --- the transcript ----------------------------------------------------------------------------


def test_the_transcript_holds_words_and_steps_only(tmp_path: Path) -> None:
    async def go() -> None:
        async def look(args: dict) -> dict:
            return {"context": AX_DUMP, "image": b"JPEGDATA"}

        script = [
            [
                {"input_text": "what is "},
                {"input_text": "on screen"},
                {"tool_call": {"id": "c1", "name": "look", "args": {"reason": AX_DUMP}}},
            ]
        ]
        r = Rig(tmp_path, script, live.live_tools([spec("look", look)]))
        await r.turn()
        await r.live.step("Reading the sheet")
        await r.live.close()
        files = list((tmp_path / "transcripts").glob("*.jsonl"))
        assert len(files) == 1
        raw = files[0].read_bytes()
        lines = [json.loads(x) for x in raw.decode("utf-8").splitlines()]
        assert lines[0] == {"role": "user", "text": "what is on screen"}
        assert {x["role"] for x in lines} <= {"user", "polly", "step"}
        assert {"role": "step", "text": "Reading the sheet"} in lines
        assert b"AXButton" not in raw and b"hunter2" not in raw and b"JPEGDATA" not in raw
        assert fake.tone()[:8] not in raw

    run(go())


def test_the_transcript_refuses_other_roles(tmp_path: Path) -> None:
    t = live.Transcript(tmp_path)
    t.add("tool", "AXButton dump")
    t.add("audio", "bytes")
    t.flush()
    assert not t.path.exists()


# --- esc and errors ----------------------------------------------------------------------------


def test_esc_stops_speech_until_the_next_key_down_and_calls_the_brain_cancel(
    tmp_path: Path,
) -> None:
    async def go() -> None:
        cancelled: list[bool] = []
        r = Rig(tmp_path)
        r.live.on_cancel = lambda: cancelled.append(True)
        await r.live.key_down()
        await r.live.cancel()
        assert cancelled == [True] and r.types("interrupted")
        await settle()
        before = len(r.bytes)
        await r.session._events.put({"audio": b"late speech", "output_text": "late"})
        await settle()
        assert len(r.bytes) == before  # dropped
        await r.live.key_down()
        await r.session._events.put({"audio": b"new speech"})
        await settle()
        assert r.bytes[-1] == b"new speech"
        await r.live.close()

    run(go())


def failing(error: BaseException):
    def open_session(system, declarations):
        raise error

    return open_session


@pytest.mark.parametrize(
    ("error", "code", "fragment"),
    [
        (
            LiveUnavailable("no_key", "Add a Gemini API key in Settings to talk."),
            "no_key",
            "API key",
        ),
        (ConnectionRefusedError("refused"), "no_network", "internet"),
        (OSError("getaddrinfo failed"), "no_network", "internet"),
        (RuntimeError("bad request"), "failed", "bad request"),
    ],
)
def test_connect_errors_are_one_plain_line_and_a_retry_is_allowed(
    tmp_path: Path, error, code, fragment
) -> None:
    async def go() -> None:
        r = Rig(tmp_path, open_session=failing(error))
        await r.live.key_down()
        (message,) = r.types("error")
        assert message["code"] == code and fragment in message["message"]
        assert r.live.state == "closed"
        await r.live.key_down()  # the next press tries again; nothing retried by itself
        assert r.connects == 2 and len(r.types("error")) == 2

    run(go())


def test_a_connect_that_hangs_gives_up_with_a_network_line(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setattr(live, "CONNECT_TIMEOUT", 0.05)

    def hang(system, declarations):
        class Hang:
            async def __aenter__(self):
                await asyncio.sleep(3600)

            async def __aexit__(self, *exc):
                return False

        return Hang()

    async def go() -> None:
        r = Rig(tmp_path, open_session=hang)
        await r.live.key_down()
        assert r.types("error")[0]["code"] == "no_network"

    run(go())


def test_the_real_opener_says_so_when_there_is_no_key(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.setenv("POLLY_DATA_DIR", str(tmp_path))  # no stored key from another test
    for name in ("POLLY_GEMINI_API_KEY", "GEMINI_API_KEY", "POLLY_VOICE_FAKE"):
        monkeypatch.delenv(name, raising=False)

    async def go() -> None:
        r = Rig(tmp_path, open_session=live.gemini_open)
        await r.live.key_down()
        (message,) = r.types("error")
        assert message["code"] == "no_key" and "Gemini API key" in message["message"]

    run(go())


# --- the route ---------------------------------------------------------------------------------


def build_app(tmp_path: Path) -> tuple[FastAPI, "wiring.CompanionService"]:
    app = FastAPI()
    manager = SimpleNamespace(store=SimpleNamespace(root=tmp_path))
    svc = wiring.install(app, require_token, manager, fake=True)  # type: ignore[arg-type]
    return app, svc


def turn_on(client: TestClient) -> None:
    auth = {"Authorization": f"Bearer {TOKEN}"}
    assert client.post(
        "/companion/consent", json={"version": CONSENT_VERSION}, headers=auth
    ).is_success
    assert client.put("/companion/settings", json={"enabled": True}, headers=auth).is_success


def test_the_route_is_refused_while_the_companion_is_off(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path)
    url = f"/companion/live?token={TOKEN}"
    with TestClient(app) as c, pytest.raises(WebSocketDisconnect), c.websocket_connect(url):
        pass


def test_the_route_needs_the_token(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path)
    with TestClient(app) as c:
        turn_on(c)
        with (
            pytest.raises(WebSocketDisconnect),
            c.websocket_connect("/companion/live?token=wrong") as ws,
        ):
            ws.receive()


def test_a_fake_conversation_over_the_socket_and_switching_off_closes_it(tmp_path: Path) -> None:
    app, _ = build_app(tmp_path)
    with TestClient(app) as c:
        turn_on(c)
        with c.websocket_connect(f"/companion/live?token={TOKEN}") as ws:
            ws.send_text(json.dumps({"type": "companion.live.keydown"}))
            ws.send_bytes(b"\x00\x01" * 100)
            ws.send_text(json.dumps({"type": "companion.live.keyup"}))
            seen: list[dict] = []
            heard = False
            while True:
                message = ws.receive()
                if message.get("bytes"):
                    heard = True
                    continue
                seen.append(json.loads(message["text"]))
                talked = any(m["type"] == "companion.live.transcript" for m in seen)
                if seen[-1].get("state") == "idle" and talked and heard:
                    break
            texts = [m["text"] for m in seen if m["type"] == "companion.live.transcript"]
            assert "what time is it" in texts[0]
            auth = {"Authorization": f"Bearer {TOKEN}"}
            assert c.put("/companion/settings", json={"enabled": False}, headers=auth).is_success
            closing = ws.receive()
            assert closing["type"] == "websocket.close" and closing["code"] == 1008
        files = list((tmp_path / "companion" / "transcripts").glob("*.jsonl"))
        assert files and b"what time is it" in files[0].read_bytes()


def test_a_model_that_never_answers_is_given_up_on(tmp_path: Path) -> None:
    class Silent(fake.ScriptedLive):
        async def send_activity(self, start: bool) -> None:  # the model hears the key-up and says nothing
            return None

    @contextlib.asynccontextmanager
    async def silent(_system, declarations):
        yield Silent(None, declarations)

    async def go() -> None:
        r = Rig(tmp_path, open_session=silent)
        await r.live.key_down()
        await r.live.key_up()
        await settle()
        await r.clock.advance(30)
        assert not r.types("error")
        await r.clock.advance(20)
        assert [e["code"] for e in r.types("error")] == ["no_answer"]
        assert r.live.state == "closed"

    run(go())


def test_a_tap_with_no_audio_is_padded_muted_and_told(tmp_path: Path) -> None:
    """Gemini refuses a manual activity with no audio (close 1007): a tap is padded with silence,
    its reply is muted and the page hears that nothing was heard."""

    async def go() -> None:
        r = Rig(tmp_path)
        r.live.min_turn_bytes = 9600
        await r.live.key_down()
        await r.live.audio(b"\x00\x01" * 10)
        await r.live.key_up()
        await settle()
        assert any(len(a) >= 6400 for a in r.session.audio), "silence goes in before the end"
        assert [e for e in r.session.log if e[0] == "activity"][-1] == ("activity", "end")
        assert any(m["code"] == "no-audio" for m in r.types("error"))

    run(go())


# --- The lesson window's narration ---------------------------------------------------------------


def test_narrate_says_one_line_and_tells_the_page_when_it_is_said(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        assert await r.live.narrate("ls_1", 2, "Air  speeds up over the top.") is True
        await settle()
        news = [e for e in r.session.log if e[0] == "news"]
        assert len(news) == 1 and news[0][1].endswith("Air speeds up over the top.") and live.NARRATE_NOTE in news[0][1]
        assert r.types("narrated") == [{"type": "companion.live.narrated", "id": "ls_1", "n": 2}]
        assert any(m.get("text") == "Air speeds up over the top." for m in r.types("transcript"))
        assert r.bytes  # her voice was heard
        await r.live.close()

    run(go())


def test_a_new_line_mid_reply_drops_the_old_audio_until_that_reply_ends(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.live.narrate("ls_1", 1, "First line.")
        r.live.lifecycle.speaking()  # still giving the first line when the user presses Next
        await r.live.narrate("ls_1", 2, "Second line.")
        assert r.live._dropping is True
        before = len(r.bytes)
        r.live._on_event({"turn_complete": True})  # the old reply ends: nothing reported for it
        assert r.live._dropping is False and r.live._narrating == ("ls_1", 2)
        await settle()
        assert len(r.bytes) > before
        assert r.types("narrated")[-1] == {"type": "companion.live.narrated", "id": "ls_1", "n": 2}
        await r.live.close()

    run(go())


def test_hush_stops_her_being_heard_and_the_next_line_is_heard_again(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.live.narrate("ls_1", 1, "First line.")
        r.live.lifecycle.speaking()
        await r.live.hush()
        assert r.types("hushed") and r.live._narrating is None and r.live._dropping is True
        r.live._on_event({"turn_complete": True})
        await settle()
        heard = len(r.bytes)
        await r.live.narrate("ls_1", 1, "Again.")
        await settle()
        assert len(r.bytes) > heard
        await r.live.close()

    run(go())


def test_no_narration_while_the_user_holds_the_keys(tmp_path: Path) -> None:
    async def go() -> None:
        r = Rig(tmp_path)
        await r.live.key_down()
        assert await r.live.narrate("ls_1", 1, "x") is False
        assert await r.live.narrate("ls_1", 1, "   ") is False
        await r.live.close()

    run(go())


def test_a_silent_tool_result_is_taken_in_without_a_word(tmp_path: Path) -> None:
    async def lesson_done(args: dict) -> dict:
        return {"status": "done", "answer": "Here it is.", "scheduling": "SILENT"}

    async def go() -> None:
        tools = live.live_tools([spec("ask_brain", lesson_done)])
        r = Rig(tmp_path, [[{"tool_call": {"id": "c1", "name": "ask_brain", "args": {}}}]], tools)
        await r.turn()
        await settle()
        (resp,) = r.session.responses
        assert resp[3] == "SILENT" and "scheduling" not in resp[2]
        said = [m["text"] for m in r.types("transcript") if m.get("role") == "voice"]
        assert said == ["On it."]  # only the line before the tool ran; nothing after
        await r.live.close()

    run(go())
