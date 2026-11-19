"""Clearing a chat empties the conversation, on screen and on disk, and the agent starts afresh."""

import json
import os
import time
from pathlib import Path

import httpx

from conftest import AUTH


def _wait_for_reply(server: str, agent_id: str) -> dict:
    deadline = time.time() + 30
    while time.time() < deadline:
        transcript = httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
        if any(m["role"] == "agent" and m["text"] and not m["streaming"] for m in transcript["messages"]):
            return transcript
        time.sleep(0.2)
    raise AssertionError("no reply")


def test_clearing_a_chat_empties_it_and_the_agent_answers_again(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Wren"}).json()
    agent_id = made["id"]
    try:
        httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": "first thing"})
        _wait_for_reply(server, agent_id)

        cleared = httpx.delete(f"{server}/agents/{agent_id}/messages", headers=AUTH)
        assert cleared.status_code == 200
        assert cleared.json() == {"cleared": True}

        transcript = httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
        assert transcript["messages"] == [] and transcript["activities"] == []
        assert httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json() == []
        saved = Path(os.environ["POLLY_DATA_DIR"]) / "transcripts" / f"{agent_id}.json"
        assert json.loads(saved.read_text())["messages"] == []

        agent = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent_id)
        assert agent["state"] == "idle"

        # The next message opens a new session and is answered.
        httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": "second thing"})
        transcript = _wait_for_reply(server, agent_id)
        assert [m["text"] for m in transcript["messages"] if m["role"] == "user"] == ["second thing"]
    finally:
        httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)


def test_clearing_an_unknown_agent_is_not_found(server: str) -> None:
    assert httpx.delete(f"{server}/agents/agent-nobody/messages", headers=AUTH).status_code == 404
