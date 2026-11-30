"""Share links: an agent packaged (its look, instructions, apps by name, schedules, its own skills;
never memory), the link made, updated and turned off with its key, a link opened for review and
the agent added to an office (paused schedules, no browser or desktop, its skills joined), the
checks on what goes out and what comes in, and a removed agent's link turned off."""

import time
from pathlib import Path

import httpx
import pytest
from conftest import AUTH

from polly_backend.sharing import wiring as sharing
from polly_backend.sharing.host import FakeHost, share_id


@pytest.fixture
def host(server: str):
    svc = sharing.service
    assert svc is not None
    fake = FakeHost()
    old, svc.host = svc.host, fake
    yield fake
    svc.host = old


def _agent(server: str, name: str, **extra) -> dict:
    got = httpx.post(f"{server}/agents", headers=AUTH, json={"name": name, **extra})
    assert got.status_code == 201, got.text
    return got.json()


def _drop(server: str, *ids: str) -> None:
    for i in ids:
        httpx.delete(f"{server}/agents/{i}", headers=AUTH)


def _skill(server: str, name: str, body: str = "1. Read the inbox.\n2. Sort it.", **extra) -> dict:
    got = httpx.post(f"{server}/skills", headers=AUTH, json={"name": name, "description": f"How to {name}.", "body": body, **extra})
    assert got.status_code == 201, got.text
    return got.json()


def _grants(server: str, agent_id: str) -> list[str]:
    got = httpx.get(f"{server}/grants", headers=AUTH).json()["grants"]
    return [g["app"] for g in got if g["subject"] == {"kind": "agent", "id": agent_id}]


def _schedules(server: str, agent_id: str) -> list[dict]:
    return [s for s in httpx.get(f"{server}/schedules", headers=AUTH).json() if s["agentId"] == agent_id]


def _setup(server: str, agent_id: str) -> None:
    g = httpx.post(f"{server}/grants", headers=AUTH, json={"subject": {"kind": "agent", "id": agent_id}, "app": "gmail", "level": "read"})
    assert g.status_code == 201, g.text
    s = httpx.post(
        f"{server}/schedules",
        headers=AUTH,
        json={"agentId": agent_id, "name": "Morning sort", "message": "Sort the inbox", "timing": {"every": "day", "at": "08:00"}},
    )
    assert s.status_code == 201, s.text
    httpx.post(f"{server}/memory/{agent_id}/entries", headers=AUTH, json={"section": "facts", "text": "Secret plan: launch on Friday"})


def test_link_ids_are_found_in_any_form() -> None:
    i = "AbCdEfGhIjKlMnOpQrStUv"
    assert share_id(f"https://d2xls5n65cxffj.cloudfront.net/a/{i}") == i
    assert share_id(f"https://evil.example/a/{i}?x=1") == i
    assert share_id(f"polly://agent/{i}") == i
    assert share_id(f"  {i} ") == i
    for bad in ("", "https://d2xls5n65cxffj.cloudfront.net/a/short", "polly://agent/../x", "x" * 23):
        assert share_id(bad) is None


def test_share_open_and_add(server: str, host: FakeHost) -> None:
    ivy = _agent(server, "Ivy", title="Inbox helper", instructions="Reply in a calm voice.")
    _setup(server, ivy["id"])
    mine = _skill(server, "share-triage", everyone=False, agents=[ivy["id"]])
    (Path(mine["path"]) / "notes.md").write_text("Notes for triage.\n")
    (Path(mine["path"]) / "logo.bin").write_bytes(b"\0\1\2")
    _skill(server, "office-wide-rule")
    added_id = ""
    try:
        sheet = httpx.get(f"{server}/agents/{ivy['id']}/share", headers=AUTH).json()
        assert sheet["link"] is None
        assert sheet["chosen"] == ["share-triage"]  # its own skill, not the office's
        assert {s["name"] for s in sheet["skills"]} >= {"share-triage", "office-wide-rule"}
        assert any("logo.bin" in x for x in sheet["leftOut"])

        made = httpx.post(f"{server}/agents/{ivy['id']}/share", headers=AUTH, json={"look": "Female_Adult_01"}).json()
        assert made["link"].startswith("https://polly.test/a/")
        share = share_id(made["link"])
        pkg = host.items[share]["package"]
        assert pkg["format"] == "polly-agent" and pkg["version"] == 1
        assert pkg["agent"]["name"] == "Ivy" and pkg["agent"]["instructions"] == "Reply in a calm voice."
        assert pkg["agent"]["look"] == "Female_Adult_01"  # the face the office shows it with
        assert [a["app"] for a in pkg["apps"]] == ["gmail"]
        assert pkg["schedules"][0]["timing"]["every"] == "day"
        assert [s["name"] for s in pkg["skills"]] == ["share-triage"]
        assert pkg["skills"][0]["files"] == {"notes.md": "Notes for triage.\n"}
        flat = str(pkg)
        assert "Secret plan" not in flat and "browser" not in flat and ivy["id"] not in flat

        # Sharing again puts the new version behind the same link.
        httpx.patch(f"{server}/agents/{ivy['id']}", headers=AUTH, json={"title": "Inbox lead"})
        again = httpx.post(f"{server}/agents/{ivy['id']}/share", headers=AUTH, json={}).json()
        assert again["link"] == made["link"] and host.calls.count("create") == 1
        assert host.items[share]["package"]["agent"]["title"] == "Inbox lead"
        assert host.items[share]["package"]["agent"]["look"] == "Female_Adult_01"  # kept on update

        opened = httpx.post(f"{server}/shared/open", headers=AUTH, json={"link": f"polly://agent/{share}"}).json()
        t = opened["template"]
        assert t["name"] == "Ivy" and t["where"] == "Shared with a link"
        assert t["computer"] == {"cloud": True, "browser": "off", "desktop": "off"}
        assert [s["on"] for s in t["schedules"]] == [False]
        assert opened["instructions"] == "Reply in a calm voice."
        assert opened["skills"] == [{"name": "share-triage", "description": "How to share-triage.", "files": 1, "taken": True}]

        added = httpx.post(f"{server}/shared/add", headers=AUTH, json={"link": made["link"], "name": "Ivy Two"})
        assert added.status_code == 201, added.text
        got = added.json()
        added_id = got["agent"]["id"]
        assert got["agent"]["name"] == "Ivy Two" and got["agent"]["title"] == "Inbox lead"
        assert got["agent"]["instructions"] == "Reply in a calm voice." and got["agent"]["templateId"] == ""
        assert got["agent"]["access"]["browser"] == "off"
        assert got["schedules"] == 0  # every schedule came paused
        assert [s["enabled"] for s in _schedules(server, added_id)] == [False]
        assert _grants(server, added_id) == ["gmail"]
        # The same skill was here already: the new agent is given it, nothing is copied.
        assert got["skills"] == ["share-triage"]
        skill = httpx.get(f"{server}/skills/share-triage", headers=AUTH).json()
        assert set(skill["agents"]) == {ivy["id"], added_id}

        # A different skill under the same name comes in under a new one.
        httpx.patch(f"{server}/skills/share-triage", headers=AUTH, json={"body": "Changed here."})
        third = httpx.post(f"{server}/shared/add", headers=AUTH, json={"link": made["link"]}).json()
        assert third["skills"] == ["share-triage-2"]
        copy = httpx.get(f"{server}/skills/share-triage-2", headers=AUTH).json()
        assert copy["agents"] == [third["agent"]["id"]] and copy["fileList"] == ["notes.md"]
        assert copy["source"].startswith("a shared link")
        _drop(server, third["agent"]["id"])

        # Turned off: the link opens to nothing.
        off = httpx.delete(f"{server}/agents/{ivy['id']}/share", headers=AUTH).json()
        assert off["link"] is None and share not in host.items
        gone = httpx.post(f"{server}/shared/open", headers=AUTH, json={"link": made["link"]})
        assert gone.status_code == 400 and "link is off" in gone.json()["detail"]
    finally:
        for n in ("share-triage", "share-triage-2", "office-wide-rule"):
            httpx.delete(f"{server}/skills/{n}", headers=AUTH)
        _drop(server, ivy["id"], *([added_id] if added_id else []))


def test_what_may_not_go_out(server: str, host: FakeHost) -> None:
    leaky = _agent(server, "Leaky", instructions="Use the key sk-ant-api03-abcdefghijklmnopqrstuvwxyz to call it.")
    try:
        got = httpx.post(f"{server}/agents/{leaky['id']}/share", headers=AUTH, json={})
        assert got.status_code == 400 and "key or token" in got.json()["detail"]
        assert host.items == {}
        chief = next(a for a in httpx.get(f"{server}/agents", headers=AUTH).json() if a["role"] == "chief")
        refused = httpx.post(f"{server}/agents/{chief['id']}/share", headers=AUTH, json={})
        assert refused.status_code == 400 and "Chief of Staff" in refused.json()["detail"]
        assert httpx.get(f"{server}/agents/agent-nobody/share", headers=AUTH).status_code == 400
        host.down = True
        httpx.patch(f"{server}/agents/{leaky['id']}", headers=AUTH, json={"instructions": "Fine now."})
        down = httpx.post(f"{server}/agents/{leaky['id']}/share", headers=AUTH, json={})
        assert down.status_code == 400 and "could not be reached" in down.json()["detail"]
    finally:
        host.down = False
        _drop(server, leaky["id"])


def test_what_comes_in_is_checked(server: str, host: FakeHost) -> None:
    async def put(package: dict) -> str:
        _, link, _ = await host.create(package)
        return link

    import asyncio

    loop = asyncio.new_event_loop()
    try:
        newer = loop.run_until_complete(put({"format": "polly-agent", "version": 2, "agent": {"name": "Future"}}))
        messy = loop.run_until_complete(
            put(
                {
                    "format": "polly-agent",
                    "version": 1,
                    "agent": {"name": "Messy", "look": "../../evil", "starters": ["  ", "Hi"]},
                    "apps": [{"app": "gmail", "level": "write"}, {"app": "Not An App!", "level": "read"}],
                    "schedules": [
                        {"name": "Ok", "message": "Do it", "timing": {"every": "day", "at": "09:00"}},
                        {"name": "Bad", "message": "Never", "timing": {"every": "fortnight"}},
                    ],
                    "skills": [
                        {"name": "fine-skill", "description": "d", "body": "steps", "files": {"a.md": "x"}},
                        {"name": "escape", "description": "d", "body": "b", "files": {"../../x.py": "boom"}},
                    ],
                }
            )
        )
    finally:
        loop.close()
    assert "newer Polly" in httpx.post(f"{server}/shared/open", headers=AUTH, json={"link": newer}).json()["detail"]
    opened = httpx.post(f"{server}/shared/open", headers=AUTH, json={"link": messy}).json()
    t = opened["template"]
    assert t["look"] == "" and t["starters"] == ["Hi"]
    assert [a["app"] for a in t["apps"]] == ["gmail"]
    assert [s["name"] for s in t["schedules"]] == ["Ok"] and opened["droppedSchedules"] == 1
    assert [s["name"] for s in opened["skills"]] == ["fine-skill"]
    bad = httpx.post(f"{server}/shared/open", headers=AUTH, json={"link": "https://example.com/not-a-link"})
    assert bad.status_code == 400 and "not a Polly agent link" in bad.json()["detail"]


def test_a_removed_agents_link_is_turned_off(server: str, host: FakeHost) -> None:
    gone = _agent(server, "Gone soon")
    made = httpx.post(f"{server}/agents/{gone['id']}/share", headers=AUTH, json={}).json()
    share = share_id(made["link"])
    assert share in host.items
    _drop(server, gone["id"])
    deadline = time.time() + 5
    while share in host.items and time.time() < deadline:
        time.sleep(0.05)
    assert share not in host.items


def test_a_share_service_without_links_says_so() -> None:
    """The live address before the Worker with share links is deployed: it answers with the web
    office's page (200, HTML) or 404."""
    import asyncio

    import httpx as hx

    from polly_backend.sharing import host as host_mod

    def answer(status: int, body: str, kind: str):
        def handler(request: hx.Request) -> hx.Response:
            return hx.Response(status, text=body, headers={"Content-Type": kind})

        return handler

    real = hx.AsyncClient
    for status, body, kind in ((200, "<!doctype html><title>Polly</title>", "text/html"), (404, "Not found", "text/plain")):
        transport = hx.MockTransport(answer(status, body, kind))
        host_mod.httpx.AsyncClient = lambda t=transport, **kw: real(transport=t, **kw)  # type: ignore[assignment]
        try:
            with pytest.raises(host_mod.HostError) as e:
                asyncio.run(host_mod.WorkerHost("https://polly.test").create({"format": "polly-agent"}))
            assert "not ready for links" in str(e.value)
        finally:
            host_mod.httpx.AsyncClient = real  # type: ignore[assignment]
