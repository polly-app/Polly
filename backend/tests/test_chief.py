import asyncio
import json
import subprocess
import sys
import time
from pathlib import Path

import httpx
from conftest import AUTH, TOKEN

from polly_backend.chief import chief as chief_def
from polly_backend.chief.fake.acp_session import AcpChiefSession
from polly_backend.chief.fake.store import FakeAgentStore


def agents(url: str) -> list[dict]:
    return httpx.get(f"{url}/agents", headers=AUTH).json()


def wait_for(check, timeout: float = 5.0):
    end = time.time() + timeout
    while time.time() < end:
        if value := check():
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


def chief_of(url: str) -> dict:
    return next(a for a in agents(url) if a["role"] == "chief")


def test_token_is_required(server: str) -> None:
    assert httpx.get(f"{server}/agents").status_code == 401
    assert httpx.get(f"{server}/approvals").status_code == 401


def test_there_is_one_chief_and_it_stays(server: str) -> None:
    chief = chief_of(server)
    assert chief["desk"] == {"level": 27, "index": 0}
    assert httpx.delete(f"{server}/agents/{chief['id']}", headers=AUTH).status_code == 409
    second = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Other", "role": "chief"})
    assert second.status_code == 409


def test_hire_me_a_researcher_creates_an_agent(server: str) -> None:
    """The scripted Chief (no harness) still hires through the tools, so through POST /agents."""
    chief = chief_of(server)
    before = {a["id"] for a in agents(server)}
    r = httpx.post(
        f"{server}/agents/{chief['id']}/messages",
        headers=AUTH,
        json={"text": "hire me a researcher"},
    )
    assert r.status_code == 202
    new = wait_for(lambda: [a for a in agents(server) if a["id"] not in before])
    assert new[0]["role"] == "member" and "researcher" in new[0]["instructions"]
    assert wait_for(lambda: chief_of(server)["state"] == "idle")
    history = httpx.get(f"{server}/agents/{chief['id']}/messages", headers=AUTH).json()
    assert history[-1]["role"] == "agent" and new[0]["name"] in history[-1]["text"]


def test_approval_and_question_are_answered_over_http(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ask"}).json()
    send = lambda text: httpx.post(
        f"{server}/agents/{made['id']}/messages", headers=AUTH, json={"text": text}
    )
    pending = lambda: [
        a
        for a in httpx.get(f"{server}/approvals", headers=AUTH).json()
        if a["agentId"] == made["id"]
    ]
    state = lambda: next(a for a in agents(server) if a["id"] == made["id"])["state"]

    send("deploy the site")
    approval = wait_for(pending)[0]
    assert approval["kind"] == "approval" and state() == "needs_you"
    bad = httpx.post(
        f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "nope"}
    )
    assert bad.status_code == 422
    ok = httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "deny"})
    assert ok.status_code == 200
    wait_for(lambda: state() == "idle")
    assert pending() == []

    send("which colour, ask me")
    question = wait_for(pending)[0]
    assert question["kind"] == "question" and question["options"] == []
    httpx.post(
        f"{server}/approvals/{question['id']}",
        headers=AUTH,
        json={"decision": "answer", "text": "blue"},
    )
    wait_for(lambda: state() == "idle")
    last = httpx.get(f"{server}/agents/{made['id']}/messages", headers=AUTH).json()[-1]
    assert "blue" in last["text"]


def test_events_reach_the_socket(server: str) -> None:
    from websockets.sync.client import connect

    with connect(server.replace("http", "ws") + f"/ws?token={TOKEN}") as ws:
        made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Wire"}).json()
        event = json.loads(ws.recv(timeout=3))
        assert event["type"] == "agent.created" and event["agent"]["id"] == made["id"]
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
        assert json.loads(ws.recv(timeout=3)) == {"type": "agent.removed", "agentId": made["id"]}


def test_mcp_tool_server_over_stdio(server: str) -> None:
    proc = subprocess.Popen(
        [sys.executable, "-m", "polly_backend.chief.mcp_server"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
        env={"POLLY_URL": server, "POLLY_TOKEN": TOKEN, "PATH": ""},
    )

    def rpc(msg_id: int, method: str, params: dict | None = None) -> dict:
        proc.stdin.write(
            json.dumps({"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params or {}})
            + "\n"
        )
        proc.stdin.flush()
        return json.loads(proc.stdout.readline())

    try:
        assert rpc(1, "initialize")["result"]["capabilities"] == {"tools": {}}
        names = {t["name"] for t in rpc(2, "tools/list")["result"]["tools"]}
        assert names == {
            "list_agents",
            "list_harnesses",
            "hire_agent",
            "brief_agent",
            "remove_agent",
        }
        call = rpc(
            3,
            "tools/call",
            {"name": "hire_agent", "arguments": {"name": "Tool", "instructions": "Test."}},
        )
        hired = json.loads(call["result"]["content"][0]["text"])["hired"]
        assert any(a["id"] == hired["id"] for a in agents(server))
        gone = rpc(
            4, "tools/call", {"name": "remove_agent", "arguments": {"agent_id": hired["id"]}}
        )
        assert gone["result"]["isError"] is False
        assert all(a["id"] != hired["id"] for a in agents(server))
        chief = chief_of(server)
        refused = rpc(
            5, "tools/call", {"name": "remove_agent", "arguments": {"agent_id": chief["id"]}}
        )
        assert refused["result"]["isError"] is True
        assert rpc(6, "nope")["error"]["code"] == -32601
    finally:
        proc.kill()


def test_chief_over_acp_uses_the_tools(server: str, tmp_path: Path) -> None:
    """The ACP session against a stand-in agent process: instructions are passed, tool calls go
    through the MCP server to POST /agents, and removing someone asks the user first."""

    async def run() -> None:
        store = FakeAgentStore()
        chief = chief_def.ensure_chief(store, "test")
        session = AcpChiefSession(
            [sys.executable, str(Path(__file__).parent / "fake_acp_agent.py")],
            lambda: chief_def.chief_mcp_server(server, TOKEN),
            tmp_path,
            chief_def.CHIEF_INSTRUCTIONS,
        )
        store.set_responder(chief.id, session.respond)
        queue, _ = store.subscribe()

        async def turn(text: str) -> str:
            await store.send_message(chief.id, text)
            while True:
                event = await asyncio.wait_for(queue.get(), 20)
                if event["type"] == "approval.requested":
                    assert "remove_agent" in event["approval"]["title"]
                    assert store.get_agent(chief.id).state == "needs_you"
                    allow = next(o for o in event["approval"]["options"] if o["kind"] == "allow")
                    store.resolve_approval(event["approval"]["id"], allow["id"])
                if event["type"] == "agent.updated" and event["agent"]["state"] == "idle":
                    return store.history(chief.id)[-1].text

        try:
            assert "instructed" in await turn("hello")
            reply = await turn("hire me a researcher")
            hired_id = reply.split("(")[1].rstrip(").")
            assert any(a["id"] == hired_id for a in agents(server))
            assert store.pending_approvals() == []  # hiring did not ask
            assert await turn(f"remove {hired_id}") == f"Removed {hired_id}."
            assert all(a["id"] != hired_id for a in agents(server))
        finally:
            await session.close()

    asyncio.run(run())
