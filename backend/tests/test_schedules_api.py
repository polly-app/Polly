"""Schedules through the real app: the routes, run now against a stand-in agent, and an agent's
schedules going when it is removed."""

import time

import httpx
from conftest import AUTH


def _wait(check, what: str, timeout: float = 30):
    deadline = time.time() + timeout
    while time.time() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.2)
    raise AssertionError(f"timed out waiting for {what}")


def test_schedule_routes_and_run_now(server: str) -> None:
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ivy"}).json()
    agent_id = agent["id"]
    try:
        made = httpx.post(
            f"{server}/schedules",
            headers=AUTH,
            json={
                "agentId": agent_id,
                "name": "Morning inbox",
                "message": "Triage my inbox and draft replies.",
                "timing": {"every": "weekdays", "at": "08:00"},
            },
        )
        assert made.status_code == 201, made.text
        schedule = made.json()
        assert (
            schedule["source"] == "user"
            and schedule["enabled"]
            and schedule["nextRunAt"] > time.time()
        )
        assert schedule["timing"] == {
            "every": "weekdays",
            "interval": 1,
            "at": "08:00",
            "days": [],
            "dayOfMonth": None,
        }

        listed = httpx.get(f"{server}/schedules", headers=AUTH, params={"agentId": agent_id}).json()
        assert [r["id"] for r in listed] == [schedule["id"]]

        bad = httpx.post(
            f"{server}/schedules",
            headers=AUTH,
            json={
                "agentId": agent_id,
                "name": "x",
                "message": "y",
                "timing": {"every": "minutes", "interval": 2},
            },
        )
        assert bad.status_code == 422
        missing = httpx.post(
            f"{server}/schedules",
            headers=AUTH,
            json={
                "agentId": "agent-nobody",
                "name": "x",
                "message": "y",
                "timing": {"every": "day"},
            },
        )
        assert missing.status_code == 404

        patched = httpx.patch(
            f"{server}/schedules/{schedule['id']}", headers=AUTH, json={"enabled": False}
        ).json()
        assert patched["enabled"] is False and patched["nextRunAt"] is None

        ran = httpx.post(f"{server}/schedules/{schedule['id']}/run", headers=AUTH)
        assert ran.status_code == 200, ran.text

        def answered():
            t = httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
            replied = any(
                m["role"] == "agent" and m["text"] and not m["streaming"] for m in t["messages"]
            )
            return t if replied else None

        transcript = _wait(answered, "the agent's reply")
        first = transcript["messages"][0]
        assert first["role"] == "user"
        assert (
            first["text"]
            == "Schedule: Morning inbox · Every weekday at 8:00\nTriage my inbox and draft replies."
        )
        done = _wait(
            lambda: next(
                (
                    r
                    for r in httpx.get(f"{server}/schedules", headers=AUTH).json()
                    if r["id"] == schedule["id"] and r["lastOutcome"]
                ),
                None,
            ),
            "the outcome",
        )
        assert done["lastOutcome"] == "sent" and done["lastRunAt"]

        tool_list = httpx.get(
            f"{server}/schedule-tools", headers=AUTH, params={"agentId": agent_id}
        ).json()
        assert {t["name"] for t in tool_list} == {
            "list_schedules",
            "add_schedule",
            "update_schedule",
            "remove_schedule",
        }
        called = httpx.post(
            f"{server}/schedule-tools/add_schedule",
            headers=AUTH,
            json={
                "agentId": agent_id,
                "args": {
                    "name": "Friday wrap",
                    "message": "Sum up the week.",
                    "timing": {"every": "week", "days": [4], "at": "16:00"},
                },
            },
        )
        assert (
            called.status_code == 200
            and called.json()["result"]["added"]["when"] == "Every Friday at 16:00"
        )
        refused = httpx.post(
            f"{server}/schedule-tools/remove_schedule",
            headers=AUTH,
            json={"agentId": "agent-other", "args": {"id": schedule["id"]}},
        )
        assert refused.status_code == 400 and "no schedule" in refused.json()["detail"]
    finally:
        httpx.delete(f"{server}/agents/{agent_id}", headers=AUTH)

    # The agent's schedules went with it.
    _wait(
        lambda: (
            not any(
                r["agentId"] == agent_id
                for r in httpx.get(f"{server}/schedules", headers=AUTH).json()
            )
        ),
        "removal",
    )
    assert httpx.delete(f"{server}/schedules/{schedule['id']}", headers=AUTH).status_code == 404
