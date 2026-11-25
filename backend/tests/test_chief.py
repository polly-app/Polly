import json
import subprocess
import sys
import time

import httpx
from conftest import AUTH, TOKEN


def agents(url: str) -> list[dict]:
    return httpx.get(f"{url}/agents", headers=AUTH).json()


def wait_for(check, timeout: float = 10.0):
    end = time.time() + timeout
    while time.time() < end:
        if value := check():
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


def chief_of(url: str) -> dict:
    return next(a for a in agents(url) if a["role"] == "chief")


def send(url: str, agent_id: str, text: str) -> httpx.Response:
    return httpx.post(f"{url}/agents/{agent_id}/messages", headers=AUTH, json={"text": text})


def last_reply(url: str, agent_id: str) -> str:
    history = httpx.get(f"{url}/agents/{agent_id}/messages", headers=AUTH).json()
    return history[-1]["text"] if history and history[-1]["role"] == "agent" else ""


def test_token_is_required(server: str) -> None:
    assert httpx.get(f"{server}/agents").status_code == 401
    assert httpx.get(f"{server}/approvals").status_code == 401


def test_there_is_one_chief_and_it_stays(server: str) -> None:
    chief = chief_of(server)
    assert chief["desk"] == {"level": 27, "index": 0}
    assert httpx.delete(f"{server}/agents/{chief['id']}", headers=AUTH).status_code == 409
    second = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Other", "role": "chief"})
    assert second.status_code == 409


def test_the_chief_hires_through_its_tools_and_asks_before_letting_go(server: str) -> None:
    """The Chief is an agent of the real engine, on a stand-in ACP agent: its instructions are
    passed, its tool calls go through the MCP server to POST /agents, hiring does not ask the
    user, and removing someone does."""
    chief = chief_of(server)
    state = lambda: chief_of(server)["state"]
    pending = lambda: [
        a
        for a in httpx.get(f"{server}/approvals", headers=AUTH).json()
        if a["agentId"] == chief["id"]
    ]

    assert send(server, chief["id"], "hello").status_code == 202
    wait_for(lambda: "instructed" in last_reply(server, chief["id"]))
    wait_for(lambda: state() == "idle")

    before = {a["id"] for a in agents(server)}
    send(server, chief["id"], "hire me a researcher")
    new = wait_for(lambda: [a for a in agents(server) if a["id"] not in before])[0]
    assert new["role"] == "member" and "researcher" in new["instructions"]
    wait_for(lambda: new["name"] in last_reply(server, chief["id"]))
    wait_for(lambda: state() == "idle")
    assert pending() == []  # hiring did not ask

    send(server, chief["id"], f"remove {new['id']}")
    approval = wait_for(pending)[0]
    assert "remove_agent" in approval["title"] and state() == "needs_you"
    bad = httpx.post(
        f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "nope"}
    )
    assert bad.status_code == 400
    ok = httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "deny"})
    assert ok.status_code == 200
    wait_for(lambda: last_reply(server, chief["id"]) == "Kept them.")
    wait_for(lambda: state() == "idle")
    assert pending() == [] and any(a["id"] == new["id"] for a in agents(server))

    send(server, chief["id"], f"remove {new['id']}")
    approval = wait_for(pending)[0]
    httpx.post(f"{server}/approvals/{approval['id']}", headers=AUTH, json={"decision": "allow"})
    wait_for(lambda: all(a["id"] != new["id"] for a in agents(server)))


def test_events_reach_the_socket(server: str) -> None:
    from websockets.sync.client import connect

    with connect(server.replace("http", "ws") + f"/ws?token={TOKEN}") as ws:
        hello = json.loads(ws.recv(timeout=3))
        assert hello["type"] == "hello" and any(a["role"] == "chief" for a in hello["agents"])
        made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Wire"}).json()
        event = json.loads(ws.recv(timeout=3))
        assert event["type"] == "agent.created" and event["agent"]["id"] == made["id"]
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
        gone = json.loads(ws.recv(timeout=3))
        assert gone == {"type": "agent.removed", "id": made["id"], "agentId": made["id"]}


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
            "list_templates",
            "hire_from_template",
            "hire_agent",
            "brief_agent",
            "remove_agent",
            "give_studio_work",
            "propose_team",
            "list_teams",
            "post_to_team",
            "dismiss_team",
            "remove_team_member",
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
