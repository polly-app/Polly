"""Where an agent works: a folder of its own by default, or a folder the user chose. The harness
is started in it, a change starts a new session there, and new agents can get a default."""

import os
import tempfile
import time
from pathlib import Path

import httpx

from conftest import AUTH


def _ask_where(server: str, agent_id: str) -> str:
    """Sends "where are you" and returns the fake agent's answer: the session's folder and the
    process's, as "In <cwd> | <getcwd>"."""
    seen = len(httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json())
    httpx.post(f"{server}/agents/{agent_id}/messages", headers=AUTH, json={"text": "where are you"})
    deadline = time.time() + 30
    while time.time() < deadline:
        messages = httpx.get(f"{server}/agents/{agent_id}/messages", headers=AUTH).json()[seen:]
        done = [m["text"] for m in messages if m["role"] == "agent" and m["text"].startswith("In ") and not m["streaming"]]
        if done:
            return done[-1]
        time.sleep(0.2)
    raise AssertionError("no answer")


def _project() -> Path:
    return Path(tempfile.mkdtemp(prefix="polly-project-")).resolve()


def test_an_agent_works_in_its_own_folder_by_default(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Moss"}).json()
    try:
        own = Path(os.environ["POLLY_DATA_DIR"]) / "workspaces" / made["id"]
        assert made["folder"] == ""
        assert Path(made["workFolder"]).resolve() == own.resolve()
        assert _ask_where(server, made["id"]) == f"In {made['workFolder']} | {own.resolve()}"
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_a_chosen_folder_is_where_the_harness_runs_and_a_change_moves_it(server: str) -> None:
    first, second = _project(), _project()
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Fern", "folder": str(first)}).json()
    try:
        assert made["folder"] == str(first) and made["workFolder"] == str(first)
        assert _ask_where(server, made["id"]) == f"In {first} | {first}"

        moved = httpx.patch(f"{server}/agents/{made['id']}", headers=AUTH, json={"folder": str(second)})
        assert moved.status_code == 200 and moved.json()["folder"] == str(second)
        # The old session ended: the next message is answered from the new folder.
        assert _ask_where(server, made["id"]) == f"In {second} | {second}"
        # The conversation stays.
        texts = [m["text"] for m in httpx.get(f"{server}/agents/{made['id']}/messages", headers=AUTH).json() if m["role"] == "user"]
        assert texts == ["where are you", "where are you"]

        back = httpx.patch(f"{server}/agents/{made['id']}", headers=AUTH, json={"folder": ""}).json()
        assert back["folder"] == "" and back["workFolder"].endswith(f"workspaces/{made['id']}")

        recent = httpx.get(f"{server}/settings/folders", headers=AUTH).json()["recentFolders"]
        assert recent[:2] == [str(second), str(first)]
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_folders_that_cannot_be_used_are_refused(server: str) -> None:
    for folder in ["relative/path", "/no/such/folder/here", "/", str(Path.home()), os.environ["POLLY_DATA_DIR"]]:
        answer = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Nope", "folder": folder})
        assert answer.status_code == 400, folder
        assert answer.json()["detail"]


def test_a_folder_that_is_gone_stops_the_turn_with_a_reason(server: str) -> None:
    project = _project()
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ash", "folder": str(project)}).json()
    try:
        project.rmdir()
        httpx.post(f"{server}/agents/{made['id']}/messages", headers=AUTH, json={"text": "hello"})
        deadline = time.time() + 30
        while time.time() < deadline:
            agent = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == made["id"])
            if agent["state"] == "stuck":
                break
            time.sleep(0.2)
        assert agent["state"] == "stuck" and "is gone" in agent["stateDetail"]
        # Nothing was made in its own folder instead.
        assert not any((Path(os.environ["POLLY_DATA_DIR"]) / "workspaces" / made["id"]).glob("*"))
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_new_agents_get_the_default_folder(server: str) -> None:
    project = _project()
    try:
        bad = httpx.put(f"{server}/settings/folders", headers=AUTH, json={"defaultFolder": "/no/such/folder"})
        assert bad.status_code == 400
        saved = httpx.put(f"{server}/settings/folders", headers=AUTH, json={"defaultFolder": str(project)}).json()
        assert saved["defaultFolder"] == str(project)

        plain = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Reed"}).json()
        own = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Sage", "folder": ""}).json()
        assert plain["folder"] == str(project)
        assert own["folder"] == ""
        for a in (plain, own):
            httpx.delete(f"{server}/agents/{a['id']}", headers=AUTH)
    finally:
        httpx.put(f"{server}/settings/folders", headers=AUTH, json={"defaultFolder": ""})
