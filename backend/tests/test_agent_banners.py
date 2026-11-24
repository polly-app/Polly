"""Every agent gets a banner of its own: the Chief purple, everyone else the colour and pattern
the least of the staff have; a staff saved when everyone got the same blue banner is spread out
once at launch."""

import json
from collections import Counter
from pathlib import Path

from polly_backend.agents.events import EventHub
from polly_backend.agents.manager import STAFF_COLORS, AgentManager
from polly_backend.agents.models import AgentRecord, Banner, CreateAgent, Desk
from polly_backend.agents.store import StaffStore


def test_new_agents_spread_over_the_palette(tmp_path: Path) -> None:
    manager = AgentManager(EventHub(), StaffStore(tmp_path))
    chief = manager.create(CreateAgent(name="Chief of Staff", role="chief"))
    staff = [manager.create(CreateAgent(name=f"Agent {i}")) for i in range(len(STAFF_COLORS))]
    assert chief.banner == Banner(color="purple", pattern="dither")
    assert sorted(a.banner.color for a in staff) == sorted(STAFF_COLORS)
    assert max(Counter(a.banner.pattern for a in staff).values()) <= 2
    # A banner the hire chose (a template's colour) is kept.
    hired = manager.create(CreateAgent(name="Hired", banner=Banner(color="lime", pattern="waves")))
    assert hired.banner == Banner(color="lime", pattern="waves")


def _saved(agent_id: str, index: int, **extra: object) -> dict:
    record = AgentRecord(id=agent_id, name=agent_id, harness="claude-code", desk=Desk(level=1, index=index), **extra)
    return record.model_dump(by_alias=True)


def test_an_old_all_blue_staff_is_spread_out_once(tmp_path: Path) -> None:
    rows = [_saved("agent-chief", 0, role="chief")]
    rows += [_saved(f"agent-{i}", i + 1) for i in range(6)]
    templated = _saved("agent-t", 7, template_id="qa")
    (tmp_path / "agents.json").write_text(json.dumps({"version": 1, "agents": [*rows, templated]}))

    manager = AgentManager(EventHub(), StaffStore(tmp_path))
    banners = {i: rt.record.banner for i, rt in manager.agents.items()}
    assert banners["agent-chief"].color == "purple"
    assert len({banners[f"agent-{i}"].color for i in range(6)}) == 6
    assert banners["agent-t"] == Banner()
    assert json.loads((tmp_path / "agents.json").read_text())["version"] == 2

    # Saved as version 2, a blue dither banner is a choice and stays.
    again = AgentManager(EventHub(), StaffStore(tmp_path))
    again.agents["agent-0"].record.banner = Banner()
    again._save()
    third = AgentManager(EventHub(), StaffStore(tmp_path))
    assert third.agents["agent-0"].record.banner == Banner()
