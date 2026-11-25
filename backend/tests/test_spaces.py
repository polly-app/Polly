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
    ava = first.id
    assert ava.startswith("agent-ava-") and len(ava) == len("agent-ava-") + 6
    assert first.version == 1 and first.title == "Weekly report" and first.kind == "agent"
    assert first.main and events[-1]["space"]["main"] is True
    assert events[-1]["type"] == "space.updated" and events[-1]["space"]["ownerId"] == "agent-ava"
    second = service.edit(
        ava,
        [Edit(find="$12.4k", replace="$13.1k"), Edit(find="two new", replace="three new")],
        by="agent-ava",
        note="New numbers",
    )
    assert second.version == 2 and second.highlights[0].value == "$13.1k"
    assert second.created_at == first.created_at
    assert [c.version for c in second.history] == [2, 1]
    assert second.history[0].note == "New numbers" and second.history[0].by == "agent-ava"
    assert "three new" in service.get(ava).html
    assert service.store.versions(ava) == [1, 2]
    # A given title stays through edits that leave the heading alone, and follows a new heading.
    titled = service.write("agent-ava", "agent", PAGE, by="agent-ava", space_id=ava, title="Sales")
    kept = service.edit(ava, [Edit(find="Churn", replace="Lost")], by="agent-ava")
    assert titled.title == kept.title == "Sales" and titled.id == ava
    moved = service.edit(ava, [Edit(find="Weekly", replace="Monthly")], by="agent-ava")
    assert moved.title == "Monthly report"


def test_an_edit_that_does_not_match_once_changes_nothing(svc) -> None:
    service, _ = svc
    ava = service.write("agent-ava", "agent", "<p>a b a</p>", by="agent-ava").id
    with pytest.raises(SpaceError, match="Edit 2: the text to find is in the space 2 times"):
        service.edit(ava, [Edit(find="b", replace="c"), Edit(find="a", replace="z")], by="x")
    with pytest.raises(SpaceError, match="Edit 1: the text to find is not in the space"):
        service.edit(ava, [Edit(find="nope", replace="z")], by="x")
    assert service.get(ava).html == "<p>a b a</p>" and service.meta(ava).version == 1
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
    with pytest.raises(SpaceError):
        service.write("agent-ava", "agent", "<p>x</p>", by="agent-ava", space_id="../etc")
    long = service.write("agent-ava", "agent", "<p>x</p>", by="a", title="T" * 200, note="N" * 900)
    assert len(long.title) <= 80 and len(long.history[0].note) <= 200
    with pytest.raises(SpaceError, match="at most"):
        service.set_state(long.id, {"big": "x" * STATE_LIMIT})
    # A long owner id still makes a space id the store can keep.
    far = service.write("a" * 80, "agent", "<p>x</p>", by="a")
    assert len(far.id) <= 80 and service.meta(far.id).owner_id == "a" * 80
    # Another owner's space is not replaced.
    with pytest.raises(SpaceError, match="someone else"):
        service.write("agent-bo", "agent", "<p>x</p>", by="agent-bo", space_id=long.id)


def test_saved_state_round_trips(svc) -> None:
    service, events = svc
    with pytest.raises(SpaceError, match="no such space"):
        service.set_state("agent-ava", {"a": 1})
    ava = service.write("agent-ava", "agent", "<p>x</p>", by="agent-ava").id
    service.set_state(ava, {"ticked": {"plan": True}, "rate": 4.5})
    assert service.get(ava).state == {"ticked": {"plan": True}, "rate": 4.5}
    assert events[-1] == {"type": "space.state", "id": ava}
    # Saving state is not a new version.
    assert service.meta(ava).version == 1


def test_screen_choices_and_removal(svc) -> None:
    service, events = svc
    team = service.write("team-1", "group", "<p>team</p>", by="agent-ava").id
    assert service.choose("hq:L3-S1", team) == {"hq:L3-S1": team}
    assert service.choose("dept-x:L1-S1", "") == {"hq:L3-S1": team, "dept-x:L1-S1": ""}
    assert service.choose("dept-x:L1-S1", None) == {"hq:L3-S1": team}
    for bad_key, space in (("hq:floor", team), ("x y:L1-S1", None)):
        with pytest.raises(SpaceError, match="not a space screen"):
            service.choose(bad_key, space)
    with pytest.raises(SpaceError, match="no such space"):
        service.choose("hq:L4-S2", "team-404")
    assert service.remove(team) and not service.remove(team)
    assert service.screens() == {}
    assert [e["type"] for e in events[-2:]] == ["space.screens", "space.removed"]


def test_spaces_whose_owner_is_gone_are_removed(tmp_path: Path, monkeypatch) -> None:
    """At start, spaces of agents and teams that are gone are cleared, judged by their owner; a
    team's stay while the team does, and a department's go when the department is removed, all of
    them, and not before."""
    from types import SimpleNamespace

    from fastapi import FastAPI

    from polly_backend.spaces import wiring
    from polly_backend.teams import wiring as teams

    monkeypatch.setattr(teams, "service", SimpleNamespace(teams={"team-kept": object()}))
    old = SpaceService(SpaceStore(tmp_path), lambda e: None)
    for space_id, kind in (
        ("agent-ava", "agent"),
        ("agent-gone", "agent"),
        ("team-1a2b3c4d", "group"),
        ("dept-5e6f7a8b", "group"),
    ):
        # Spaces made before an owner could keep several: the owner's id is the space's.
        old.write(space_id, kind, "<p>x</p>", by="agent-ava", space_id=space_id)
    # Newer ones are judged by their owner, not their id.
    second = old.write("agent-gone", "agent", "<p>y</p>", by="agent-gone").id
    kept = old.write("team-kept", "group", "<p>t</p>", by="agent-ava").id
    studio = old.write("dept-5e6f7a8b", "group", "<p>s</p>", by="agent-ava").id
    old.choose("hq:L1-S1", "agent-gone")
    old.choose("hq:L1-S2", second)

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
    assert [m.id for m in svc.list()] == [studio, kept, "dept-5e6f7a8b", "agent-ava"]
    assert svc.screens() == {}

    for listener in departments.removal_listeners:
        listener("dept-5e6f7a8b")
    assert [m.id for m in svc.list()] == [kept, "agent-ava"]
    assert {"type": "space.removed", "id": "dept-5e6f7a8b"} in events
    assert {"type": "space.removed", "id": studio} in events

    # With no agents loaded (a store that failed to load), no agent's space is judged gone.
    manager.agents = {}
    wiring.install(FastAPI(), lambda: None, manager)
    assert [m.id for m in svc.list()] == [kept, "agent-ava"]

    # An agent removed takes all of its spaces.
    svc.write("agent-ava", "agent", "<p>z</p>", by="agent-ava")
    for listener in manager.removal_listeners:
        listener("agent-ava")
    assert [m.id for m in svc.list()] == [kept]


def test_an_owner_keeps_several_spaces_with_one_main(svc) -> None:
    service, events = svc
    first = service.write("agent-ava", "agent", "<h1>Report</h1>", by="agent-ava")
    second = service.write("agent-ava", "agent", "<h1>Tracker</h1>", by="agent-ava")
    third = service.write("agent-ava", "agent", "<h1>Plan</h1>", by="agent-ava")
    assert first.main and not second.main and not third.main
    assert [m.id for m in service.of_owner("agent-ava")] == [first.id, third.id, second.id]
    assert service.main_of("agent-ava").id == first.id and service.main_of("agent-bo") is None
    # Writing the main one again keeps it main.
    service.write("agent-ava", "agent", "<h1>Report 2</h1>", by="agent-ava", space_id=first.id)
    assert service.meta(first.id).main

    events.clear()
    made = service.make_main(second.id)
    assert made.main and service.main_of("agent-ava").id == second.id
    changed = {e["space"]["id"]: e["space"]["main"] for e in events if e["type"] == "space.updated"}
    assert changed == {first.id: False, second.id: True}
    assert [m.main for m in service.of_owner("agent-ava")] == [True, False, False]

    renamed = service.rename(third.id, "  The   plan  ")
    assert renamed.title == "The plan" and service.meta(third.id).version == 1
    with pytest.raises(SpaceError, match="needs a title"):
        service.rename(third.id, "  ")
    with pytest.raises(SpaceError, match="no such space"):
        service.make_main("agent-ava-000000")

    # Removing the main one makes the most recently updated other one main.
    service.write("agent-ava", "agent", "<h1>Report 3</h1>", by="agent-ava", space_id=first.id)
    events.clear()
    assert service.remove(second.id)
    assert service.main_of("agent-ava").id == first.id
    assert {"type": "space.updated", "space": service.meta(first.id).wire()} in events
    assert service.remove(first.id) and service.main_of("agent-ava").id == third.id
    assert service.remove(third.id) and service.of_owner("agent-ava") == []
    # A new first space is main again.
    assert service.write("agent-ava", "agent", "<p>x</p>", by="agent-ava").main


def test_an_owner_keeps_at_most_twelve_spaces(svc) -> None:
    from polly_backend.spaces.models import SPACES_PER_OWNER

    service, _ = svc
    made = [
        service.write("team-1", "group", f"<p>{n}</p>", by="agent-ava").id
        for n in range(SPACES_PER_OWNER)
    ]
    assert len(set(made)) == SPACES_PER_OWNER
    with pytest.raises(SpaceError, match="already 12 spaces"):
        service.write("team-1", "group", "<p>one more</p>", by="agent-ava")
    # The ones there are can still change, and another owner is not counted.
    service.write("team-1", "group", "<p>again</p>", by="agent-ava", space_id=made[3])
    service.write("team-2", "group", "<p>x</p>", by="agent-ava")


def test_spaces_from_before_several_take_the_oldest_as_main(tmp_path: Path) -> None:
    """Records saved with no `main` (and owner id as their id) read as main when they are the
    owner's oldest; a new space next to one keeps the old one main, on disk too."""
    store = SpaceStore(tmp_path)
    service = SpaceService(store, lambda e: None)
    service.write("agent-ava", "agent", "<h1>Old</h1>", by="agent-ava", space_id="agent-ava")
    raw = json.loads((store.folder("agent-ava") / "space.json").read_text())
    raw.pop("main")
    (store.folder("agent-ava") / "space.json").write_text(json.dumps(raw))
    assert store.meta("agent-ava").main is False
    assert service.meta("agent-ava").main and service.list()[0].main
    newer = service.write("agent-ava", "agent", "<h1>New</h1>", by="agent-ava")
    assert not newer.main and store.meta("agent-ava").main
    assert [m.id for m in service.of_owner("agent-ava")] == ["agent-ava", newer.id]


def test_tools_reach_only_the_callers_space_and_its_team(svc) -> None:
    service, _ = svc
    loner = agent("agent-solo")
    with pytest.raises(tools.ToolError, match="not on a team"):
        tools.call(service, loner, "space_read", {"space": "team"})
    assert tools.call(service, loner, "space_read", {})["exists"] is False
    made = tools.call(service, loner, "space_write", {"html": PAGE, "note": "hi"})
    assert made["version"] == 1 and made["highlights"][0] == {"label": "Revenue", "value": "$12.4k"}
    assert made["main"] is True and made["id"].startswith("agent-solo-")
    # The agent is never taken from the arguments.
    tools.call(service, loner, "space_write", {"html": "<p>mine</p>", "agentId": "agent-ava"})
    assert service.of_owner("agent-ava") == [] and "mine" in service.get(made["id"]).html
    assert len(service.of_owner("agent-solo")) == 1

    member = agent("agent-ava", team="team-9")
    tools.call(service, member, "space_write", {"space": "team", "html": "<h1>Tracker</h1>"})
    shared = service.main_of("team-9")
    assert shared.kind == "group" and shared.updated_by == "agent-ava"
    other = agent("agent-bo", team="team-9")
    edited = tools.call(
        service, other, "space_edit",
        {"space": "team", "edits": [{"find": "Tracker", "replace": "Team tracker"}]},
    )
    assert edited["title"] == "Team tracker" and service.meta(shared.id).history[0].by == "agent-bo"
    assert edited["id"] == shared.id and edited["space"] == "team"
    with pytest.raises(tools.ToolError, match="no space tool"):
        tools.call(service, loner, "space_delete", {})
    with pytest.raises(tools.ToolError):
        tools.call(service, loner, "space_edit", {"edits": "find this"})
    with pytest.raises(tools.ToolError, match="no space yet"):
        tools.call(service, member, "space_edit", {"edits": [{"find": "a", "replace": "b"}]})


def test_tools_keep_several_spaces_by_page(svc) -> None:
    service, _ = svc
    ava = agent("agent-ava", team="team-9")
    main = tools.call(service, ava, "space_write", {"html": "<h1>Report</h1>"})
    with pytest.raises(tools.ToolError, match="needs a `title`"):
        tools.call(service, ava, "space_write", {"html": "<h1>Budget</h1>", "new": True})
    extra = tools.call(
        service, ava, "space_write", {"html": "<h1>Budget</h1>", "new": True, "title": "Budget"}
    )
    assert extra["id"] != main["id"] and extra["main"] is False and extra["title"] == "Budget"
    team = tools.call(service, ava, "space_write", {"html": "<h1>Board</h1>", "space": "team"})

    listed = tools.call(service, ava, "space_list", {})
    assert [s["id"] for s in listed["mine"]] == [main["id"], extra["id"]]
    assert listed["mine"][0]["main"] is True and listed["mine"][1]["title"] == "Budget"
    assert set(listed["mine"][0]) == {"id", "title", "summary", "main", "version", "updatedAt"}
    assert [s["id"] for s in listed["team"]] == [team["id"]]
    assert "team" not in tools.call(service, agent("agent-solo"), "space_list", {})

    # Without a page: the main one. With one: that one, the caller's or its team's.
    assert tools.call(service, ava, "space_read", {})["id"] == main["id"]
    read = tools.call(service, ava, "space_read", {"page": extra["id"]})
    assert read["html"] == "<h1>Budget</h1>" and read["main"] is False
    edited = tools.call(
        service, ava, "space_edit",
        {"page": extra["id"], "edits": [{"find": "Budget", "replace": "Costs"}]},
    )
    assert edited["id"] == extra["id"] and edited["version"] == 2
    assert service.get(main["id"]).html == "<h1>Report</h1>"
    tools.call(service, ava, "space_write", {"page": team["id"], "html": "<h1>Board 2</h1>"})
    assert service.meta(team["id"]).version == 2
    rewritten = tools.call(service, ava, "space_write", {"html": "<h1>Report 2</h1>"})
    assert rewritten["id"] == main["id"] and rewritten["version"] == 2
    with pytest.raises(tools.ToolError, match="not both"):
        tools.call(
            service, ava, "space_write",
            {"page": extra["id"], "new": True, "title": "X", "html": "<p>x</p>"},
        )

    # Another agent's space, or another team's, is refused.
    bo = agent("agent-bo", team="team-7")
    for page in (main["id"], team["id"], "nope"):
        with pytest.raises(tools.ToolError, match="not one of your spaces"):
            tools.call(service, bo, "space_read", {"page": page})
    with pytest.raises(tools.ToolError, match="not one of your spaces"):
        tools.call(service, bo, "space_write", {"page": main["id"], "html": "<p>x</p>"})
    assert service.meta(main["id"]).version == 2


def test_every_session_is_told_about_spaces() -> None:
    alone = tools.preamble(agent())
    assert "polly-spaces" in alone and "space_edit" in alone and "data-stat" in alone
    assert "space_list" in alone and "new: true" in alone
    assert 'space: "team"' not in alone
    assert 'space: "team"' in tools.preamble(agent(team="team-1"))
    assert {t["name"] for t in tools.tools_list()} == {
        "space_list", "space_read", "space_write", "space_edit"
    }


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
        metas = httpx.get(f"{server}/spaces", headers=AUTH).json()
        space_id = next(m["id"] for m in metas if m["ownerId"] == made["id"])
        first = httpx.get(f"{server}/spaces/{space_id}", headers=AUTH).json()
        assert first["version"] == 1 and first["title"] == "Practice board", said
        assert {"label": "Asked", "value": "1"} in first["highlights"]
        assert "data-chart" in first["html"] and "Polly.state.set" in first["html"]

        asyncio.run(practice_space.act(tool_server, "update the <tracker>", say))
        second = httpx.get(f"{server}/spaces/{space_id}", headers=AUTH).json()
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
        assert {t["name"] for t in listed} == {"space_list", "space_read", "space_write", "space_edit"}
        wrote = httpx.post(
            f"{tool}/space_write",
            headers=AUTH,
            json={"agentId": made["id"], "args": {"html": PAGE, "note": "Made it"}},
        )
        assert wrote.status_code == 200 and wrote.json()["result"]["version"] == 1
        space_id = wrote.json()["result"]["id"]
        refused = httpx.post(
            f"{tool}/space_edit",
            headers=AUTH,
            json={"agentId": made["id"], "args": {"edits": [{"find": "zzz", "replace": "y"}]}},
        )
        assert refused.status_code == 400 and "not in the space" in refused.json()["detail"]
        nobody = httpx.post(f"{tool}/space_read", headers=AUTH, json={"agentId": "x", "args": {}})
        assert nobody.status_code == 404
        other = httpx.post(
            f"{tool}/space_write",
            headers=AUTH,
            json={"agentId": made["id"], "args": {"html": "<h1>Two</h1>", "new": True, "title": "Two"}},
        ).json()["result"]["id"]

        metas = httpx.get(f"{server}/spaces", headers=AUTH).json()
        mine = next(m for m in metas if m["id"] == space_id)
        assert mine["title"] == "Weekly report" and mine["history"][0]["note"] == "Made it"
        assert mine["ownerId"] == made["id"] and mine["main"] is True
        assert "html" not in mine
        full = httpx.get(f"{server}/spaces/{space_id}", headers=AUTH).json()
        assert "Weekly" in full["html"] and full["state"] == {}
        put = httpx.put(
            f"{server}/spaces/{space_id}/state", headers=AUTH, json={"state": {"rate": 3}}
        )
        assert put.status_code == 200
        read = httpx.post(
            f"{tool}/space_read", headers=AUTH, json={"agentId": made["id"], "args": {}}
        )
        assert read.json()["result"]["state"] == {"rate": 3}
        assert httpx.put(
            f"{server}/spaces/nope/state", headers=AUTH, json={"state": {}}
        ).status_code == 404

        # Renamed and made main from the tablet.
        patched = httpx.patch(
            f"{server}/spaces/{other}", headers=AUTH, json={"title": "Second", "main": True}
        )
        assert patched.status_code == 200, patched.text
        assert patched.json()["title"] == "Second" and patched.json()["main"] is True
        assert httpx.get(f"{server}/spaces/{space_id}", headers=AUTH).json()["main"] is False
        assert httpx.patch(f"{server}/spaces/{other}", headers=AUTH, json={"title": " "}).status_code == 400
        assert httpx.patch(f"{server}/spaces/nope", headers=AUTH, json={"main": True}).status_code == 404

        key = "hq:L2-S1"
        chosen = httpx.put(
            f"{server}/space-screens/{key}", headers=AUTH, json={"spaceId": space_id}
        )
        assert chosen.json()["screens"][key] == space_id
        assert httpx.get(f"{server}/space-screens", headers=AUTH).json()["screens"][key]
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)
    # The spaces go with their agent, and so does the screen's choice of one.
    assert httpx.get(f"{server}/spaces/{space_id}", headers=AUTH).status_code == 404
    assert httpx.get(f"{server}/spaces/{other}", headers=AUTH).status_code == 404
    assert "hq:L2-S1" not in httpx.get(f"{server}/space-screens", headers=AUTH).json()["screens"]
    assert httpx.get(f"{server}/spaces", headers=AUTH).status_code == 200
    json.dumps(httpx.get(f"{server}/spaces", headers=AUTH).json())
