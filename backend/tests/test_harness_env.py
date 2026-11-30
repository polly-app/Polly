"""What a harness process inherits: never Polly's own secrets (the token that unlocks every backend
route, the companion's native secret, the keys of the services Polly calls itself), while the
chosen provider's key, the search path and the tool servers' own token still get through."""

import time

import httpx
import pytest
from conftest import AUTH, TOKEN

from polly_backend import harnesses
from polly_backend.chief import settings_store

SECRETS = {
    "POLLY_GEMINI_API_KEY": "polly-gemini-secret",
    "GEMINI_API_KEY": "gemini-secret",
    "GOOGLE_API_KEY": "google-secret",
    "DAYTONA_API_KEY": "daytona-secret",
    "COMPOSIO_API_KEY": "composio-secret",
    "POLLY_FIGMA_TOKEN": "figma-secret",
    "POLLY_COMPANION_NATIVE_SECRET": "native-secret",
}


@pytest.fixture(autouse=True)
def fresh_setup():
    """Each test starts from no saved harness setup, and leaves none behind."""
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


def test_secret_list_covers_the_token_and_every_service_key() -> None:
    assert set(SECRETS) | {"POLLY_TOKEN"} <= set(harnesses.SECRET_ENV)


def test_harness_env_drops_polly_secrets_but_keeps_a_providers_own_variable(monkeypatch) -> None:
    monkeypatch.setenv("POLLY_TOKEN", "the-token")
    monkeypatch.setenv("GEMINI_API_KEY", "users-gemini-key")
    monkeypatch.setenv("DAYTONA_API_KEY", "daytona-secret")
    monkeypatch.setenv("HOME_GROWN", "kept")
    plain = next(h for h in harnesses.HARNESSES if h.id == "test-agent")
    gemini_cli = harnesses.Harness(
        id="gemini-like",
        name="Gemini-like",
        requires="true",
        command=["true"],
        docs="",
        providers=(harnesses.Provider(id="g", name="G", env=("GEMINI_API_KEY",)),),
    )

    env = harnesses.harness_env(plain, {"TESTAI_API_KEY": "tk-1", "HOME_GROWN": None})
    assert "POLLY_TOKEN" not in env and "GEMINI_API_KEY" not in env and "DAYTONA_API_KEY" not in env
    assert env["TESTAI_API_KEY"] == "tk-1" and "HOME_GROWN" not in env
    assert env["PATH"] == harnesses.search_path()

    # A harness that signs in with one of these variables still gets it; the rest stay out.
    env = harnesses.harness_env(gemini_cli)
    assert env["GEMINI_API_KEY"] == "users-gemini-key"
    assert "POLLY_TOKEN" not in env and "DAYTONA_API_KEY" not in env and env["HOME_GROWN"] == "kept"


def test_a_staff_harness_gets_no_polly_secrets_but_keeps_its_key_and_path(server: str, monkeypatch) -> None:
    for name, value in SECRETS.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("TESTAI_API_KEY", "")
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Noor"}).json()
    try:
        assert _ask(server, agent["id"], "env POLLY_TOKEN") == "POLLY_TOKEN=<unset>"
        for name in SECRETS:
            assert _ask(server, agent["id"], f"env {name}") == f"{name}=<unset>"
        assert _ask(server, agent["id"], "env PATH") == f"PATH={harnesses.search_path()}"

        # The chosen provider's key is handed over on purpose.
        put = httpx.put(f"{server}/settings/harness", headers=AUTH, json={"auth": "key", "apiKey": "tk-env-9"}, timeout=60)
        assert put.status_code == 200
        assert _ask(server, agent["id"], "env TESTAI_API_KEY") == "TESTAI_API_KEY=tk-env-9"
        assert _ask(server, agent["id"], "env POLLY_TOKEN") == "POLLY_TOKEN=<unset>"
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_the_chief_has_no_token_yet_its_tool_server_still_calls_the_backend(server: str) -> None:
    chief = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["role"] == "chief")
    assert TOKEN
    assert _ask(server, chief["id"], "env POLLY_TOKEN") == "POLLY_TOKEN=<unset>"

    before = {a["id"] for a in httpx.get(f"{server}/agents", headers=AUTH).json()}
    reply = _ask(server, chief["id"], "hire a researcher")
    hired = [a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] not in before]
    try:
        assert len(hired) == 1 and hired[0]["name"] in reply
    finally:
        for a in hired:
            httpx.delete(f"{server}/agents/{a['id']}", headers=AUTH)
