"""What the chat draws as more than text: structured steps from ACP, images, and the `polly-ui`
cards (shown, and asked and answered)."""

import json
import time

import httpx
from conftest import AUTH
from test_answers import _ask, _idle


def _agent(server: str, name: str) -> dict:
    return httpx.post(f"{server}/agents", headers=AUTH, json={"name": name}).json()


def test_steps_carry_their_structure(server: str) -> None:
    agent = _agent(server, "Ada")
    try:
        assert _ask(server, agent["id"], "rich") == "Here is the chart:"
        transcript = _idle(server, agent["id"])
        steps = {a["id"]: a for a in transcript["activities"]}

        plan = next(a for a in transcript["activities"] if a["kind"] == "plan")
        assert plan["entries"] == [
            {"content": "Read the notes", "status": "completed", "priority": "high"},
            {"content": "Fix the list", "status": "in_progress", "priority": "low"},
        ]
        assert plan["detail"] == "[x] Read the notes\n[~] Fix the list"

        shell = steps["tool-r1"]
        assert shell["command"] == "pytest -q" and shell["output"] == "3 passed"
        assert shell["truncated"] is False and shell["input"] == {"command": "pytest -q"}
        assert shell["detail"] == "$ pytest -q\n3 passed"

        edit = steps["tool-r2"]
        first, second = edit["diffs"]
        assert first == {
            "path": "/tmp/list.md",
            "old": "a\nb",
            "new": "a\nB\nc",
            "truncated": False,
        }
        assert second["old"] is None and second["truncated"] is True and len(second["new"]) == 24000
        assert edit["detail"].startswith("/tmp/list.md: +3 −2 lines")

        read = steps["tool-r3"]
        assert read["locations"] == [{"path": "/tmp/notes.md", "line": 12}]

        reply = next(m for m in transcript["messages"] if m["text"] == "Here is the chart:")
        (image,) = reply["images"]
        assert image["mime"] == "image/png" and image["name"].endswith(".png")
        got = httpx.get(f"{server}/agents/{agent['id']}/images/{image['name']}", headers=AUTH)
        assert got.status_code == 200 and got.content.startswith(b"\x89PNG")
        assert (
            httpx.get(
                f"{server}/agents/{agent['id']}/images/../agents.json", headers=AUTH
            ).status_code
            == 404
        )
        assert httpx.get(f"{server}/agents/{agent['id']}/images/{image['name']}").status_code == 401
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def _tool(server: str, agent_id: str, name: str, args: dict) -> httpx.Response:
    return httpx.post(
        f"{server}/ui-tools/{name}", headers=AUTH, json={"agentId": agent_id, "args": args}
    )


def _cards(server: str, agent_id: str) -> list[dict]:
    transcript = httpx.get(f"{server}/agents/{agent_id}/transcript", headers=AUTH).json()
    return [a for a in transcript["activities"] if a["kind"] == "card"]


def test_show_cards_land_in_the_chat(server: str) -> None:
    agent = _agent(server, "Bea")
    try:
        names = [t["name"] for t in httpx.get(f"{server}/ui-tools", headers=AUTH).json()]
        assert names == ["ui_table", "ui_chart", "ui_choice", "ui_form"]

        table = _tool(
            server,
            agent["id"],
            "ui_table",
            {
                "title": "Plans",
                "columns": ["Plan", "Price"],
                "rows": [["Pro", 12], ["Team", 30, "extra"], ["Free"]],
            },
        )
        assert table.json() == {"result": {"shown": True}}
        chart = _tool(
            server,
            agent["id"],
            "ui_chart",
            {
                "title": "Signups",
                "type": "line",
                "labels": ["Mon", "Tue"],
                "series": [{"name": "New", "values": [3, 5]}],
                "unit": "%",
            },
        )
        assert chart.status_code == 200

        first, second = _cards(server, agent["id"])
        assert first["title"] == "Plans" and first["status"] == "done"
        assert first["card"]["rows"] == [["Pro", 12], ["Team", 30], ["Free", None]]
        assert second["card"] == {
            "type": "chart",
            "chart": "line",
            "title": "Signups",
            "note": "",
            "labels": ["Mon", "Tue"],
            "series": [{"name": "New", "values": [3, 5]}],
            "unit": "%",
        }

        bad = _tool(
            server,
            agent["id"],
            "ui_chart",
            {"title": "x", "labels": ["a", "b"], "series": [{"values": [1]}]},
        )
        assert bad.status_code == 400 and "one value per label" in bad.json()["detail"]
        assert _tool(server, agent["id"], "ui_table", {"title": "x"}).status_code == 400
        assert (
            _tool(
                server, "nobody", "ui_table", {"title": "x", "columns": ["a"], "rows": []}
            ).status_code
            == 404
        )
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_an_ask_card_waits_for_the_user_and_the_answer_reaches_the_agent(server: str) -> None:
    agent = _agent(server, "Cal")
    try:
        asked = _tool(
            server,
            agent["id"],
            "ui_choice",
            {"question": "Which plan?", "options": ["Pro", "Team"]},
        )
        assert asked.json()["result"]["asked"] is True
        (card,) = _cards(server, agent["id"])
        ask_id = card["card"]["askId"]
        pending = next(
            a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a["id"] == ask_id
        )
        assert (
            pending["kind"] == "question"
            and pending["title"] == "Which plan?"
            and pending["card"]["options"] == ["Pro", "Team"]
        )

        done = httpx.post(
            f"{server}/approvals/{ask_id}",
            headers=AUTH,
            json={"decision": "answer", "text": json.dumps("Team")},
        )
        assert done.status_code == 200
        assert all(a["id"] != ask_id for a in httpx.get(f"{server}/approvals", headers=AUTH).json())
        (card,) = _cards(server, agent["id"])
        assert card["card"]["answer"] == "Team"
        deadline = time.time() + 30
        said: list[str] = []
        while time.time() < deadline and not said:
            msgs = httpx.get(f"{server}/agents/{agent['id']}/messages", headers=AUTH).json()
            said = [m["text"] for m in msgs if m["role"] == "user"]
            time.sleep(0.1)
        assert said == ['My answer to "Which plan?": Team']
        _idle(server, agent["id"])
    finally:
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_a_form_answer_keeps_only_its_fields() -> None:
    from polly_backend.ui import cards
    from polly_backend.ui.service import _read_answer

    form = cards.form(
        {
            "title": "Trip",
            "fields": [
                {"label": "City"},
                {"label": "Nights", "type": "number"},
                {"label": "Pets", "type": "toggle"},
            ],
        }
    )
    answer = _read_answer(
        form, json.dumps({"City": "Oslo", "Nights": 3, "Pets": False, "Other": "x"})
    )
    assert answer == {"City": "Oslo", "Nights": 3, "Pets": False}
    assert (
        cards.answer_text(form, answer)
        == 'My answers to "Trip":\n- City: Oslo\n- Nights: 3\n- Pets: no'
    )
    pick = cards.choice({"question": "Days?", "options": ["Mon", "Tue", "Wed"], "multiple": True})
    assert _read_answer(pick, json.dumps(["Tue", "Nope", "Mon"])) == ["Tue", "Mon"]
    assert _read_answer(pick, "whenever suits") == "whenever suits"
