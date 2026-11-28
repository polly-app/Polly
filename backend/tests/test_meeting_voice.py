"""The meeting agent's voice (spec meeting-agent-voice): what the meeting voice is told, asks
handed to the meeting session in the talker's name (never the agent's main chat), each spoken line
back to the page and into the record, the floor marking turns, and a new turn cutting the voice
off. Runs on `POLLY_VOICE_FAKE=1` (the stand-in live session) end to end."""

import asyncio
import json
import math
import secrets
import struct
import time
from pathlib import Path

import httpx
import pytest
from conftest import AUTH, TOKEN

from polly_backend.chief import fake_live, voice
from polly_backend.chief.contract import Agent, Desk
from polly_backend.meetings.models import Attachment, MeetingRecord, Person


def _record() -> MeetingRecord:
    record = MeetingRecord(id="0123456789abcdef", title="Launch review")
    record.goal = "Agree the launch date."
    record.agenda = ["Numbers", "Date"]
    record.people = [Person(id="p1", name="Maya"), Person(id="p2", name="Theo")]
    record.host_id = "p1"
    record.screens = ["Board: Timeline", "Empty", "Theo's shared screen", "Empty"]
    record.attachments = [Attachment(kind="space", ref="s1", label="Q3 numbers")]
    return record


def test_the_meeting_voice_is_told_the_brief_the_room_and_the_rules() -> None:
    text = voice.meeting_instruction("Ava", _record())
    assert "heard by everyone" in text and "Use only what the host attached" in text and "Q3 numbers" in text
    assert "Agree the launch date." in text and "Numbers" in text
    assert "Maya (host), Theo" in text and "screen 1: Board: Timeline" in text and "screen 3: Theo's shared screen" in text
    assert "Never read out long text" in text and "one- or two-sentence wrap-up" in text and "Putting a timeline" in text
    update = voice.room_update(_record(), "Theo")
    assert update.startswith("Room update (not a question). Theo is talking to you now.") and "screen 2: Empty" in update
    tool = voice.meeting_tool("Ava")
    assert tool["name"] == "tell_agent" and "Ava" in tool["description"] and "meeting" in tool["description"]


class _Hub:
    def __init__(self) -> None:
        self.queues: list[asyncio.Queue[dict]] = []

    def subscribe(self):
        q: asyncio.Queue[dict] = asyncio.Queue()
        self.queues.append(q)
        return q, lambda: self.queues.remove(q)

    def publish(self, event: dict) -> None:
        for q in list(self.queues):
            q.put_nowait(event)


class _Meetings:
    """The meeting service as the voice uses it: asks answered on the hub, lines kept."""

    def __init__(self, hub: _Hub) -> None:
        self.hub = hub
        self.asks: list[tuple[str, str, str]] = []
        self.lines: list[tuple[str, str, str]] = []

    def get(self, _mid: str) -> MeetingRecord:
        return _record()

    def ask(self, mid: str, sender: str, name: str, text: str) -> dict:
        self.asks.append((sender, name, text))
        ask_id = f"ask-{len(self.asks)}"
        asyncio.get_running_loop().call_later(0.05, self.hub.publish, {"type": "meeting.agent.answer", "meetingId": mid, "askId": ask_id, "text": f"Done: {text}. Timeline on screen 2."})
        return {"askId": ask_id, "queued": False, "position": 0}

    def voice_line(self, mid: str, sender: str, name: str, text: str) -> None:
        self.lines.append((sender, name, text))


class _Service:
    """The agent engine: only its event stream is used; its main chat must stay untouched."""

    def __init__(self, hub: _Hub) -> None:
        self.subscribe = hub.subscribe
        self.sent: list[str] = []

    async def send_message(self, agent_id: str, text: str) -> None:
        self.sent.append(text)


def _pcm(seconds: float, hz: float = 300.0) -> bytes:
    n = int(16000 * seconds)
    return b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * hz * i / 16000))) for i in range(n))


def test_a_spoken_ask_goes_to_the_meeting_session_in_the_talkers_name() -> None:
    async def run():
        hub = _Hub()
        meetings = _Meetings(hub)
        service = _Service(hub)
        agent = Agent(id="ava", name="Ava", desk=Desk(level=1, index=0))
        sent: list[dict] = []
        audio: list[bytes] = []
        plan = voice.LivePlan(voice.meeting_instruction("Ava", _record()), voice.meeting_tool("Ava"), manual_turns=True)
        lives: list[fake_live.FakeLive] = []

        import contextlib

        @contextlib.asynccontextmanager
        async def connect(a):
            async with fake_live.connect(a, plan) as live:
                lives.append(live)
                yield live

        async def send_json(m: dict) -> None:
            sent.append(m)

        async def send_bytes(b: bytes) -> None:
            audio.append(b)

        async def incoming():
            yield {"type": "voice.context", "talker": {"id": "p2", "name": "Theo"}}
            yield {"type": "voice.activity", "on": True}
            for _ in range(5):
                yield _pcm(0.1)
            yield {"type": "voice.activity", "on": False}
            # Wait for the wrap-up to start, then take the floor again: it is cut off.
            def wrapping_up() -> bool:
                states = [m["state"] for m in sent if m.get("type") == "voice.state"]
                return "thinking" in states and states[-1] == "speaking" and len(audio) > 3

            while not wrapping_up():
                await asyncio.sleep(0.02)
            yield {"type": "voice.activity", "on": True}
            while not any(m.get("type") == "voice.interrupted" for m in sent):
                await asyncio.sleep(0.02)

        interp = voice.MeetingInterpreter(service, agent, connect, send_json, send_bytes, meetings, "0123456789abcdef")  # type: ignore[arg-type]
        await asyncio.wait_for(interp.run(incoming()), 15)
        return meetings, service, sent, audio, lives[0]

    meetings, service, sent, audio, live = asyncio.run(run())
    assert sent[0]["type"] == "voice.ready" and sent[0]["mode"] == "meeting" and sent[0]["agentName"] == "Ava"
    # The room update reached the live session with who is talking.
    assert live.context and "Theo is talking to you now." in live.context[0]
    # Handed to the meeting session in Theo's name; the agent's own chat never saw it.
    assert meetings.asks == [("p2", "Theo", "hire me a researcher")]
    assert service.sent == []
    lines = [(m["role"], m["name"], m["text"]) for m in sent if m["type"] == "voice.line"]
    assert lines[0] == ("user", "Theo", "hire me a researcher")
    assert lines[1] == ("voice", "Ava", "On it.")
    assert lines[2][0] == "voice" and lines[2][2].startswith("Done: hire me a researcher")
    assert meetings.lines == [(m_from, name, text) for m_from, name, text in [("p2", "Theo", lines[0][2]), ("ava", "Ava", lines[1][2]), ("ava", "Ava", lines[2][2])]]
    states = [m["state"] for m in sent if m["type"] == "voice.state"]
    assert states[:3] == ["listening", "speaking", "thinking"] and "speaking" in states[3:]
    # Cut off: far less than the 2.5 s wrap-up went out.
    spoken = sum(len(b) for b in audio)
    assert any(m["type"] == "voice.interrupted" for m in sent) and spoken < int(24000 * 2 * 2.4)


# --- The real socket, with the stand-in live session -----------------------------------------------


def _wait(check, timeout: float = 20.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


@pytest.fixture
def meeting(server: str, tmp_path: Path, monkeypatch):
    monkeypatch.setenv("POLLY_BACKEND_URL", server)
    monkeypatch.setenv("POLLY_VOICE_FAKE", "1")
    monkeypatch.setenv("POLLY_VOICE_FAKE_SAYS", "put the timeline on screen 2")
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ava"}).json()
    mid = secrets.token_hex(8)
    base = f"{server}/meetings/{mid}"
    httpx.post(f"{server}/meetings", headers=AUTH, json={"id": mid, "title": "Launch review"})
    httpx.put(f"{base}/room", headers=AUTH, json={"people": [{"id": "p1", "name": "Maya"}, {"id": "p2", "name": "Theo"}], "screens": ["Empty"] * 4, "hostId": "p1"})
    httpx.post(f"{base}/agent", headers=AUTH, json={"agentId": made["id"]})
    _wait(lambda: httpx.get(base, headers=AUTH).json()["agentState"] == "Ready")
    yield {"mid": mid, "base": base, "agent": made}
    httpx.post(f"{base}/end", headers=AUTH)
    httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_the_voice_socket_in_meeting_mode_end_to_end(server: str, meeting) -> None:
    from websockets.sync.client import connect

    url = server.replace("http", "ws") + f"/voice?token={TOKEN}&mode=meeting&meetingId={meeting['mid']}"
    frames: list[dict] = []
    audio = 0
    with connect(url) as ws:
        ready = json.loads(ws.recv(timeout=5))
        assert ready["type"] == "voice.ready" and ready["mode"] == "meeting" and ready["agentName"] == "Ava"
        ws.send(json.dumps({"type": "voice.context", "talker": {"id": "p2", "name": "Theo"}}))
        ws.send(json.dumps({"type": "voice.activity", "on": True}))
        for _ in range(6):
            ws.send(_pcm(0.1))
        ws.send(json.dumps({"type": "voice.activity", "on": False}))
        end = time.monotonic() + 30
        while time.monotonic() < end:
            m = ws.recv(timeout=30)
            if isinstance(m, bytes):
                audio += len(m)
                continue
            frames.append(json.loads(m))
            if frames[-1] == {"type": "voice.state", "state": "listening"} and any(f["type"] == "voice.instruction" for f in frames):
                break
        ws.send(json.dumps({"type": "voice.stop"}))
    assert audio > 24000 * 2 * 2  # the "On it." line and the wrap-up
    lines = [(f["role"], f["name"], f["text"]) for f in frames if f["type"] == "voice.line"]
    assert lines[0] == ("user", "Theo", "put the timeline on screen 2") and lines[1] == ("voice", "Ava", "On it.")
    assert lines[2][0] == "voice" and lines[2][2].startswith("Answer: put the timeline on screen 2")

    record = httpx.get(meeting["base"], headers=AUTH).json()
    ask = record["asks"][-1]
    assert (ask["from"], ask["name"], ask["text"], ask["state"]) == ("p2", "Theo", "put the timeline on screen 2", "answered")
    spoken = [(c["name"], c["text"]) for c in record["chat"] if c["voice"]]
    assert spoken[0] == ("Theo", "put the timeline on screen 2") and ("Ava", "On it.") in spoken
    # The agent's main chat never heard of it.
    history = httpx.get(f"{server}/agents/{meeting['agent']['id']}/messages", headers=AUTH)
    assert history.status_code != 200 or "screen 2" not in history.text


def test_the_voice_socket_refuses_a_meeting_without_its_agent(server: str, monkeypatch) -> None:
    from websockets.sync.client import connect

    monkeypatch.setenv("POLLY_VOICE_FAKE", "1")
    with connect(server.replace("http", "ws") + f"/voice?token={TOKEN}&mode=meeting&meetingId=feedfacefeedface") as ws:
        assert json.loads(ws.recv(timeout=3))["code"] == "no_meeting"
    mid = secrets.token_hex(8)
    httpx.post(f"{server}/meetings", headers=AUTH, json={"id": mid, "title": "Empty"})
    with connect(server.replace("http", "ws") + f"/voice?token={TOKEN}&mode=meeting&meetingId={mid}") as ws:
        assert json.loads(ws.recv(timeout=3))["code"] == "no_agent"
    httpx.post(f"{server}/meetings/{mid}/end", headers=AUTH)


def test_opening_the_live_session_tries_again_after_a_timed_out_handshake(monkeypatch):
    """A handshake that timed out is tried again (twice, short pauses), and the page hears `connecting`."""
    import contextlib

    from polly_backend.chief import voice as voice_mod

    monkeypatch.setattr(voice_mod.asyncio, "sleep", _no_sleep)
    tries = {"n": 0}

    @contextlib.asynccontextmanager
    async def flaky(agent):
        tries["n"] += 1
        if tries["n"] < 3:
            raise TimeoutError("timed out during opening handshake")
        yield object()

    sent: list[dict] = []

    async def send_json(m):
        sent.append(m)

    async def send_bytes(b):
        return None

    interp = voice_mod.Interpreter.__new__(voice_mod.Interpreter)
    interp.connect = flaky
    interp.agent = None
    interp.send_json = send_json
    interp._state = ""

    async def go():
        async with contextlib.AsyncExitStack() as stack:
            return await interp._open_live(stack)

    import asyncio

    assert asyncio.run(go()) is not None
    assert tries["n"] == 3
    assert {"type": "voice.state", "state": "connecting"} in sent


def test_opening_the_live_session_gives_up_after_three_tries(monkeypatch):
    import asyncio
    import contextlib

    import pytest

    from polly_backend.chief import voice as voice_mod

    monkeypatch.setattr(voice_mod.asyncio, "sleep", _no_sleep)

    @contextlib.asynccontextmanager
    async def down(agent):
        raise TimeoutError("timed out during opening handshake")
        yield  # pragma: no cover

    async def send_json(m):
        return None

    interp = voice_mod.Interpreter.__new__(voice_mod.Interpreter)
    interp.connect = down
    interp.agent = None
    interp.send_json = send_json
    interp._state = ""

    async def go():
        async with contextlib.AsyncExitStack() as stack:
            await interp._open_live(stack)

    with pytest.raises(TimeoutError):
        asyncio.run(go())


async def _no_sleep(_s):
    return None
