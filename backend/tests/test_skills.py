"""Skills: the library (make, change, undo, rename, remove), who has which skill, the SKILL.md on
disk, import from another tool's folder, the tools agents read and write skills with, a new skill
waiting on its card until the user saves it, an agent's change to its own skill saved at once and
undone from its card, the limits, and what a session is told."""

import json
import os
from pathlib import Path

import httpx
import pytest
from conftest import AUTH

from polly_backend.agents.models import Decide
from polly_backend.skills import mcp_server
from polly_backend.skills import wiring as skills
from polly_backend.skills.service import OPEN_DRAFTS
from polly_backend.skills.store import render, split

STEPS = "1. Open the sales sheet.\n2. Total the week.\n3. Post the summary in #sales."


def _agent(server: str, name: str) -> dict:
    return httpx.post(f"{server}/agents", headers=AUTH, json={"name": name}).json()


def _tool(server: str, agent_id: str, tool: str, /, **args) -> httpx.Response:
    return httpx.post(
        f"{server}/skills-tools/{tool}", headers=AUTH, json={"agentId": agent_id, "args": args}
    )


def _make(server: str, name: str, body: str = STEPS, **extra) -> dict:
    got = httpx.post(
        f"{server}/skills",
        headers=AUTH,
        json={"name": name, "description": f"How to do {name}.", "body": body, **extra},
    )
    assert got.status_code == 201, got.text
    return got.json()


def _drop(server: str, name: str) -> None:
    httpx.delete(f"{server}/skills/{name}", headers=AUTH)


def _cards(server: str, agent_id: str) -> list[dict]:
    t = httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
    return [a["card"] for a in t["activities"] if (a.get("card") or {}).get("type") == "skill"]


# --- The file format ---------------------------------------------------------------------------


def test_frontmatter_reads_and_writes_like_other_tools() -> None:
    meta, body = split("---\nname: a\ndescription: Do a thing\nallowed-tools: [Bash]\n---\n\n# Steps\n")
    assert meta == {"name": "a", "description": "Do a thing", "allowed-tools": ["Bash"]}
    assert body == "# Steps\n"
    # Not YAML (an unquoted colon): the lines are read as they are.
    meta, _ = split("---\nname: b\ndescription: Use when: the user asks\n---\nbody")
    assert meta["description"] == "Use when: the user asks"
    # No frontmatter, a byte-order mark, Windows line ends.
    assert split("just text") == ({}, "just text")
    assert split("﻿---\r\nname: c\r\n---\r\nx")[0] == {"name": "c"}
    # Written back: name and description first, other keys kept, awkward text quoted.
    text = render({"allowed-tools": ["Bash"], "description": "When: always", "name": "d"}, "x")
    assert text.startswith("---\nname: d\ndescription: 'When: always'\nallowed-tools:")
    assert split(text)[0]["description"] == "When: always"


# --- The library -------------------------------------------------------------------------------


def test_make_change_undo_rename_and_remove(server: str) -> None:
    made = _make(server, "Weekly Sales Report")
    try:
        assert made["name"] == "weekly-sales-report" and made["by"] == "user" and made["everyone"]
        folder = Path(made["path"])
        on_disk = (folder / "SKILL.md").read_text()
        assert on_disk.startswith("---\nname: weekly-sales-report\ndescription: How to do")
        assert "2. Total the week." in on_disk
        assert any(s["name"] == "weekly-sales-report" for s in httpx.get(f"{server}/skills", headers=AUTH).json())

        changed = httpx.patch(
            f"{server}/skills/weekly-sales-report", headers=AUTH, json={"body": "1. New steps only."}
        ).json()
        assert changed["body"].strip() == "1. New steps only." and changed["versions"] == 1
        back = httpx.post(f"{server}/skills/weekly-sales-report/undo", headers=AUTH).json()
        assert "2. Total the week." in back["body"] and back["versions"] == 0
        again = httpx.post(f"{server}/skills/weekly-sales-report/undo", headers=AUTH)
        assert again.status_code == 400 and "no earlier version" in again.json()["detail"]

        renamed = httpx.patch(f"{server}/skills/weekly-sales-report", headers=AUTH, json={"name": "sales week"}).json()
        assert renamed["name"] == "sales-week" and "name: sales-week" in (Path(renamed["path"]) / "SKILL.md").read_text()
        assert not folder.exists()
    finally:
        _drop(server, "weekly-sales-report")
        _drop(server, "sales-week")
    assert httpx.get(f"{server}/skills/sales-week", headers=AUTH).status_code == 404
    # Removed skills are moved aside, never deleted.
    removed = Path(os.environ["POLLY_DATA_DIR"]) / "skills" / ".polly" / "removed"
    assert any(p.name.startswith("sales-week-") for p in removed.iterdir())


def test_refuses_clashes_secrets_and_empty_names(server: str) -> None:
    _make(server, "clash")
    try:
        dup = httpx.post(f"{server}/skills", headers=AUTH, json={"name": "Clash", "description": "x"})
        assert dup.status_code == 400 and "already a skill" in dup.json()["detail"]
        key = httpx.post(
            f"{server}/skills",
            headers=AUTH,
            json={"name": "keys", "description": "x", "body": "use sk-ant-api03-abcdefghijklmnopqrstuv"},
        )
        assert key.status_code == 400 and "key or token" in key.json()["detail"]
        blank = httpx.post(f"{server}/skills", headers=AUTH, json={"name": "!!!", "description": "x"})
        assert blank.status_code == 400
    finally:
        _drop(server, "clash")


def test_who_has_a_skill(server: str) -> None:
    a, b = _agent(server, "Skilla"), _agent(server, "Skillb")
    _make(server, "only-a", everyone=False, agents=[a["id"], "agent-nobody"])
    _make(server, "for-all")
    try:
        detail = httpx.get(f"{server}/skills/only-a", headers=AUTH).json()
        assert detail["agents"] == [a["id"]] and not detail["everyone"]
        mine = {s["name"] for s in httpx.get(f"{server}/skills", headers=AUTH, params={"agentId": a["id"]}).json()}
        theirs = {s["name"] for s in httpx.get(f"{server}/skills", headers=AUTH, params={"agentId": b["id"]}).json()}
        assert {"only-a", "for-all"} <= mine and "only-a" not in theirs and "for-all" in theirs
        listed = _tool(server, b["id"], "list_skills").json()["result"]
        assert "only-a" not in [s["name"] for s in listed["skills"]]
        refused = _tool(server, b["id"], "read_skill", name="only-a")
        assert refused.status_code == 400 and "no skill called" in refused.json()["detail"]
        # Given to everyone, b has it too.
        httpx.patch(f"{server}/skills/only-a", headers=AUTH, json={"everyone": True})
        assert _tool(server, b["id"], "read_skill", name="only-a").status_code == 200
    finally:
        _drop(server, "only-a")
        _drop(server, "for-all")
        httpx.delete(f"{server}/agents/{a['id']}", headers=AUTH)
        httpx.delete(f"{server}/agents/{b['id']}", headers=AUTH)


# --- Reading -----------------------------------------------------------------------------------


def test_read_skill_and_its_files(server: str) -> None:
    agent = _agent(server, "Reader")
    made = _make(server, "with-files", body="Run scripts/total.py, then check references/notes.md.")
    folder = Path(made["path"])
    (folder / "scripts").mkdir()
    (folder / "scripts" / "total.py").write_text("print(1)\n")
    (folder / "references").mkdir()
    (folder / "references" / "notes.md").write_text("Notes.\n")
    try:
        got = _tool(server, agent["id"], "read_skill", name="with-files").json()["result"]
        assert got["folder"] == str(folder) and "scripts/total.py" in got["files"]
        assert got["instructions"].startswith("Run scripts/total.py")
        f = _tool(server, agent["id"], "read_skill", name="with-files", file="references/notes.md").json()["result"]
        assert f["text"] == "Notes.\n"
        for bad in ("../../state.json", "/etc/passwd", "../with-files/SKILL.md/.."):
            assert _tool(server, agent["id"], "read_skill", name="with-files", file=bad).status_code == 400
        detail = httpx.get(f"{server}/skills/with-files", headers=AUTH).json()
        assert detail["uses"] == 1 and detail["lastUsed"] > 0 and detail["files"] == 2
    finally:
        _drop(server, "with-files")
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


# --- Skills agents write -----------------------------------------------------------------------


def test_new_skill_waits_for_the_user_then_its_owner_changes_it(server: str) -> None:
    agent = _agent(server, "Writer")
    try:
        saved = _tool(
            server, agent["id"], "save_skill",
            name="Invoice Chase", description="Chase unpaid invoices politely.",
            instructions="1. List invoices over 30 days.\n2. Email each client.", why="You showed me how.",
        )
        assert saved.status_code == 200 and saved.json()["result"]["status"] == "waiting for the user"
        assert httpx.get(f"{server}/skills/invoice-chase", headers=AUTH).status_code == 404

        ask = next(a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a["id"].startswith("skillask-"))
        assert ask["agentId"] == agent["id"] and ask["card"]["kind"] == "new"
        [card] = _cards(server, agent["id"])
        assert card["status"] == "waiting" and card["askId"] == ask["id"] and card["why"] == "You showed me how."

        # Saved with a better name; the agent that wrote it has it, nobody else yet.
        edit = json.dumps({"name": "chase-invoices", "everyone": False})
        ok = httpx.post(f"{server}/approvals/{ask['id']}", headers=AUTH, json={"decision": "allow", "text": edit})
        assert ok.status_code == 200, ok.text
        skill = httpx.get(f"{server}/skills/chase-invoices", headers=AUTH).json()
        assert skill["by"] == agent["id"] and skill["agents"] == [agent["id"]] and not skill["everyone"]
        assert not any(a["id"] == ask["id"] for a in httpx.get(f"{server}/approvals", headers=AUTH).json())
        [card] = _cards(server, agent["id"])
        assert card["status"] == "saved" and card["name"] == "chase-invoices" and card["askId"] is None

        # Its own skill: changed at once, with Undo on the card.
        upd = _tool(
            server, agent["id"], "save_skill",
            name="chase-invoices", description="Chase unpaid invoices politely.",
            instructions="1. List invoices over 45 days.\n2. Email each client.\n3. Log it.",
        ).json()["result"]
        assert upd["status"] == "saved"
        assert "45 days" in httpx.get(f"{server}/skills/chase-invoices", headers=AUTH).json()["body"]
        cards = _cards(server, agent["id"])
        update = next(c for c in cards if c["kind"] == "update")
        assert update["canUndo"]
        # The first card's Undo no longer applies: the skill changed since.
        assert not next(c for c in cards if c["kind"] == "new")["canUndo"]
        undone = httpx.post(f"{server}/skill-drafts/{update['draftId']}/undo", headers=AUTH)
        assert undone.status_code == 200 and undone.json()["status"] == "undone"
        assert "30 days" in httpx.get(f"{server}/skills/chase-invoices", headers=AUTH).json()["body"]
        twice = httpx.post(f"{server}/skill-drafts/{update['draftId']}/undo", headers=AUTH)
        assert twice.status_code == 400
    finally:
        _drop(server, "chase-invoices")
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_changing_someone_elses_skill_is_asked_and_can_be_declined(server: str) -> None:
    agent = _agent(server, "Fixer")
    _make(server, "team-standup", body="1. Ask each person for yesterday and today.")
    try:
        got = _tool(
            server, agent["id"], "save_skill",
            name="team-standup", description="Run the standup.", instructions="1. Ask for blockers first.\n2. Then the rest.",
        ).json()["result"]
        assert got["status"] == "waiting for the user"
        assert "yesterday" in httpx.get(f"{server}/skills/team-standup", headers=AUTH).json()["body"]
        [card] = _cards(server, agent["id"])
        assert card["kind"] == "change"
        no = httpx.post(f"{server}/skill-drafts/{card['draftId']}/decline", headers=AUTH)
        assert no.status_code == 200 and no.json()["status"] == "declined"
        assert "yesterday" in httpx.get(f"{server}/skills/team-standup", headers=AUTH).json()["body"]
        late = httpx.post(f"{server}/approvals/skillask-{card['draftId']}", headers=AUTH, json={"decision": "allow"})
        assert late.status_code == 404
        # Asked again and saved from the card: the change keeps the old version for Undo.
        _tool(server, agent["id"], "save_skill", name="team-standup", description="Run the standup.", instructions="1. Blockers first, always.")
        card = next(c for c in _cards(server, agent["id"]) if c["status"] == "waiting")
        saved = httpx.post(f"{server}/skill-drafts/{card['draftId']}/save", headers=AUTH, json={})
        assert saved.status_code == 200
        detail = httpx.get(f"{server}/skills/team-standup", headers=AUTH).json()
        assert "Blockers first" in detail["body"] and detail["versions"] == 1 and detail["changedBy"] == agent["id"]
        assert detail["by"] == "user"
    finally:
        _drop(server, "team-standup")
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_limits_on_what_agents_write(server: str) -> None:
    agent = _agent(server, "Eager")
    other = _agent(server, "Other")
    _make(server, "private-one", everyone=False, agents=[other["id"]])
    try:
        short = _tool(server, agent["id"], "save_skill", name="x", description="y", instructions="do it")
        assert short.status_code == 400 and "steps" in short.json()["detail"]
        secret = _tool(server, agent["id"], "save_skill", name="x", description="y", instructions="Log in with ghp_" + "a" * 36)
        assert secret.status_code == 400
        hidden = _tool(server, agent["id"], "save_skill", name="private-one", description="y", instructions=STEPS)
        assert hidden.status_code == 400 and "do not have" in hidden.json()["detail"]
        for i in range(OPEN_DRAFTS):
            assert _tool(server, agent["id"], "save_skill", name=f"idea {i}", description="y", instructions=STEPS).status_code == 200
        # The same skill again replaces its draft; a new one past the limit is refused.
        assert _tool(server, agent["id"], "save_skill", name="idea 0", description="better", instructions=STEPS).status_code == 200
        assert len([c for c in _cards(server, agent["id"]) if c["status"] == "waiting"]) == OPEN_DRAFTS
        more = _tool(server, agent["id"], "save_skill", name="idea 9", description="y", instructions=STEPS)
        assert more.status_code == 400 and "waiting" in more.json()["detail"]
        assert _tool(server, agent["id"], "no_such_tool").status_code == 400
        assert _tool(server, "agent-ghost", "list_skills").status_code == 404
    finally:
        _drop(server, "private-one")
        httpx.delete(f"{server}/agents/{other['id']}", headers=AUTH)
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)
    # An agent that left takes its waiting skills with it.
    assert not any(a["agentId"] == agent["id"] for a in httpx.get(f"{server}/approvals", headers=AUTH).json())


# --- Import ------------------------------------------------------------------------------------


def test_import_from_another_tools_folder(server: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    home = tmp_path / "home"
    src = home / ".claude" / "skills" / "Pdf Tools"
    (src / "scripts").mkdir(parents=True)
    (src / "SKILL.md").write_text(
        "---\nname: pdf-tools\ndescription: Fill PDF forms: use when asked\nallowed-tools: Bash\n---\n\n# PDF\nRun scripts/fill.py.\n"
    )
    (src / "scripts" / "fill.py").write_text("print('fill')\n")
    (src / "scripts" / "linked.py").symlink_to(tmp_path / "outside.py")
    (tmp_path / "outside.py").write_text("secret\n")
    nested = home / ".hermes" / "skills" / "research" / "arxiv"
    nested.mkdir(parents=True)
    (nested / "SKILL.md").write_text("# Search arXiv\nSteps here.\n")
    monkeypatch.setenv("HOME", str(home))
    try:
        found = {s["name"]: s for s in httpx.get(f"{server}/skills/importable", headers=AUTH).json()}
        assert found["pdf-tools"]["where"] == "Claude Code" and not found["pdf-tools"]["taken"]
        assert found["arxiv"]["where"] == "Hermes"
        made = httpx.post(f"{server}/skills/import", headers=AUTH, json={"path": found["pdf-tools"]["path"]}).json()
        assert made["name"] == "pdf-tools" and made["source"] == str(src.resolve())
        assert made["fileList"] == ["scripts/fill.py"]
        meta, _ = split((Path(made["path"]) / "SKILL.md").read_text())
        assert meta["allowed-tools"] == "Bash" and meta["description"] == "Fill PDF forms: use when asked"
        # A skill with no description gets its first line.
        arxiv = httpx.post(f"{server}/skills/import", headers=AUTH, json={"path": str(nested)}).json()
        assert arxiv["description"] == "Search arXiv"
        assert httpx.get(f"{server}/skills/importable", headers=AUTH).json()[0]["taken"]
        again = httpx.post(f"{server}/skills/import", headers=AUTH, json={"path": str(src)})
        assert again.status_code == 400 and "already" in again.json()["detail"]
        nothing = httpx.post(f"{server}/skills/import", headers=AUTH, json={"path": str(tmp_path)})
        assert nothing.status_code == 400
    finally:
        _drop(server, "pdf-tools")
        _drop(server, "arxiv")


# --- What a session is told, and the tool server ------------------------------------------------


def test_session_is_told_its_skills(server: str) -> None:
    agent = _agent(server, "Briefed")
    svc = skills.service
    assert svc is not None
    record = svc.manager.agents[agent["id"]].record
    try:
        told = svc.digest(record)
        assert "save_skill" in told and "read_skill" in told
        _make(server, "brief-me", everyone=False, agents=[agent["id"]])
        told = svc.digest(record)
        assert "- brief-me: How to do brief-me." in told
    finally:
        _drop(server, "brief-me")
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_tool_server_lists_and_forwards(server: str) -> None:
    agent = _agent(server, "Wired")
    backend = mcp_server.Backend(server, AUTH["Authorization"].split()[1], agent["id"])
    try:
        listed = mcp_server.handle(backend, {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
        assert [t["name"] for t in listed["result"]["tools"]] == ["list_skills", "read_skill", "save_skill"]
        got = mcp_server.handle(
            backend,
            {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "read_skill", "arguments": {"name": "nope"}}},
        )
        assert got["result"]["isError"] and "no skill called" in got["result"]["content"][0]["text"]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_resolver_leaves_other_asks_alone() -> None:
    svc = skills.service
    assert svc is not None
    assert svc.resolve("callask-123", Decide(decision="allow")) is False
    assert svc.resolve("skillask-missing", Decide(decision="allow")) is False


def test_skill_cards_are_kept_on_disk_at_once(server: str) -> None:
    agent = _agent(server, "Keeper")
    try:
        _tool(server, agent["id"], "save_skill", name="kept-card", description="d", instructions=STEPS)
        saved = Path(os.environ["POLLY_DATA_DIR"]) / "transcripts" / f"{agent['id']}.json"
        cards = [a for a in json.loads(saved.read_text())["activities"] if (a.get("card") or {}).get("type") == "skill"]
        assert [c["card"]["status"] for c in cards] == ["waiting"]
        httpx.post(f"{server}/skill-drafts/{cards[0]['card']['draftId']}/decline", headers=AUTH)
        cards = [a for a in json.loads(saved.read_text())["activities"] if (a.get("card") or {}).get("type") == "skill"]
        assert [c["card"]["status"] for c in cards] == ["declined"]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)
