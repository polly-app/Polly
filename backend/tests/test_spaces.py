"""Spaces: what the office reads from a page, writes and edits, limits, who may reach which space,
saved state, the screens' choices, and the routes and tool calls end to end."""

import asyncio
import json
from pathlib import Path

import httpx
import pytest
from conftest import AUTH

from polly_backend.agents.models import AgentRecord, Desk
from polly_backend.spaces import tools
from polly_backend.spaces.extract import read_facts
from polly_backend.spaces.models import HTML_LIMIT, STATE_LIMIT, Edit
from polly_backend.spaces.service import SpaceError, SpaceService
from polly_backend.spaces.store import SpaceStore


@pytest.fixture
def svc(tmp_path: Path) -> tuple[SpaceService, list[dict]]:
    events: list[dict] = []
    return SpaceService(SpaceStore(tmp_path), events.append), events


def agent(agent_id: str = "agent-ava", team: str | None = None) -> AgentRecord:
    return AgentRecord(
        id=agent_id, name="Ava", harness="test-agent", desk=Desk(level=1, index=0), team_id=team
    )


PAGE = """<style>h1{color:red}</style><h1>Weekly <em>report</em></h1>
<script>const x = "<p>not this</p>";</script>
<p>Sales were   up this week,
with two new customers.</p>
<div class="stat"><span>Revenue</span><b data-stat="Revenue">$12.4k</b></div>
<div class="stat" data-stat="Open tasks">Open tasks: 7</div>
<span data-stat="">ignored</span><span data-stat="Empty"></span>
<ul><li>unclosed<li data-stat="Churn">2%</ul>
"""


def test_the_office_reads_the_title_summary_and_highlights() -> None:
    facts = read_facts(PAGE)
    assert facts.title == "Weekly report"
    assert facts.summary == "Sales were up this week, with two new customers."
    assert [(h.label, h.value) for h in facts.highlights] == [
        ("Revenue", "$12.4k"),
        ("Open tasks", "7"),
        ("Churn", "2%"),
    ]
    assert read_facts("<p>" + "word " * 100 + "</p>").summary.endswith("…")
    assert read_facts("<div>no tags we read").title == ""


def test_write_then_edit_keeps_one_space_and_its_history(svc) -> None:
    service, events = svc
    first = service.write("agent-ava", "agent", PAGE, by="agent-ava", note="First go")
    assert first.version == 1 and first.title == "Weekly report" and first.kind == "agent"
    assert events[-1]["type"] == "space.updated" and events[-1]["space"]["ownerId"] == "agent-ava"
    second = service.edit(
        "agent-ava",
        [Edit(find="$12.4k", replace="$13.1k"), Edit(find="two new", replace="three new")],
        by="agent-ava",
        note="New numbers",
    )
    assert second.version == 2 and second.highlights[0].value == "$13.1k"
    assert second.created_at == first.created_at
    assert [c.version for c in second.history] == [2, 1]
    assert second.history[0].note == "New numbers" and second.history[0].by == "agent-ava"
    assert "three new" in service.get("agent-ava").html
    assert service.store.versions("agent-ava") == [1, 2]
    # A given title stays through edits that leave the heading alone, and follows a new heading.
    titled = service.write("agent-ava", "agent", PAGE, by="agent-ava", title="Sales")
    kept = service.edit("agent-ava", [Edit(find="Churn", replace="Lost")], by="agent-ava")
    assert titled.title == kept.title == "Sales"
    moved = service.edit("agent-ava", [Edit(find="Weekly", replace="Monthly")], by="agent-ava")
    assert moved.title == "Monthly report"


def test_an_edit_that_does_not_match_once_changes_nothing(svc) -> None:
    service, _ = svc
    service.write("agent-ava", "agent", "<p>a b a</p>", by="agent-ava")
    with pytest.raises(SpaceError, match="Edit 2: the text to find is in the space 2 times"):
        service.edit("agent-ava", [Edit(find="b", replace="c"), Edit(find="a", replace="z")], by="x")
    with pytest.raises(SpaceError, match="Edit 1: the text to find is not in the space"):
        service.edit("agent-ava", [Edit(find="nope", replace="z")], by="x")
    assert service.get("agent-ava").html == "<p>a b a</p>" and service.meta("agent-ava").version == 1
    with pytest.raises(SpaceError, match="no space yet"):
        service.edit("agent-bo", [Edit(find="a", replace="b")], by="agent-bo")


def test_limits_are_refused_in_words(svc) -> None:
    service, _ = svc
    with pytest.raises(SpaceError, match="empty"):
        service.write("agent-ava", "agent", "  ", by="agent-ava")
    with pytest.raises(SpaceError, match="at most"):
        service.write("agent-ava", "agent", "x" * (HTML_LIMIT + 1), by="agent-ava")
    with pytest.raises(SpaceError):
        service.write("../etc", "agent", "<p>x</p>", by="agent-ava")
    long = service.write("agent-ava", "agent", "<p>x</p>", by="a", title="T" * 200, note="N" * 900)
    assert len(long.title) <= 80 and len(long.history[0].note) <= 200
    with pytest.raises(SpaceError, match="at most"):
        service.set_state("agent-ava", {"big": "x" * STATE_LIMIT})


def test_saved_state_round_trips(svc) -> None:
    service, events = svc
    with pytest.raises(SpaceError, match="no such space"):
        service.set_state("agent-ava", {"a": 1})
    service.write("agent-ava", "agent", "<p>x</p>", by="agent-ava")
    service.set_state("agent-ava", {"ticked": {"plan": True}, "rate": 4.5})
    assert service.get("agent-ava").state == {"ticked": {"plan": True}, "rate": 4.5}
    assert events[-1] == {"type": "space.state", "id": "agent-ava"}
    # Saving state is not a new version.
    assert service.meta("agent-ava").version == 1


def test_screen_choices_and_removal(svc) -> None:
    service, events = svc
    service.write("team-1", "group", "<p>team</p>", by="agent-ava")
    assert service.choose("hq:L3-S1", "team-1") == {"hq:L3-S1": "team-1"}
    assert service.choose("dept-x:L1-S1", "") == {"hq:L3-S1": "team-1", "dept-x:L1-S1": ""}
    assert service.choose("dept-x:L1-S1", None) == {"hq:L3-S1": "team-1"}
    for bad_key, space in (("hq:floor", "team-1"), ("x y:L1-S1", None)):
        with pytest.raises(SpaceError, match="not a space screen"):
            service.choose(bad_key, space)
    with pytest.raises(SpaceError, match="no such space"):
        service.choose("hq:L4-S2", "team-404")
    assert service.remove("team-1") and not service.remove("team-1")
    assert service.screens() == {}
    assert [e["type"] for e in events[-2:]] == ["space.screens", "space.removed"]


def test_spaces_whose_owner_is_gone_are_removed(tmp_path: Path) -> None:
    """At start, spaces of agents and teams that are gone are cleared (teams never survive a
    restart); a department's space goes when the department is removed, and not before."""
    from types import SimpleNamespace

    from fastapi import FastAPI

    from polly_backend.spaces import wiring

    old = SpaceService(SpaceStore(tmp_path), lambda e: None)
    for space_id, kind in (
        ("agent-ava", "agent"),
        ("agent-gone", "agent"),
        ("team-1a2b3c4d", "group"),
        ("dept-5e6f7a8b", "group"),
    ):
        old.write(space_id, kind, "<p>x</p>", by="agent-ava")
    old.choose("hq:L1-S1", "agent-gone")

    events: list[dict] = []
    manager = SimpleNamespace(
        store=SimpleNamespace(root=str(tmp_path)),
        hub=SimpleNamespace(publish=events.append),
        agents={"agent-ava": object()},
        mcp_providers=[],
        auto_approvers=[],
        preamble_parts=[],
        removal_listeners=[],
    )
    departments = SimpleNamespace(removal_listeners=[])
    svc = wiring.install(FastAPI(), lambda: None, manager, departments=departments)
    assert [m.id for m in svc.list()] == ["dept-5e6f7a8b", "agent-ava"]
    assert svc.screens() == {}

    for listener in departments.removal_listeners:
        listener("dept-5e6f7a8b")
    assert [m.id for m in svc.list()] == ["agent-ava"]
    assert {"type": "space.removed", "id": "dept-5e6f7a8b"} in events

    # With no agents loaded (a store that failed to load), no agent's space is judged gone.
    manager.agents = {}
    wiring.install(FastAPI(), lambda: None, manager)
    assert [m.id for m in svc.list()] == ["agent-ava"]


def test_tools_reach_only_the_callers_space_and_its_team(svc) -> None:
    service, _ = svc
    loner = agent("agent-solo")
    with pytest.raises(tools.ToolError, match="not on a team"):
        tools.call(service, loner, "space_read", {"space": "team"})
    assert tools.call(service, loner, "space_read", {})["exists"] is False
    made = tools.call(service, loner, "space_write", {"html": PAGE, "note": "hi"})
    assert made["version"] == 1 and made["highlights"][0] == {"label": "Revenue", "value": "$12.4k"}
    # The agent is never taken from the arguments.
    tools.call(service, loner, "space_write", {"html": "<p>mine</p>", "agentId": "agent-ava"})
    assert service.meta("agent-ava") is None and "mine" in service.get("agent-solo").html

    member = agent("agent-ava", team="team-9")
    tools.call(service, member, "space_write", {"space": "team", "html": "<h1>Tracker</h1>"})
    shared = service.meta("team-9")
    assert shared.kind == "group" and shared.updated_by == "agent-ava"
    other = agent("agent-bo", team="team-9")
    edited = tools.call(
        service, other, "space_edit",
        {"space": "team", "edits": [{"find": "Tracker", "replace": "Team tracker"}]},
    )
    assert edited["title"] == "Team tracker" and service.meta("team-9").history[0].by == "agent-bo"
    with pytest.raises(tools.ToolError, match="no space tool"):
        tools.call(service, loner, "space_delete", {})
    with pytest.raises(tools.ToolError):
        tools.call(service, loner, "space_edit", {"edits": "find this"})


def test_every_session_is_told_about_spaces() -> None:
    alone = tools.preamble(agent())
    assert "polly-spaces" in alone and "space_edit" in alone and "data-stat" in alone
    assert 'space: "team"' not in alone
    assert 'space: "team"' in tools.preamble(agent(team="team-1"))
    assert {t["name"] for t in tools.tools_list()} == {"space_read", "space_write", "space_edit"}


def test_the_practice_agent_makes_then_edits_its_space_with_the_real_tool_server(
    server: str,
) -> None:
    from acp import schema

    from polly_backend import main
    from polly_backend.agents import practice_space

    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Practice"}).json()
    try:
        record = main.agents.agents[made["id"]].record
        servers = [s for provide in main.agents.mcp_providers for s in provide(record)]
        found = practice_space.space_server(servers)
        assert found is not None
        env = [
            schema.EnvVariable(name=e.name, value=server if e.name == "POLLY_BACKEND_URL" else e.value)
            for e in found.env
        ]
        tool_server = found.model_copy(update={"env": env})
        said: list[str] = []

        async def say(text: str) -> None:
            said.append(text)

        asyncio.run(practice_space.act(tool_server, "make me a dashboard", say))
        first = httpx.get(f"{server}/spaces/{made['id']}", headers=AUTH).json()
        assert first["version"] == 1 and first["title"] == "Practice board", said
        assert {"label": "Asked", "value": "1"} in first["highlights"]
        assert "data-chart" in first["html"] and "Polly.state.set" in first["html"]

        asyncio.run(practice_space.act(tool_server, "update the <tracker>", say))
        second = httpx.get(f"{server}/spaces/{made['id']}", headers=AUTH).json()
        assert second["version"] == 2 and second["history"][0]["note"] == "Counted request 2."
        assert {"label": "Asked", "value": "2"} in second["highlights"]
        assert "Last asked: update the &lt;tracker&gt;" in second["html"]
        assert "request 2 is counted" in said[-1]
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_routes_and_tool_calls_end_to_end(server: str) -> None:
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Spacey"}).json()
    try:
        tool = f"{server}/space-tools"
        listed = httpx.get(f"{tool}?agentId={made['id']}", headers=AUTH).json()
        assert {t["name"] for t in listed} == {"space_read", "space_write", "space_edit"}
        wrote = httpx.post(
            f"{tool}/space_write",
            headers=AUTH,
            json={"agentId": made["id"], "args": {"html": PAGE, "note": "Made it"}},
        )
        assert wrote.status_code == 200 and wrote.json()["result"]["version"] == 1
        refused = httpx.post(
            f"{tool}/space_edit",
            headers=AUTH,
            json={"agentId": made["id"], "args": {"edits": [{"find": "zzz", "replace": "y"}]}},
        )
        assert refused.status_code == 400 and "not in the space" in refused.json()["detail"]
        nobody = httpx.post(f"{tool}/space_read", headers=AUTH, json={"agentId": "x", "args": {}})
        assert nobody.status_code == 404

        metas = httpx.get(f"{server}/spaces", headers=AUTH).json()
        mine = next(m for m in metas if m["id"] == made["id"])
        assert mine["title"] == "Weekly report" and mine["history"][0]["note"] == "Made it"
        assert "html" not in mine
        full = httpx.get(f"{server}/spaces/{made['id']}", headers=AUTH).json()
        assert "Weekly" in full["html"] and full["state"] == {}
        put = httpx.put(
            f"{server}/spaces/{made['id']}/state", headers=AUTH, json={"state": {"rate": 3}}
        )
        assert put.status_code == 200
        read = httpx.post(
            f"{tool}/space_read", headers=AUTH, json={"agentId": made["id"], "args": {}}
        )
        assert read.json()["result"]["state"] == {"rate": 3}
        assert httpx.put(
            f"{server}/spaces/nope/state", headers=AUTH, json={"state": {}}
        ).status_code == 404

        key = "hq:L2-S1"
        chosen = httpx.put(
            f"{server}/space-screens/{key}", headers=AUTH, json={"spaceId": made["id"]}
        )
        assert chosen.json()["screens"][key] == made["id"]
        assert httpx.get(f"{server}/space-screens", headers=AUTH).json()["screens"][key]
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
    # The space goes with its agent, and so does the screen's choice of it.
    assert httpx.get(f"{server}/spaces/{made['id']}", headers=AUTH).status_code == 404
    assert "hq:L2-S1" not in httpx.get(f"{server}/space-screens", headers=AUTH).json()["screens"]
    assert httpx.get(f"{server}/spaces", headers=AUTH).status_code == 200
    json.dumps(httpx.get(f"{server}/spaces", headers=AUTH).json())
