"""Teams on the real agent engine, over HTTP: the join between the three stages."""

import httpx
from conftest import AUTH
from test_chief import agents, wait_for

GOAL = "Research three competitors and write a comparison page"


def test_a_team_runs_on_the_engine(server: str) -> None:
    proposal = httpx.post(f"{server}/teams/proposals", headers=AUTH, json={"goal": GOAL}).json()
    team = httpx.post(f"{server}/teams/proposals/{proposal['id']}/approve", headers=AUTH).json()
    ids = [team["leadId"], *team["memberIds"]]

    # Its people are ordinary agents of the engine, seated on the team's floor.
    staff = {a["id"]: a for a in agents(server)}
    assert all(staff[i]["teamId"] == team["id"] for i in ids)
    assert staff[team["leadId"]]["role"] == "lead"
    assert len({staff[i]["desk"]["level"] for i in ids}) == 1

    # The Lead was briefed through the engine (a real turn on the stand-in agent).
    history = lambda: httpx.get(f"{server}/agents/{team['leadId']}/messages", headers=AUTH).json()
    wait_for(lambda: any(m["role"] == "agent" for m in history()))

    # A team member cannot be fired on its own.
    assert httpx.delete(f"{server}/agents/{ids[1]}", headers=AUTH).status_code == 409

    # A sign-off is listed with the agents' own approvals and answered the same way.
    asked = httpx.post(
        f"{server}/teams/tools/request_signoff",
        headers=AUTH,
        json={"agentId": team["leadId"], "args": {"question": "Publish it?"}},
    )
    assert asked.status_code == 200, asked.text
    pending = lambda: [
        a
        for a in httpx.get(f"{server}/approvals", headers=AUTH).json()
        if a.get("teamId") == team["id"]
    ]
    signoff = wait_for(pending)[0]
    assert signoff["title"] == "Publish it?"
    answer = httpx.post(
        f"{server}/approvals/{signoff['id']}", headers=AUTH, json={"decision": "allow"}
    )
    assert answer.status_code == 200 and pending() == []

    # Telling a member something directly reaches the Lead as a note.
    httpx.post(f"{server}/agents/{ids[1]}/messages", headers=AUTH, json={"text": "Use blue."})
    snapshot = lambda: httpx.get(f"{server}/teams/snapshot", headers=AUTH).json()
    wait_for(lambda: any(m.get("kind") == "direct_notice" for m in snapshot()["messages"]))

    # Dismissing the team removes its agents from the engine.
    assert httpx.post(f"{server}/teams/{team['id']}/dismiss", headers=AUTH).status_code == 200
    wait_for(lambda: all(a["id"] not in ids for a in agents(server)))


def test_a_team_whose_agents_cannot_run_says_so(server: str) -> None:
    """An agent on a harness that is not installed never starts: the team is stuck at once,
    with the reason, instead of being nudged."""
    # The office's harness is one that is not installed here.
    httpx.put(f"{server}/settings/harness", headers=AUTH, json={"harness": "goose"})
    members = [
        {"name": "Ada", "role": "lead", "title": "Lead", "harness": "goose"},
        {"name": "Bo", "role": "member", "title": "Writer", "harness": "goose"},
    ]
    proposal = httpx.post(
        f"{server}/teams/proposals", headers=AUTH, json={"goal": GOAL, "members": members}
    ).json()
    team = httpx.post(f"{server}/teams/proposals/{proposal['id']}/approve", headers=AUTH).json()
    snapshot = lambda: httpx.get(f"{server}/teams/snapshot", headers=AUTH).json()
    status = lambda: next(t for t in snapshot()["teams"] if t["id"] == team["id"])["status"]
    wait_for(lambda: status() == "stuck")
    notes = [m["text"] for m in snapshot()["messages"] if m["teamId"] == team["id"]]
    assert any("could not run" in n and "not installed" in n for n in notes), notes
    assert not any(m["kind"] == "nudge" for m in snapshot()["messages"] if m["teamId"] == team["id"])
    httpx.post(f"{server}/teams/{team['id']}/dismiss", headers=AUTH)
    httpx.put(f"{server}/settings/harness", headers=AUTH, json={"harness": "test-agent"})
