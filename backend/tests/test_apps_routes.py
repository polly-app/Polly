"""Connected apps over HTTP, on the real app with the stand-in client: the routes, the link
flow, an agent's tool call from ask to answer, and the agents' tool server over real stdio."""

import json
import os
import stat
import subprocess
import sys
import threading
from pathlib import Path

# The stand-in client, set before the app is first imported (the `server` fixture does that).
os.environ["POLLY_APPS_FAKE"] = "1"
os.environ["POLLY_APPS_FAKE_LINKED"] = "gmail,notion"
os.environ["POLLY_APPS_FAKE_LINK_SECONDS"] = "0.1"
for _name in ("COMPOSIO_API_KEY", "POLLY_COMPOSIO_API_KEY"):
    os.environ.pop(_name, None)

import httpx
import pytest
from conftest import AUTH, TOKEN
from fastapi import FastAPI
from fastapi.testclient import TestClient
from test_chief import wait_for

from polly_backend.agents.events import EventHub
from polly_backend.agents.manager import AgentManager
from polly_backend.agents.models import Approval, ApprovalOption
from polly_backend.agents.store import StaffStore
from polly_backend.apps import wiring
from polly_backend.apps.settings import ClientProvider

SECRET = "ck_test_do_not_show_1234567890"


def hire(server: str, name: str) -> str:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": name})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def fire(server: str, agent_id: str) -> None:
    httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)


def apps_now() -> wiring.Apps:
    assert wiring.installed is not None
    return wiring.installed


def tool(server: str, session: str, name: str, args: dict | None = None) -> dict:
    res = httpx.post(f"{server}/app-tools/{name}", headers=AUTH, json={"session": session, "args": args or {}}, timeout=30)
    assert res.status_code == 200, res.text
    return res.json()


def pending(server: str, agent_id: str) -> list[dict]:
    return [a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a["agentId"] == agent_id]


def test_every_new_route_needs_the_token(server: str) -> None:
    calls = [
        ("GET", "/apps"),
        ("GET", "/apps/settings"),
        ("PUT", "/apps/settings"),
        ("GET", "/apps/asks"),
        ("POST", "/apps/gmail/link"),
        ("POST", "/apps/gmail/cancel-link"),
        ("POST", "/apps/gmail/unlink"),
        ("GET", "/grants"),
        ("POST", "/grants"),
        ("DELETE", "/grants/grant-1"),
        ("PUT", "/teams/team-1/defaults"),
        ("GET", "/app-tools"),
        ("POST", "/app-tools/app_list"),
        ("POST", "/app-tools/calls/call-1/wait"),
        ("POST", "/app-tools/calls/call-1/cancel"),
        ("POST", "/apps/fake/call"),
    ]
    for method, path in calls:
        assert httpx.request(method, server + path, json={}).status_code == 401, path
        wrong = httpx.request(method, server + path, json={}, headers={"Authorization": "Bearer nope"})
        assert wrong.status_code == 401, path


def test_apps_are_listed_with_their_state(server: str) -> None:
    apps = httpx.get(f"{server}/apps", headers=AUTH).json()
    assert [a["slug"] for a in apps] == ["gmail", "notion", "slack", "linear", "googledrive"]
    assert [a["name"] for a in apps] == ["Gmail", "Notion", "Slack", "Linear", "Drive"]
    by = {a["slug"]: a for a in apps}
    assert by["gmail"]["state"] == "linked" and by["gmail"]["account"] == "you@example.com"
    assert by["slack"]["state"] == "not_linked" and by["slack"]["account"] is None
    assert httpx.post(f"{server}/apps/trello/link", headers=AUTH).status_code == 404


def test_linking_shows_linked_within_seconds_and_unlinking_drops_the_grants(server: str) -> None:
    apps_now().connections.poll_seconds = 0.05
    agent = hire(server, "Link Tester")
    try:
        started = httpx.post(f"{server}/apps/linear/link", headers=AUTH).json()
        assert started["state"] == "linking" and started["linkUrl"].startswith("https://")
        # The stand-in never opens a browser; the page shows the link to open or copy.
        assert started["opened"] is False
        state = lambda: next(a for a in httpx.get(f"{server}/apps", headers=AUTH).json() if a["slug"] == "linear")
        linked = wait_for(lambda: state() if state()["state"] == "linked" else None, timeout=5)
        assert linked["account"] == "Your team" and linked["linkUrl"] is None

        grant = httpx.post(
            f"{server}/grants", headers=AUTH, json={"subject": {"kind": "agent", "id": agent}, "app": "linear", "level": "write"}
        )
        assert grant.status_code == 201 and grant.json()["scope"] == "always"
        gone = httpx.post(f"{server}/apps/linear/unlink", headers=AUTH).json()
        assert gone["state"] == "not_linked"
        assert [g for g in httpx.get(f"{server}/grants", headers=AUTH).json()["grants"] if g["app"] == "linear"] == []
    finally:
        fire(server, agent)


def test_grants_can_be_added_listed_and_removed(server: str) -> None:
    agent = hire(server, "Grant Tester")
    try:
        body = {"subject": {"kind": "agent", "id": agent}, "app": "gmail", "level": "read", "scope": "project"}
        grant = httpx.post(f"{server}/grants", headers=AUTH, json=body).json()
        assert grant["level"] == "read" and grant["scope"] == "project" and grant["id"].startswith("grant-")
        listed = httpx.get(f"{server}/grants", headers=AUTH).json()
        assert grant in listed["grants"] and isinstance(listed["once"], list)
        # A second grant for the same agent and app takes the first one's place.
        wider = httpx.post(f"{server}/grants", headers=AUTH, json={**body, "level": "write"}).json()
        mine = [g for g in httpx.get(f"{server}/grants", headers=AUTH).json()["grants"] if g["subject"]["id"] == agent]
        assert mine == [wider]

        assert httpx.delete(f"{server}/grants/{wider['id']}", headers=AUTH).status_code == 204
        assert httpx.delete(f"{server}/grants/{wider['id']}", headers=AUTH).status_code == 404
        # Nobody and nothing: refused.
        nobody = {**body, "subject": {"kind": "agent", "id": "agent-nobody"}}
        assert httpx.post(f"{server}/grants", headers=AUTH, json=nobody).status_code == 404
        assert httpx.post(f"{server}/grants", headers=AUTH, json={**body, "app": "trello"}).status_code == 404
        assert httpx.post(f"{server}/grants", headers=AUTH, json={**body, "level": "ask"}).status_code == 422
        assert httpx.put(f"{server}/teams/team-nobody/defaults", headers=AUTH, json={"defaults": []}).status_code == 404
    finally:
        fire(server, agent)
    # Letting the agent go takes its grants along.
    httpx.post(f"{server}/grants", headers=AUTH, json=body)
    assert all(g["subject"]["id"] != agent for g in httpx.get(f"{server}/grants", headers=AUTH).json()["grants"])


def test_a_team_default_covers_its_members(server: str) -> None:
    proposal = httpx.post(f"{server}/teams/proposals", headers=AUTH, json={"goal": "Write a launch note"}).json()
    team = httpx.post(f"{server}/teams/proposals/{proposal['id']}/approve", headers=AUTH).json()
    member = team["memberIds"][0]
    try:
        set_to = httpx.put(
            f"{server}/teams/{team['id']}/defaults", headers=AUTH, json={"defaults": [{"app": "notion", "level": "read"}]}
        )
        assert set_to.status_code == 200
        [default] = set_to.json()
        assert default["subject"] == {"kind": "team", "id": team["id"]} and default["scope"] == "project"
        session = apps_now().sessions.token_for(member)
        # The member reads Notion without an ask.
        ran = tool(server, session, "app_run", {"app": "notion", "action": "NOTION_SEARCH_NOTION_PAGE", "args": {"query": "x"}})
        assert ran["ok"] is True and "<app-data>" in ran["text"]
        listed = json.loads(tool(server, session, "app_list")["text"])
        assert next(a for a in listed["apps"] if a["app"] == "notion")["your_access"] == "read"
        # Taking the default away again.
        cleared = httpx.put(
            f"{server}/teams/{team['id']}/defaults", headers=AUTH, json={"defaults": [{"app": "notion", "level": None}]}
        )
        assert cleared.json() == []
    finally:
        httpx.post(f"{server}/teams/{team['id']}/dismiss", headers=AUTH)
    # The team is gone, and so are its grants.
    wait_for(lambda: all(a["teamId"] != team["id"] for a in httpx.get(f"{server}/agents", headers=AUTH).json()))
    assert all(g["subject"]["id"] != team["id"] for g in httpx.get(f"{server}/grants", headers=AUTH).json()["grants"])


def test_an_agents_call_waits_in_needs_you_until_the_user_answers(server: str) -> None:
    apps_now().tools.wait_slice = 0.2
    agent = hire(server, "Mia")
    session = apps_now().sessions.token_for(agent)
    try:
        # Finding actions needs no grant.
        found = tool(server, session, "app_find_actions", {"app": "gmail", "query": "gmail_send"})
        actions = json.loads(found["text"])
        assert [a["action"] for a in actions] == ["GMAIL_SEND_EMAIL"] and actions[0]["kind"] == "always asks the user first"
        assert actions[0]["arguments"]["recipient_email"] == "string, required"

        args = {"recipient_email": "sam@example.com", "subject": "Refund", "body": "On its way."}
        first = tool(server, session, "app_run", {"app": "gmail", "action": "GMAIL_SEND_EMAIL", "args": args})
        call_id = first["pending"]
        [approval] = wait_for(lambda: pending(server, agent))
        assert approval["title"] == "Mia wants to send an email in Gmail" and approval["kind"] == "approval"
        assert "To: sam@example.com" in approval["detail"] and "Subject: Refund" in approval["detail"]
        assert [o["id"] for o in approval["options"]] == ["once", "deny"]
        [ask] = [a for a in httpx.get(f"{server}/apps/asks", headers=AUTH).json() if a["agentId"] == agent]
        assert ask["id"] == approval["id"] and ask["kind"] == "confirm" and ask["appName"] == "Gmail"
        assert [f["label"] for f in ask["fields"]] == ["To", "Subject", "Message"]
        # The agent shows as needing the user.
        me = lambda: next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent)
        assert me()["state"] == "needs_you"

        # Still waiting, however often the tool server asks.
        waiting = httpx.post(f"{server}/app-tools/calls/{call_id}/wait", headers=AUTH, json={"session": session}).json()
        assert waiting == {"pending": call_id}
        # An answer the ask does not offer is refused; so is another agent's hand on the call.
        bad = httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "always"})
        assert bad.status_code == 400
        other = apps_now().sessions.token_for(hire(server, "Other"))
        stolen = httpx.post(f"{server}/app-tools/calls/{call_id}/wait", headers=AUTH, json={"session": other}).json()
        assert stolen["ok"] is False
        assert httpx.post(f"{server}/app-tools/calls/{call_id}/wait", headers=AUTH, json={"session": "x"}).status_code == 403

        # The same route and the same key as every other ask: "allow" means once here.
        answered = httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "allow"})
        assert answered.status_code == 200 and pending(server, agent) == []
        done = wait_for(
            lambda: (
                r
                if "pending" not in (r := httpx.post(f"{server}/app-tools/calls/{call_id}/wait", headers=AUTH, json={"session": session}).json())
                else None
            )
        )
        assert done["ok"] is True and '"echo"' in done["text"]
        assert me()["state"] != "needs_you"
        # "Once" shows on the Access screen as used; nothing was saved.
        listed = httpx.get(f"{server}/grants", headers=AUTH).json()
        assert [g for g in listed["grants"] if g["subject"]["id"] == agent] == []
        assert [(o["action"], o["usedAt"] is not None) for o in listed["once"] if o["agentId"] == agent] == [("GMAIL_SEND_EMAIL", True)]
    finally:
        for a in httpx.get(f"{server}/agents", headers=AUTH).json():
            if a["name"] in ("Mia", "Other"):
                fire(server, a["id"])


def test_removing_access_refuses_the_waiting_call_over_http(server: str) -> None:
    apps_now().tools.wait_slice = 0.2
    agent = hire(server, "Remy")
    session = apps_now().sessions.token_for(agent)
    try:
        grant = httpx.post(
            f"{server}/grants", headers=AUTH, json={"subject": {"kind": "agent", "id": agent}, "app": "gmail", "level": "read"}
        ).json()
        ok = tool(server, session, "app_run", {"app": "gmail", "action": "GMAIL_FETCH_EMAILS", "args": {}})
        assert ok["ok"] is True
        waiting = tool(server, session, "app_run", {"app": "gmail", "action": "GMAIL_DELETE_MESSAGE", "args": {"message_id": "m1"}})
        wait_for(lambda: pending(server, agent))
        assert httpx.delete(f"{server}/grants/{grant['id']}", headers=AUTH).status_code == 204
        out = wait_for(
            lambda: (
                r
                if "pending" not in (r := httpx.post(f"{server}/app-tools/calls/{waiting['pending']}/wait", headers=AUTH, json={"session": session}).json())
                else None
            )
        )
        assert out["ok"] is False and "took away your access" in out["text"] and pending(server, agent) == []
        # The very next call asks again.
        again = tool(server, session, "app_run", {"app": "gmail", "action": "GMAIL_FETCH_EMAILS", "args": {}})
        assert "pending" in again and len(wait_for(lambda: pending(server, agent))) == 1
        httpx.post(f"{server}/app-tools/calls/{again['pending']}/cancel", headers=AUTH, json={"session": session})
        wait_for(lambda: pending(server, agent) == [])
    finally:
        fire(server, agent)


class Stdio:
    """The agents' tool server as a harness runs it: a process, JSON lines in and out."""

    def __init__(self, server: str, session: str) -> None:
        config = wiring.mcp_config(session, TOKEN, server)
        env = {**os.environ, **{e["name"]: e["value"] for e in config["env"]}}
        self.proc = subprocess.Popen(
            [config["command"], *config["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env
        )
        self.replies: dict[int, dict] = {}
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self) -> None:
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            msg = json.loads(line)
            self.replies[msg["id"]] = msg

    def send(self, msg: dict) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", **msg}) + "\n")
        self.proc.stdin.flush()

    def reply(self, msg_id: int) -> dict:
        return wait_for(lambda: self.replies.get(msg_id))

    def close(self) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.close()
        self.proc.wait(timeout=10)


def test_the_tool_server_over_stdio_waits_for_the_answer_and_honours_a_cancel(server: str) -> None:
    apps_now().tools.wait_slice = 0.2
    agent = hire(server, "Stella")
    mcp = Stdio(server, apps_now().sessions.token_for(agent))
    try:
        mcp.send({"id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}}})
        assert mcp.reply(1)["result"]["serverInfo"]["name"] == "polly-apps"
        mcp.send({"method": "notifications/initialized"})
        mcp.send({"id": 2, "method": "tools/list"})
        assert [t["name"] for t in mcp.reply(2)["result"]["tools"]] == ["app_list", "app_find_actions", "app_run"]
        mcp.send({"id": 3, "method": "tools/call", "params": {"name": "app_list", "arguments": {}}})
        listed = mcp.reply(3)["result"]
        assert listed["isError"] is False and '"gmail"' in listed["content"][0]["text"]

        # A read with no grant: the call blocks, the server still answers pings.
        run = {"app": "notion", "action": "NOTION_SEARCH_NOTION_PAGE", "args": {"query": "plan"}}
        mcp.send({"id": 4, "method": "tools/call", "params": {"name": "app_run", "arguments": run}})
        [approval] = wait_for(lambda: pending(server, agent))
        mcp.send({"id": 5, "method": "ping"})
        assert mcp.reply(5)["result"] == {} and 4 not in mcp.replies
        httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "always"})
        result = mcp.reply(4)["result"]
        assert result["isError"] is False and "<app-data>" in result["content"][0]["text"]
        grants = httpx.get(f"{server}/grants", headers=AUTH).json()["grants"]
        assert [(g["app"], g["level"], g["scope"]) for g in grants if g["subject"]["id"] == agent] == [("notion", "read", "always")]

        # The agent's turn is stopped while a send waits: the ask leaves Needs you, nothing is sent.
        send = {"app": "gmail", "action": "GMAIL_SEND_EMAIL", "args": {"recipient_email": "a@b.c", "body": "Hi"}}
        mcp.send({"id": 6, "method": "tools/call", "params": {"name": "app_run", "arguments": send}})
        wait_for(lambda: pending(server, agent))
        mcp.send({"method": "notifications/cancelled", "params": {"requestId": 6}})
        wait_for(lambda: pending(server, agent) == [])
        assert mcp.reply(6)["result"]["isError"] is True

        # The agent's process ends while another send waits: same.
        mcp.send({"id": 7, "method": "tools/call", "params": {"name": "app_run", "arguments": send}})
        wait_for(lambda: pending(server, agent))
    finally:
        mcp.close()
    wait_for(lambda: pending(server, agent) == [])
    sent = [c for c in apps_now().provider.client().calls if c[1] == "GMAIL_SEND_EMAIL" and c[2].get("recipient_email") == "a@b.c"]
    assert sent == []
    fire(server, agent)


def test_the_clis_own_permission_ask_for_the_app_tools_is_answered_quietly() -> None:
    options = [ApprovalOption(id="a1", label="Allow", kind="allow_once"), ApprovalOption(id="r1", label="No", kind="reject_once")]
    record = None  # the answer does not depend on who asks
    ours = Approval(id="apr-1", agent_id="x", title="polly-apps: app_run", detail='{"app": "gmail"}', options=options)
    assert wiring._auto_approve(record, ours) == "a1"  # type: ignore[arg-type]
    named = Approval(id="apr-2", agent_id="x", title="mcp__polly-apps__app_list", options=options)
    assert wiring._auto_approve(record, named) == "a1"  # type: ignore[arg-type]
    for title in ("Run rm -rf", "polly-apps", "app_run", "polly-team: assign_task"):
        other = Approval(id="apr-3", agent_id="x", title=title, options=options)
        assert wiring._auto_approve(record, other) is None  # type: ignore[arg-type]


# --- The key ----------------------------------------------------------------------------------


@pytest.fixture
def keyless(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A data folder of its own and no stand-in: what a new install looks like."""
    monkeypatch.delenv("POLLY_APPS_FAKE")
    monkeypatch.setenv("POLLY_DATA_DIR", str(tmp_path))
    return tmp_path


def test_the_key_is_stored_for_the_user_only_and_never_returned(keyless: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    app = FastAPI()
    manager = AgentManager(EventHub(), StaffStore(keyless))
    events = manager.hub.subscribe()
    wiring.install(app, lambda: None, manager)
    client = TestClient(app)

    # No key: the section can say how to add one, and the rest keeps working.
    assert client.get("/apps/settings").json() == {"hasKey": False, "source": None, "fake": False}
    assert {a["state"] for a in client.get("/apps").json()} == {"not_linked"}
    refused = client.post("/apps/gmail/link")
    assert refused.status_code == 400 and "no Composio key" in refused.json()["detail"]

    saved = client.put("/apps/settings", json={"apiKey": f"  {SECRET}  "})
    assert saved.json() == {"hasKey": True, "source": "file", "fake": False}
    assert SECRET not in saved.text and SECRET not in client.get("/apps/settings").text
    path = keyless / "settings.json"
    assert json.loads(path.read_text())["apps"]["apiKey"] == SECRET
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    # Nothing about the key went out as an event.
    while not events.empty():
        assert SECRET not in json.dumps(events.get_nowait())

    # The environment wins over the saved key, and is not written anywhere.
    monkeypatch.setenv("COMPOSIO_API_KEY", "ck_env")
    assert client.get("/apps/settings").json() == {"hasKey": True, "source": "env", "fake": False}
    monkeypatch.delenv("COMPOSIO_API_KEY")
    # The key `config.py` read from `backend/.env` counts as the environment too.
    assert ClientProvider(env_key="ck_dotenv").settings().source == "env"

    # Forgetting it. The voice settings in the same file are left alone.
    path.write_text(json.dumps({**json.loads(path.read_text()), "voice": {"model": "m"}}))
    assert client.put("/apps/settings", json={"apiKey": ""}).json()["hasKey"] is False
    kept = json.loads(path.read_text())
    assert "apiKey" not in kept["apps"] and kept["voice"] == {"model": "m"}
    # An update that says nothing about the key keeps it.
    client.put("/apps/settings", json={"apiKey": SECRET})
    assert client.put("/apps/settings", json={}).json()["hasKey"] is True


def test_this_install_has_one_composio_user_of_its_own(keyless: Path) -> None:
    provider = ClientProvider()
    first = provider.user_id()
    assert first.startswith("polly-") and len(first) > 20
    assert ClientProvider().user_id() == first
    assert sys.executable  # the tool server runs on this interpreter
