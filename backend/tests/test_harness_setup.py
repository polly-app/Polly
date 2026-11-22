"""The office's one harness: every agent runs on it, it signs in with its account or an API key,
and its model and effort (Auto by default) reach every agent's session."""

import time

import httpx
import pytest
from conftest import AUTH

from polly_backend.chief import settings_store


@pytest.fixture(autouse=True)
def fresh_setup():
    """Each test starts from no saved setup, and leaves none behind."""
    def clear() -> None:
        value = settings_store._read()
        value.pop("harness", None)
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


def _put(server: str, **body) -> httpx.Response:
    return httpx.put(f"{server}/settings/harness", headers=AUTH, json=body, timeout=60)


def test_setup_starts_on_auto_with_the_account(server: str) -> None:
    got = httpx.get(f"{server}/settings/harness", headers=AUTH).json()
    assert got["harness"] == "test-agent"
    assert got["auth"] == "account" and got["provider"] == "testai"
    assert got["model"] == "auto" and got["effort"] == "auto"
    assert got["setupDone"] is False and got["ready"] is True
    assert got["keys"] == {"testai": {"hasKey": False, "source": None}}

    listed = next(h for h in httpx.get(f"{server}/harnesses", headers=AUTH).json() if h["id"] == "test-agent")
    assert listed["account"] == "Test plan" and listed["signIn"] == "test-agent login"
    assert listed["providers"] == [{"id": "testai", "name": "Test AI", "keysUrl": "", "prefix": "tk-"}]


def test_check_reads_the_models_and_efforts_from_the_harness(server: str) -> None:
    checked = httpx.post(f"{server}/settings/harness/check", headers=AUTH, timeout=60).json()
    assert checked["ok"] is True and checked["problem"] == ""
    setup = checked["setup"]
    assert [(c["value"], c["group"]) for c in setup["models"]] == [("swift-1", "Fast"), ("sage-2", "Deep"), ("sage-3", "Deep")]
    assert [c["value"] for c in setup["efforts"]] == ["low", "medium", "high"]

    # The names outlive the backend: they are read back from the settings file.
    from polly_backend import harness_setup

    harness_setup._seen.clear()
    again = httpx.get(f"{server}/settings/harness", headers=AUTH).json()
    assert [c["name"] for c in again["models"]] == ["Swift 1", "Sage 2", "Sage 3"]


def test_model_and_effort_reach_every_agent(server: str) -> None:
    httpx.post(f"{server}/settings/harness/check", headers=AUTH, timeout=60)
    one = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ines"}).json()
    two = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Taro"}).json()
    try:
        # Auto leaves the harness on its own defaults.
        assert _ask(server, one["id"], "settings") == "model=swift-1 effort=medium"
        assert _put(server, model="sage-3", effort="high").status_code == 200
        # The running session is replaced by one on the new setup.
        assert _ask(server, one["id"], "settings") == "model=sage-3 effort=high"
        assert _ask(server, two["id"], "settings") == "model=sage-3 effort=high"
        # A model the harness does not list goes in the harness's model variable.
        _put(server, model="custom-7")
        assert _ask(server, one["id"], "env TESTAI_MODEL") == "TESTAI_MODEL=custom-7"
        _put(server, model="auto", effort="auto")
        assert _ask(server, one["id"], "env TESTAI_MODEL") == "TESTAI_MODEL=<unset>"
    finally:
        for agent in (one, two):
            httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_an_api_key_is_kept_handed_to_the_harness_and_never_shown(server: str, monkeypatch) -> None:
    monkeypatch.setenv("TESTAI_API_KEY", "")
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Wren"}).json()
    try:
        waiting = _put(server, auth="key").json()
        assert waiting["auth"] == "key" and waiting["ready"] is False
        assert "Test AI API key" in waiting["problem"]
        # Without the key the agents wait, and say why.
        state = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent["id"])
        assert state["state"] == "offline" and "Test AI API key" in state["stateDetail"]

        saved = _put(server, apiKey="tk-secret-123")
        assert "tk-secret-123" not in saved.text
        assert saved.json()["keys"]["testai"] == {"hasKey": True, "source": "file"} and saved.json()["ready"]
        assert "tk-secret-123" not in httpx.get(f"{server}/settings/harness", headers=AUTH).text
        assert _ask(server, agent["id"], "env TESTAI_API_KEY") == "TESTAI_API_KEY=tk-secret-123"
        assert _ask(server, agent["id"], "env TESTAI_BASE_URL") == "TESTAI_BASE_URL=https://test.invalid/v1"

        # Back on the account, the key stays saved but is not handed over.
        back = _put(server, auth="account").json()
        assert back["keys"]["testai"]["hasKey"] is True
        assert _ask(server, agent["id"], "env TESTAI_API_KEY") == "TESTAI_API_KEY=<unset>"
        forgot = _put(server, apiKey="").json()
        assert forgot["keys"]["testai"]["hasKey"] is False
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_setup_done_is_kept_and_bad_choices_are_refused(server: str) -> None:
    assert _put(server, setupDone=True).json()["setupDone"] is True
    assert httpx.get(f"{server}/settings/harness", headers=AUTH).json()["setupDone"] is True
    assert _put(server, harness="no-such-harness").status_code == 400
    assert _put(server, provider="nobody").status_code == 400
    # Kiro signs in with its own account only.
    assert _put(server, harness="kiro", auth="key").status_code == 400


def test_claude_code_lists_current_models_and_never_haiku(server: str) -> None:
    from polly_backend import harness_setup

    got = _put(server, harness="claude-code").json()
    assert [(c["value"], c["name"]) for c in got["models"]] == [
        ("claude-fable-5-2", "Fable 5.2"),
        ("claude-opus-5-5", "Opus 5.5"),
        ("claude-sonnet-5-5", "Sonnet 5.5"),
    ]
    # Chosen by exact id, in Claude Code's own variable; its ACP model setting is left alone.
    _put(server, model="claude-opus-5-5", effort="high")
    plan = harness_setup.run()
    assert plan.env["ANTHROPIC_MODEL"] == "claude-opus-5-5"
    assert plan.env["CLAUDE_CODE_EFFORT_LEVEL"] == "high"
    assert "model" not in plan.choices
    # Haiku is never offered, chosen or typed.
    refused = _put(server, model="claude-haiku-4-5")
    assert refused.status_code == 400 and "Haiku" in refused.json()["detail"]
    assert _put(server, model="haiku").status_code == 400
    # On another provider's address there is no list: Auto, or a model typed by name.
    other = _put(server, auth="key", provider="zai").json()
    assert other["models"] == []
