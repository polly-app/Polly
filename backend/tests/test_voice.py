import asyncio
import contextlib
import json
import os
import stat
from pathlib import Path

import httpx
from conftest import AUTH, TOKEN

from polly_backend.chief import settings_store, voice
from polly_backend.chief.contract import AgentCreate
from polly_backend.chief.fake.store import FakeAgentStore, Turn


class FakeLive:
    """Stands in for the Gemini Live session: plays a script of events, records what it is sent."""

    def __init__(self, script: list[dict]) -> None:
        self.script = script
        self.audio: list[bytes] = []
        self.responses: list[tuple[str, str, dict]] = []
        self.responded = asyncio.Event()

    async def send_audio(self, pcm: bytes) -> None:
        self.audio.append(pcm)

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        self.responses.append((call_id, name, response))
        self.responded.set()

    async def events(self):
        for event in self.script:
            yield event
            if "tool_call" in event:
                await self.responded.wait()
        await asyncio.sleep(3600)


def run_interpreter(script: list[dict], responder, mic: list[bytes] = ()):  # type: ignore[assignment]
    async def run():
        store = FakeAgentStore()
        agent = store.create_agent(AgentCreate(name="Rhea"))
        store.set_responder(agent.id, responder)
        live = FakeLive(script)
        sent_json: list[dict] = []
        sent_bytes: list[bytes] = []

        @contextlib.asynccontextmanager
        async def connect(_agent):
            yield live

        async def send_json(m: dict) -> None:
            sent_json.append(m)

        async def send_bytes(b: bytes) -> None:
            sent_bytes.append(b)

        async def incoming():
            for chunk in mic:
                yield chunk
            # The page stays connected until the scripted conversation has played out.
            while not any(
                m == {"type": "voice.state", "state": "listening"} for m in sent_json[2:]
            ):
                await asyncio.sleep(0.01)

        interpreter = voice.Interpreter(store, agent, connect, send_json, send_bytes)
        await asyncio.wait_for(interpreter.run(incoming()), 10)
        return store, agent, live, sent_json, sent_bytes

    return asyncio.run(run())


def test_instruction_goes_to_the_agent_and_a_short_reply_comes_back() -> None:
    async def responder(turn: Turn) -> None:
        await turn.say("I found three papers and put the summary in the doc.", delay=0)

    script = [
        {"input_text": "ask her to find papers"},
        {
            "tool_call": {
                "id": "c1",
                "name": "tell_agent",
                "args": {"instruction": "Find papers on X."},
            }
        },
        {"audio": b"\x01\x02", "output_text": "She found three papers."},
        {"turn_complete": True},
    ]
    store, agent, live, sent_json, sent_bytes = run_interpreter(
        script, responder, mic=[b"mic1", b"mic2"]
    )

    # The microphone audio reached the live session untouched.
    assert live.audio == [b"mic1", b"mic2"]
    # The instruction arrived as an ordinary chat message, and the agent answered in the chat.
    history = store.history(agent.id)
    assert [(m.role, m.text) for m in history] == [
        ("user", "Find papers on X."),
        ("agent", "I found three papers and put the summary in the doc."),
    ]
    # The voice model got the reply to speak about.
    call_id, name, response = live.responses[0]
    assert (call_id, name) == ("c1", "tell_agent")
    assert response == {
        "reply": "I found three papers and put the summary in the doc.",
        "state": "idle",
    }
    # The page heard the speech and saw the states in order.
    assert sent_bytes == [b"\x01\x02"]
    states = [m["state"] for m in sent_json if m["type"] == "voice.state"]
    assert states == ["listening", "thinking", "speaking", "listening"]
    assert sent_json[0]["type"] == "voice.ready" and sent_json[0]["agentName"] == "Rhea"
    assert {
        "type": "voice.transcript",
        "role": "user",
        "text": "ask her to find papers",
    } in sent_json


def test_long_output_is_cut_and_marked_as_on_screen() -> None:
    long_reply = "word " * 2000

    async def responder(turn: Turn) -> None:
        await turn.say(long_reply, delay=0)

    script = [
        {"tool_call": {"id": "c1", "name": "tell_agent", "args": {"instruction": "Write it all."}}},
        {"turn_complete": True},
    ]
    store, agent, live, _, _ = run_interpreter(script, responder)
    response = live.responses[0][2]
    assert len(response["reply"]) <= voice.REPLY_LIMIT + 4
    assert "on the screen" in response["note"]
    # The full text is still in the chat.
    assert len(store.history(agent.id)[-1].text) == len(long_reply)


def test_an_agent_that_needs_the_user_says_so() -> None:
    async def responder(turn: Turn) -> None:
        await turn.ask("Deploy now?")

    script = [
        {"tool_call": {"id": "c1", "name": "tell_agent", "args": {"instruction": "Deploy."}}},
        {"turn_complete": True},
    ]
    _, _, live, _, _ = run_interpreter(script, responder)
    response = live.responses[0][2]
    assert response["state"] == "needs_you" and "approval" in response["note"]


def test_the_system_instruction_forbids_reading_long_text() -> None:
    store = FakeAgentStore()
    agent = store.create_agent(AgentCreate(name="Rhea"))
    text = voice.system_instruction(agent)
    assert "one or two" in text and "Never read out long text" in text and "tell_agent" in text
    assert voice.tool_declaration()["parameters"]["required"] == ["instruction"]


def test_voice_socket_without_a_key_explains(server: str) -> None:
    from websockets.sync.client import connect

    chief = next(
        a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["role"] == "chief"
    )
    with connect(
        server.replace("http", "ws") + f"/voice?token={TOKEN}&agentId={chief['id']}"
    ) as ws:
        message = json.loads(ws.recv(timeout=3))
    assert message["type"] == "voice.error" and message["code"] == "no_key"


def test_the_key_is_stored_privately_and_never_returned(server: str) -> None:
    r = httpx.put(f"{server}/settings/voice", headers=AUTH, json={"apiKey": "secret-key-123"})
    assert r.status_code == 200 and r.json()["hasKey"] is True and r.json()["source"] == "file"
    assert "secret-key-123" not in r.text
    assert "secret-key-123" not in httpx.get(f"{server}/settings/voice", headers=AUTH).text
    path = Path(os.environ["POLLY_DATA_DIR"]) / "settings.json"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert settings_store.api_key() == ("secret-key-123", "file")
    cleared = httpx.put(f"{server}/settings/voice", headers=AUTH, json={"apiKey": "", "model": "m"})
    assert cleared.json()["hasKey"] is False and cleared.json()["model"] == "m"
    assert httpx.get(f"{server}/settings/voice").status_code == 401
