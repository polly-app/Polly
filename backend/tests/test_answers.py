"""How agents answer: the words and length the user chose reach every agent (in the first prompt,
and once more after a change), and harness turns are mapped into the chat the same way for
every harness: steps without titles, edits, raw output, links, refusals and empty turns."""

import time

import httpx
import pytest
from conftest import AUTH

from polly_backend.chief import settings_store


@pytest.fixture(autouse=True)
def fresh_style():
    def clear() -> None:
        value = settings_store._read()
        value.pop("answers", None)
        settings_store._write(value)

    clear()
    yield
    clear()


def _ask(server: str, agent_id: str, text: str) -> str:
    seen = len(httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json())
    httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": text})
    deadline = time.time() + 30
    while time.time() < deadline:
        new = httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json()[seen:]
        done = [m for m in new if m["role"] == "agent" and not m["streaming"]]
        if done:
            return done[-1]["text"]
        time.sleep(0.1)
    raise AssertionError(f"no answer to {text!r}")


def _idle(server: str, agent_id: str) -> dict:
    deadline = time.time() + 30
    while time.time() < deadline:
        agent = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent_id)
        if agent["state"] != "working":
            return httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
        time.sleep(0.1)
    raise AssertionError("still working")


def test_the_style_starts_simple_and_balanced(server: str) -> None:
    got = httpx.get(f"{server}/settings/answers", headers=AUTH).json()
    assert got == {"words": "simple", "length": "balanced", "steps": True, "thinking": True}
    changed = httpx.put(f"{server}/settings/answers", headers=AUTH, json={"length": "short", "thinking": False}).json()
    assert changed == {"words": "simple", "length": "short", "steps": True, "thinking": False}
    assert httpx.put(f"{server}/settings/answers", headers=AUTH, json={"words": "loud"}).status_code == 422


def test_agents_are_told_in_the_first_prompt_and_again_after_a_change(server: str) -> None:
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Pia"}).json()
    try:
        first = _ask(server, agent["id"], "how to answer")
        assert first.startswith("- Write for someone who is not technical") and "- Make replies" in first
        # Nothing changed: the next message carries no note.
        assert _ask(server, agent["id"], "how to answer") == "nothing"
        httpx.put(f"{server}/settings/answers", headers=AUTH, json={"words": "technical", "length": "detailed"})
        again = _ask(server, agent["id"], "how to answer")
        assert again.startswith("- The user is technical") and "- Give full replies" in again
        assert _ask(server, agent["id"], "how to answer") == "nothing"
        # Steps and thinking are the chat's: changing them tells the agent nothing.
        httpx.put(f"{server}/settings/answers", headers=AUTH, json={"steps": False})
        assert _ask(server, agent["id"], "how to answer") == "nothing"
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_steps_edits_output_and_links_are_mapped(server: str) -> None:
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Tom"}).json()
    try:
        reply = _ask(server, agent["id"], "work")
        assert reply == "[notes.md](file:///tmp/notes.md)"
        transcript = _idle(server, agent["id"])
        shell = next(a for a in transcript["activities"] if a["id"] == "tool-w1")
        assert shell["title"] == "Ran a command" and shell["tool"] == "execute" and shell["status"] == "done"
        assert shell["detail"] == "$ ls -la\na.txt\nb.txt"
        edit = next(a for a in transcript["activities"] if a["id"] == "tool-w2")
        assert edit["title"] == "Edit notes.md" and edit["tool"] == "edit"
        assert edit["detail"] == "/tmp/notes.md: +3 −2 lines" and edit["files"] == ["/tmp/notes.md"]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


@pytest.mark.parametrize(("said", "title"), [("refuse", "Declined to answer"), ("silent", "No reply")])
def test_a_turn_without_an_answer_says_so(server: str, said: str, title: str) -> None:
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Kim"}).json()
    try:
        httpx.post(f"{server}/agents/{agent['id']}/messages", headers=AUTH, json={"text": said})
        deadline = time.time() + 30
        notes: list[dict] = []
        while time.time() < deadline and not notes:
            transcript = httpx.get(f"{server}/agents/{agent['id']}/transcript", headers=AUTH).json()
            notes = [a for a in transcript["activities"] if a["title"] == title]
            time.sleep(0.1)
        assert notes and notes[0]["status"] == "failed" and "Test agent" in notes[0]["detail"]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_tool_output_loses_its_code_fence() -> None:
    from polly_backend.agents.session import _unfence

    assert _unfence("```console\na.txt\nb.txt\n```") == "a.txt\nb.txt"
    assert _unfence("plain output") == "plain output"
    assert _unfence("```\nonly an opening fence") == "```\nonly an opening fence"
