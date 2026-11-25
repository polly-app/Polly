"""Each agent carries when its chat last had a message, so the tablet can put recent chats first.
It is worked out from the conversation and never saved with the agent."""

import json
import os
import time
from pathlib import Path

import httpx
from conftest import AUTH


def _agent(server: str, agent_id: str) -> dict:
    return next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent_id)


def test_a_message_sets_last_chat_at_and_it_is_not_saved(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Lark"}).json()
    agent_id = made["id"]
    try:
        assert made["lastChatAt"] == 0
        before = time.time()
        httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": "hello"})
        deadline = time.time() + 10
        while _agent(server, agent_id)["lastChatAt"] == 0 and time.time() < deadline:
            time.sleep(0.1)
        assert _agent(server, agent_id)["lastChatAt"] >= before - 1

        saved = json.loads((Path(os.environ["POLLY_DATA_DIR"]) / "agents.json").read_text())
        row = next(a for a in saved["agents"] if a["id"] == agent_id)
        assert "lastChatAt" not in row
    finally:
        httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)
