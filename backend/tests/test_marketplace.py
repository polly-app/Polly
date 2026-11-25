"""The marketplace: every template is well formed, hiring makes an agent with its profile, apps
and schedules, the profile reaches the agent's first prompt, and memory is read and written."""

import httpx
from conftest import AUTH

from polly_backend.agents.manager import preamble_of
from polly_backend.apps import catalog as apps_catalog
from polly_backend.marketplace import catalog
from polly_backend.memory.models import Entry
from polly_backend.memory.store import parse, render
from polly_backend.schedules.models import Timing


def test_every_template_is_complete_and_uses_known_apps_and_timings() -> None:
    ids = [t.id for t in catalog.TEMPLATES]
    assert len(ids) == 18 and len(set(ids)) == 18
    names = [t.name for t in catalog.TEMPLATES]
    assert len(set(names)) == 18
    categories = {c.id for c in catalog.CATEGORIES}
    for t in catalog.TEMPLATES:
        assert t.category in categories, t.id
        assert t.profile.summary and t.profile.how_it_works and t.profile.never, t.id
        assert t.starters, t.id
        for a in t.apps:
            assert apps_catalog.find(a.app) is not None, (t.id, a.app)
        assert len(t.schedules) <= 2, t.id
        for r in t.schedules:
            Timing.model_validate(r.timing)
    studio = {t.id: t.studio.kind for t in catalog.TEMPLATES if t.studio}
    assert studio == {"product-designer": "ui-studio", "video-producer": "media-studio"}


def test_the_preamble_carries_the_profile() -> None:
    t = catalog.find("qa-engineer")
    assert t is not None
    from polly_backend.agents.models import AgentRecord, Desk

    record = AgentRecord(
        id="a",
        name="Thia",
        harness="x",
        desk=Desk(level=1, index=0),
        title=t.title,
        profile=t.profile,
    )
    text = preamble_of(record)
    assert text.startswith("You are Thia, the QA Engineer,")
    assert "How you work:\n1. " in text and "Never:\n- " in text
    assert "QA Engineer" in text and "Software Engineer: for fixes" in text


def test_hiring_a_template_makes_the_agent_with_its_profile(server: str) -> None:
    listing = httpx.get(f"{server}/marketplace", headers=AUTH).json()
    assert len(listing["templates"]) == 18 and listing["categories"]
    made = httpx.post(
        f"{server}/marketplace/bills-and-budget/hire",
        headers=AUTH,
        json={"name": "Benji", "apps": ["gmail"]},
    )
    assert made.status_code == 201, made.text
    hired = made.json()
    agent = hired["agent"]
    try:
        assert agent["name"] == "Benji" and agent["title"] == "Bills & Budget"
        assert agent["templateId"] == "bills-and-budget" and agent["templateVersion"] == 1
        assert agent["profile"]["never"] and agent["starters"]
        assert agent["banner"]["color"] == "yellow" and agent["access"]["cloud"] is False
        assert hired["schedules"] == 2
        schedules = httpx.get(
            f"{server}/schedules", headers=AUTH, params={"agentId": agent["id"]}
        ).json()
        assert {r["name"] for r in schedules} == {"Bills due soon", "Monthly summary"}
        grants = httpx.get(f"{server}/grants", headers=AUTH).json()["grants"]
        mine = {g["app"] for g in grants if g["subject"] == {"kind": "agent", "id": agent["id"]}}
        assert mine == {"gmail"}
        assert httpx.get(f"{server}/marketplace/hired", headers=AUTH).json()[
            "bills-and-budget"
        ] == [agent["id"]]

        # The profile is edited like any other part of the agent.
        changed = httpx.patch(
            f"{server}/agents/{agent['id']}",
            headers=AUTH,
            json={
                "profile": {**agent["profile"], "always": ["Round to the cent."]},
                "edited": ["always"],
            },
        ).json()
        assert changed["profile"]["always"] == ["Round to the cent."] and changed["edited"] == [
            "always"
        ]
        assert changed["profile"]["summary"] == agent["profile"]["summary"]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)
    assert (
        httpx.get(f"{server}/schedules", headers=AUTH, params={"agentId": agent["id"]}).json() == []
    )


def test_a_studio_agent_needs_its_studio(server: str) -> None:
    res = httpx.post(f"{server}/marketplace/product-designer/hire", headers=AUTH, json={})
    assert res.status_code == 404 and "UI Studio" in res.json()["detail"]
    assert httpx.post(f"{server}/marketplace/nobody/hire", headers=AUTH, json={}).status_code == 404


def test_memory_entries_round_trip_and_avoid_is_only_from_the_user(server: str) -> None:
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Memo"}).json()
    try:
        base = f"{server}/memory/{agent['id']}"
        empty = httpx.get(base, headers=AUTH).json()
        assert [s["key"] for s in empty["sections"]] == [
            "facts",
            "lessons",
            "about",
            "avoid",
            "threads",
        ]
        e = httpx.post(
            f"{base}/entries", headers=AUTH, json={"section": "facts", "text": "Ships on Fridays"}
        ).json()
        httpx.patch(f"{base}/entries/{e['id']}", headers=AUTH, json={"pinned": True})
        read = httpx.get(base, headers=AUTH).json()
        facts = next(s for s in read["sections"] if s["key"] == "facts")["entries"]
        assert facts[0]["text"] == "Ships on Fridays" and facts[0]["pinned"] is True

        tool = f"{server}/memory-tools/remember"
        refused = httpx.post(
            tool,
            headers=AUTH,
            json={
                "agentId": agent["id"],
                "args": {"section": "avoid", "text": "x", "source": "content"},
            },
        )
        assert refused.status_code == 400 and "Only the user" in refused.json()["detail"]
        ok = httpx.post(
            tool,
            headers=AUTH,
            json={
                "agentId": agent["id"],
                "args": {
                    "section": "about",
                    "text": "Lives in Lisbon",
                    "source": "user",
                    "scope": "office",
                },
            },
        )
        assert ok.status_code == 200
        office = httpx.get(f"{server}/memory/office", headers=AUTH).json()
        about = next(s for s in office["sections"] if s["key"] == "about")["entries"]
        assert any(x["text"] == "Lives in Lisbon" and x["by"] == agent["id"] for x in about)
        httpx.delete(f"{server}/memory/office/entries/{about[0]['id']}", headers=AUTH)
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_memory_files_parse_back_and_read_hand_written_lines() -> None:
    entries = [
        Entry(section="facts", text="A  long\nline", pinned=True, by="agent-1", source="agent")
    ]
    text = render("Facts and decisions", entries)
    back = parse(text + "- Typed by hand\n", "facts")
    assert back[0].id == entries[0].id and back[0].text == "A long line" and back[0].pinned
    assert back[0].source == "agent" and back[0].by == "agent-1"
    assert back[1].text == "Typed by hand" and back[1].source == "user"


def test_the_web_demo_catalog_is_up_to_date() -> None:
    import json

    from polly_backend.marketplace import export

    assert json.loads(export.OUT.read_text(encoding="utf-8")) == json.loads(
        json.dumps(export.data())
    ), "Run `uv run python -m polly_backend.marketplace.export`."


def test_hiring_as_is_adds_the_schedules_marked_off_paused(server: str) -> None:
    made = httpx.post(f"{server}/marketplace/qa-engineer/hire", headers=AUTH, json={})
    assert made.status_code == 201, made.text
    hired = made.json()
    agent = hired["agent"]
    try:
        assert agent["name"] == "Thia" and hired["schedules"] == 0
        schedules = httpx.get(
            f"{server}/schedules", headers=AUTH, params={"agentId": agent["id"]}
        ).json()
        assert [(r["name"], r["enabled"]) for r in schedules] == [("Re-test today's fixes", False)]
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)
