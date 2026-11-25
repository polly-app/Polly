"""Floors with no top and teams split between the HQ and the studios: single agents fill Open
office floors and open the lowest free level; teams take the lowest free level from 2, past the
HQ's named floors; a member whose work needs a studio sits on the team's floor in that studio's
tower, gets its tools there, and leaves with the team."""

import asyncio
import os
from pathlib import Path

import pytest

os.environ["POLLY_IMAGES_FAKE"] = "1"

from fake_team_agents import FakeAgentGateway
from test_departments import make as make_departments

from polly_backend import floors
from polly_backend.agents.events import EventHub as EngineHub
from polly_backend.agents.manager import AgentManager
from polly_backend.agents.models import CreateAgent, Desk
from polly_backend.agents.store import StaffStore
from polly_backend.departments import tools as dept_tools
from polly_backend.teams import tools
from polly_backend.teams.hub import EventHub
from polly_backend.teams.models import AgentRecord, ProposalDraft, ProposedMember
from polly_backend.teams.models import Desk as TeamDesk
from polly_backend.teams.service import TeamError, TeamService


def test_office_levels_skip_the_named_floors_and_have_no_top() -> None:
    levels = floors.office_levels()
    first = [next(levels) for _ in range(30)]
    assert first[:25] == list(range(1, 26))
    assert first[25:] == [29, 30, 31, 32, 33]
    assert floors.lowest_free(range(1, 26)) == 29
    assert not floors.is_office_level(26) and not floors.is_office_level(27)
    # Level 28 is the Meeting floor: named, never an office level.
    assert floors.MEETING_LEVEL == 28 and 28 in floors.NAMED_LEVELS
    assert not floors.is_office_level(28)
    assert floors.lowest_free([1, 2, 3], 28) == 29


def test_groups_saved_on_a_named_floor_move_to_the_lowest_free_level() -> None:
    moved = floors.move_off_named({"open": 1, "a": 28, "b": 2, "c": 28}, {"a": 2, "c": 2})
    # Level 2 is taken, so the first group on 28 gets 3 and the next 4; the others stay.
    assert moved == {"a": 3, "c": 4}
    assert floors.move_off_named({"x": 5}) == {}


def test_agents_saved_on_the_meeting_floor_move_off_it_on_load(tmp_path: Path) -> None:
    store = StaffStore(tmp_path)
    manager = AgentManager(EngineHub(), store)
    manager.create(CreateAgent(name="Solo", harness="x", desk=Desk(level=1, index=0)))
    manager.create(
        CreateAgent(name="Lead", harness="x", team_id="team-1", desk=Desk(level=28, index=0))
    )
    manager.create(
        CreateAgent(name="Mem", harness="x", team_id="team-1", desk=Desk(level=28, index=3))
    )
    manager.create(CreateAgent(name="Open", harness="x", desk=Desk(level=28, index=5)))
    # Saved as an older office had it, then loaded again.
    loaded = AgentManager(EngineHub(), store)
    desks = {r.name: (r.desk.level, r.desk.index) for r in loaded.all()}
    # The Open office agents on 28 take level 2 (the lowest free from 1), the team the next free
    # level from 2; the desk index stays.
    assert desks == {"Solo": (1, 0), "Open": (2, 5), "Lead": (3, 0), "Mem": (3, 3)}
    # The move was saved.
    again = AgentManager(EngineHub(), store)
    assert {r.name: r.desk.level for r in again.all()} == {"Solo": 1, "Open": 2, "Lead": 3, "Mem": 3}


def test_single_agents_fill_open_office_floors_and_skip_team_floors(tmp_path: Path) -> None:
    manager = AgentManager(EngineHub(), StaffStore(tmp_path))
    # A team on level 2 and a studio resident with an HQ desk record: neither is an Open office.
    manager.create(
        CreateAgent(name="Lead", harness="x", team_id="team-1", desk=Desk(level=2, index=0))
    )
    manager.create(
        CreateAgent(
            name="Res", harness="x", team_id="d", department_id="d", desk=Desk(level=3, index=0)
        )
    )
    desks = [manager.create(CreateAgent(name=f"A{i}", harness="x")).desk for i in range(10)]
    assert [(d.level, d.index) for d in desks[:8]] == [(1, i) for i in range(8)]
    # Level 1 is full; level 2 belongs to the team; level 3 only has a resident (who sits in
    # its studio), so it is free and becomes the second Open office.
    assert [(d.level, d.index) for d in desks[8:]] == [(3, 0), (3, 1)]


def test_a_desk_past_the_hqs_named_floors_is_valid() -> None:
    assert Desk(level=40, index=3).level == 40
    with pytest.raises(ValueError):
        Desk(level=0, index=0)


class Studios:
    """The office's studios as the team service sees them, over a real department service."""

    def __init__(self, svc) -> None:
        self.svc = svc

    def studio_name(self, kind_id: str):
        return self.svc.studio_name(kind_id)

    def know_how(self, kind_id: str) -> str:
        return self.svc.know_how(kind_id)

    def seat(self, kind_id: str, agent_id: str, name: str, title: str, team_id: str) -> None:
        self.svc.seat_team_member(kind_id, agent_id, name, title, team_id)


def team_with(studios) -> tuple[TeamService, FakeAgentGateway]:
    hub = EventHub()
    gateway = FakeAgentGateway(hub)
    service = TeamService(gateway, hub, studios=studios)
    gateway.tools = lambda agent_id, name, args: tools.call_tool(service, agent_id, name, args)
    return service, gateway


MEMBERS = [
    ProposedMember(name="Ann", role="lead", title="Team Lead"),
    ProposedMember(name="Bo", title="Researcher"),
    ProposedMember(name="Cy", title="Video maker", studio="media-studio"),
]


def test_teams_take_the_lowest_free_level_past_open_offices() -> None:
    service, gateway = team_with(None)
    gateway.agents["solo"] = AgentRecord(id="solo", name="Solo", desk=TeamDesk(level=2, index=0))
    team = asyncio.run(service.approve(service.propose(ProposalDraft(goal="Write a page")).id))
    assert team.floor == 3


def test_a_studio_member_sits_in_the_studio_with_its_tools(tmp_path: Path) -> None:
    depts, events = make_departments(tmp_path)
    studio = asyncio.run(depts.place("media-studio", "plot-west"))
    service, gateway = team_with(Studios(depts))

    async def go():
        proposal = service.propose(
            ProposalDraft(goal="Make a launch video", name="Launch", members=MEMBERS)
        )
        return await service.approve(proposal.id)

    team = asyncio.run(go())
    cy = next(p for p in team.people if p.name == "Cy")
    assert cy.studio == "media-studio"
    assert next(p for p in team.people if p.role == "lead").studio == ""
    extra = next(e for e in depts.store.departments[studio.id].extraResidents if e.agentId == cy.id)
    assert (extra.teamId, extra.spec.title) == (team.id, "Video maker")
    # The studio's tools, as one of its residents.
    assert dept_tools.role_of(depts, cy.id) == "resident"
    record = gateway.agents[cy.id]
    assert "You work in the Media Studio" in record.instructions
    assert "in the Media Studio, with its tools" in gateway.agents[team.leadId].instructions
    assert any(e["type"] == "department.state" for e in events)

    # The team goes: so does its place in the studio.
    asyncio.run(service.dismiss(team.id))
    depts.drop_resident(cy.id)  # the engine's removal listener, in the app
    assert not depts.store.departments[studio.id].extraResidents


def test_a_studio_the_office_does_not_have() -> None:
    service, _ = team_with(None)
    proposal = service.propose(ProposalDraft(goal="Make a video", name="V", members=MEMBERS))
    # Drafted or sent, a studio the office lacks is not kept on the proposal.
    assert [m.studio for m in proposal.members] == ["", "", ""]
    drafted = service.propose(ProposalDraft(goal="Make a launch video"))
    assert all(m.studio == "" for m in drafted.members)


def test_approving_a_member_in_a_missing_studio_is_refused(tmp_path: Path) -> None:
    depts, _ = make_departments(tmp_path)
    service, _ = team_with(Studios(depts))
    proposal = service.propose(ProposalDraft(goal="Make a video", name="V", members=MEMBERS[:2]))
    proposal.members.append(ProposedMember(name="Cy", title="Video maker", studio="media-studio"))
    with pytest.raises(TeamError, match="studio this office does not have"):
        asyncio.run(service.approve(proposal.id))


def test_the_lead_never_works_in_a_studio(tmp_path: Path) -> None:
    depts, _ = make_departments(tmp_path)
    asyncio.run(depts.place("media-studio", "plot-west"))
    service, _ = team_with(Studios(depts))
    lead = ProposedMember(name="Ann", role="lead", studio="media-studio")
    # Refused when proposed, so the Chief can fix it before the user sees the card.
    with pytest.raises(TeamError, match="Lead works in the HQ"):
        service.propose(ProposalDraft(goal="g", name="V", members=[lead, MEMBERS[1]]))


def test_a_team_all_from_one_studio_works_there_lead_included(tmp_path: Path) -> None:
    depts, _ = make_departments(tmp_path)
    studio = asyncio.run(depts.place("ui-studio", "plot-north"))
    service, gateway = team_with(Studios(depts))
    people = [
        ProposedMember(name="Ann", role="lead", title="Design lead"),
        ProposedMember(name="Bo", title="Web designer", studio="ui-studio"),
        ProposedMember(name="Cy", title="Mobile designer", studio="ui-studio"),
    ]

    async def go():
        proposal = service.propose(ProposalDraft(goal="Design a finance app", name="Finance app", members=people))
        return await service.approve(proposal.id)

    team = asyncio.run(go())
    lead = next(p for p in team.people if p.role == "lead")
    assert lead.studio == "ui-studio" and all(p.studio == "ui-studio" for p in team.people)
    seated = {e.agentId: e.teamId for e in depts.store.departments[studio.id].extraResidents}
    assert seated == {p.id: team.id for p in team.people}
    text = gateway.agents[lead.id].instructions
    assert "You work in the UI Studio" in text and "The whole team works there with you" in text
    assert "You lead" in text
    assert "open a job with `start_job`" in gateway.agents[next(p.id for p in team.people if p.name == "Bo")].instructions
    # Team members never get jobs meant for anyone: those go to the studio's own designers.
    assert not set(seated) & set(depts.workers(depts.store.departments[studio.id]))

    # A member's job is the team's: no ask, and it shows on the team's canvas.
    bo = next(p.id for p in team.people if p.name == "Bo")
    depts.teams.members[bo] = (team.id, team.name)
    depts.residents.agents[bo] = {"name": "Bo", "instructions": "", "dept": studio.id}

    async def start():
        return await dept_tools.call(depts, bo, "start_job", {"brief": "the dashboard, web"})

    answer = asyncio.run(start())
    job = depts.job(answer["jobId"])
    assert job.status == "making" and job.ownerId == bo
    assert (job.source.kind, job.source.id, job.source.name) == ("team", team.id, "Finance app")


def test_a_team_split_between_studios_keeps_its_lead_in_the_hq(tmp_path: Path) -> None:
    depts, _ = make_departments(tmp_path)
    asyncio.run(depts.place("ui-studio", "plot-north"))
    asyncio.run(depts.place("media-studio", "plot-west"))
    service, _ = team_with(Studios(depts))
    people = [
        ProposedMember(name="Ann", role="lead"),
        ProposedMember(name="Bo", title="Designer", studio="ui-studio"),
        ProposedMember(name="Cy", title="Video maker", studio="media-studio"),
    ]

    async def go():
        return await service.approve(service.propose(ProposalDraft(goal="Launch", name="Launch", members=people)).id)

    team = asyncio.run(go())
    assert next(p for p in team.people if p.role == "lead").studio == ""


def test_studio_places_of_gone_agents_are_forgotten(tmp_path: Path) -> None:
    depts, _ = make_departments(tmp_path)
    studio = asyncio.run(depts.place("media-studio", "plot-west"))
    depts.seat_team_member("media-studio", "agent-x", "Cy", "Video maker", "team-1")
    depts.keep_residents(set(studio.residentIds))
    assert depts.store.departments[studio.id].extraResidents == []


def test_the_hq_starts_with_three_general_agents_once(tmp_path: Path) -> None:
    from polly_backend.chief.starting_staff import TITLE, ensure_starting_staff

    manager = AgentManager(EngineHub(), StaffStore(tmp_path))
    made = ensure_starting_staff(manager, "claude-code")
    hq = [manager.agents[i].record for i in made]
    assert [r.name for r in hq] == ["Rhea", "Sam", "Elio"] and all(r.title == TITLE for r in hq)
    assert all(not r.department_id and not r.team_id for r in hq)
    # Once only: let them go and they stay gone.
    for agent_id in made:
        asyncio.run(manager.remove(agent_id))
    assert ensure_starting_staff(manager, "claude-code") == []

    # An office that already has HQ staff gets none.
    other = tmp_path / "other"
    other.mkdir()
    busy = AgentManager(EngineHub(), StaffStore(other))
    busy.create(CreateAgent(name="Pat", harness="claude-code"))
    assert ensure_starting_staff(busy, "claude-code") == []
