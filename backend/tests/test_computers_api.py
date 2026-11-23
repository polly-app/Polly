"""Agent computers over HTTP and the live-view socket, on the real app with the in-memory provider."""

import json

import httpx
import pytest
from conftest import AUTH, TOKEN
from test_chief import wait_for
from websockets.exceptions import WebSocketException
from websockets.sync.client import connect


def hire(server: str, name: str) -> str:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": name})
    assert made.status_code == 201, made.text
    return made.json()["id"]


def computer(server: str, agent_id: str) -> dict:
    return httpx.get(f"{server}/agents/{agent_id}/computer", headers=AUTH).json()


def tool(
    server: str, agent_id: str, name: str, args: dict | None = None, timeout: float = 20
) -> httpx.Response:
    return httpx.post(
        f"{server}/computer/tools/{name}",
        headers=AUTH,
        json={"agentId": agent_id, "args": args or {}},
        timeout=timeout,
    )


def boxes() -> dict:
    from polly_backend.sandboxes import wiring

    return wiring.service.providers.get().boxes


def test_every_route_needs_the_token(server: str) -> None:
    agent = hire(server, "Tess")
    for method, path in [
        ("GET", "/computers"),
        ("GET", f"/agents/{agent}/computer"),
        ("POST", f"/agents/{agent}/computer/start"),
        ("POST", f"/agents/{agent}/computer/stop"),
        ("POST", f"/agents/{agent}/computer/takeover"),
        ("POST", f"/agents/{agent}/computer/handback"),
        ("DELETE", f"/agents/{agent}/computer"),
        ("GET", f"/computer/tools?agentId={agent}"),
        ("POST", "/computer/tools/computer_run"),
        ("GET", "/settings/daytona"),
        ("PUT", "/settings/daytona"),
    ]:
        assert httpx.request(method, server + path).status_code == 401, path
        assert (
            httpx.request(
                method, server + path, headers={"Authorization": "Bearer wrong"}
            ).status_code
            == 401
        ), path
    assert computer(server, agent)["state"] == "none"
    bad = f"{server.replace('http', 'ws')}/computer/stream?token=wrong&agentId={agent}"
    with pytest.raises(WebSocketException), connect(bad) as ws:
        ws.recv(timeout=2)


def test_start_use_stop_and_delete(server: str) -> None:
    agent = hire(server, "Uma")
    assert httpx.get(f"{server}/agents/nobody/computer", headers=AUTH).status_code == 404
    assert tool(server, "nobody", "computer_run", {"command": "pwd"}).status_code == 404
    started = httpx.post(f"{server}/agents/{agent}/computer/start", headers=AUTH, timeout=20).json()
    assert (
        started["state"] == "running"
        and started["control"] == "agent"
        and started["pretend"] is True
    )
    assert "sandboxId" not in started and TOKEN not in json.dumps(started)
    assert agent in [c["agentId"] for c in httpx.get(f"{server}/computers", headers=AUTH).json()]
    ran = tool(server, agent, "computer_run", {"command": "echo hi"}).json()
    assert ran["ok"] is True and ran["result"]["output"] == "hi\n"
    refused = tool(server, agent, "browser_open", {"url": "ftp://x"})
    assert refused.status_code == 400 and "http://" in refused.json()["detail"]
    names = [
        t["name"]
        for t in httpx.get(f"{server}/computer/tools?agentId={agent}", headers=AUTH).json()
    ]
    assert "browser_type" in names and "request_login" in names
    assert (
        httpx.post(f"{server}/agents/{agent}/computer/stop", headers=AUTH).json()["state"]
        == "stopped"
    )
    assert httpx.delete(f"{server}/agents/{agent}/computer", headers=AUTH).json()["state"] == "none"


def test_firing_an_agent_deletes_its_computer(server: str) -> None:
    agent = hire(server, "Vic")
    httpx.post(f"{server}/agents/{agent}/computer/start", headers=AUTH, timeout=20)
    mine = lambda: [b for b in boxes().values() if b.info.labels.get("agent") == agent]
    assert len(mine()) == 1 and mine()[0].info.labels["polly"] == "1"
    assert httpx.delete(f"{server}/agents/{agent}", headers=AUTH).status_code == 204
    wait_for(lambda: not mine())
    assert agent not in [
        c["agentId"] for c in httpx.get(f"{server}/computers", headers=AUTH).json()
    ]


def test_a_login_ask_is_listed_and_answered_like_any_approval(server: str) -> None:
    agent = hire(server, "Wren")
    pending = lambda: [
        a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a["agentId"] == agent
    ]
    import threading

    replies: list[dict] = []
    call = threading.Thread(
        target=lambda: replies.append(
            tool(server, agent, "request_login", {"site": "github.com"}, 30).json()
        )
    )
    call.start()
    ask = wait_for(pending)[0]
    assert ask["title"] == "Wren needs you · Sign in to github.com"
    assert [(o["label"], o["kind"]) for o in ask["options"]] == [
        ("Open computer", "allow_once"),
        ("Not now", "reject_once"),
    ]
    staff = lambda: next(
        a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["id"] == agent
    )
    assert staff()["state"] == "needs_you"
    answered = httpx.post(
        f"{server}/approvals/{ask['id']}", headers=AUTH, json={"decision": "open_computer"}
    )
    assert answered.status_code == 200 and pending() == []
    wait_for(lambda: computer(server, agent)["control"] == "user")
    assert (
        httpx.post(
            f"{server}/agents/{agent}/computer/handback",
            headers=AUTH,
            json={"outcome": "done", "note": "Signed in with the work account."},
        ).json()["control"]
        == "agent"
    )
    call.join(10)
    result = replies[0]["result"]
    assert result["outcome"] == "done" and result["userNote"] == "Signed in with the work account."
    assert staff()["state"] != "needs_you"


def test_the_live_view_socket(server: str) -> None:
    agent = hire(server, "Xan")
    httpx.post(f"{server}/agents/{agent}/computer/start", headers=AUTH, timeout=20)
    box = next(b for b in boxes().values() if b.info.labels.get("agent") == agent)
    with connect(
        f"{server.replace('http', 'ws')}/computer/stream?token={TOKEN}&agentId={agent}"
    ) as ws:
        assert json.loads(ws.recv(timeout=5)) == {
            "type": "screen",
            "width": 1024,
            "height": 640,
            "mime": "image/svg+xml",
        }
        frame = ws.recv(timeout=5)
        assert isinstance(frame, bytes) and frame.startswith(b"<svg")
        ws.send(json.dumps({"type": "input", "kind": "click", "x": 500, "y": 280}))
        httpx.post(f"{server}/agents/{agent}/computer/takeover", headers=AUTH)
        wait_for(lambda: computer(server, agent)["control"] == "user")
        ws.send(json.dumps({"type": "input", "kind": "click", "x": 500, "y": 281}))
        wait_for(lambda: box.inputs)
        assert [(e.kind, e.y) for e in box.inputs] == [
            ("click", 281)
        ]  # the first click was dropped
    assert (
        computer(server, agent)["control"] == "user"
    )  # closing the page does not hand back at once


def test_the_daytona_key_is_saved_but_never_returned(server: str) -> None:
    from polly_backend.sandboxes import settings

    status = httpx.get(f"{server}/settings/daytona", headers=AUTH).json()
    assert status == {"hasKey": True, "source": "fake"}
    saved = httpx.put(
        f"{server}/settings/daytona", headers=AUTH, json={"apiKey": "dtn_secret_value"}
    )
    assert saved.status_code == 200 and "dtn_secret_value" not in saved.text
    assert settings.stored_key() == "dtn_secret_value"
    assert "dtn_secret_value" not in httpx.get(f"{server}/settings/daytona", headers=AUTH).text
    assert "dtn_secret_value" not in httpx.get(f"{server}/computers", headers=AUTH).text
    httpx.put(f"{server}/settings/daytona", headers=AUTH, json={"apiKey": ""})
    assert settings.stored_key() == ""
