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

    # The Lead was briefed in the chat and had a real turn; what it said is its post in the chat.
    posts = lambda: httpx.get(f"{server}/teams/{team['id']}", headers=AUTH).json()["posts"]
    wait_for(lambda: any(p["fromId"] == team["leadId"] for p in posts()))
    said = next(p for p in posts() if p["fromId"] == team["leadId"])
    assert said["text"].startswith("Hello, boss.")
    # Its own chat keeps the team prompt under the header the web shows as a card.
    history = httpx.get(f"{server}/agents/{team['leadId']}/messages", headers=AUTH).json()
    assert any(m["role"] == "user" and m["text"].startswith("Team chat · ") for m in history)

    # The user's post tagging nobody goes to the Lead.
    mine = httpx.post(f"{server}/teams/{team['id']}/posts", headers=AUTH, json={"text": "Status?"})
    assert mine.status_code == 200 and mine.json()["fromId"] == "user"
    wait_for(lambda: [p["fromId"] for p in posts()][-1] == team["leadId"])

    # A team member cannot be fired on its own.
    assert httpx.delete(f"{server}/agents/{ids[1]}", headers=AUTH).status_code == 409

    # Dismissing the team removes its agents from the engine.
    assert httpx.post(f"{server}/teams/{team['id']}/dismiss", headers=AUTH).status_code == 200
    wait_for(lambda: all(a["id"] not in ids for a in agents(server)))


def test_a_team_whose_agents_cannot_run_says_so(server: str) -> None:
    """An agent on a harness that is not installed never starts: the team is stuck at once,
    with the reason."""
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
    notes = [p["text"] for p in snapshot()["posts"] if p["teamId"] == team["id"]]
    assert any("could not run" in n and "not installed" in n for n in notes), notes
    httpx.post(f"{server}/teams/{team['id']}/dismiss", headers=AUTH)
    httpx.put(f"{server}/settings/harness", headers=AUTH, json={"harness": "test-agent"})
