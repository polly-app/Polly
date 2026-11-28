"""Meetings (meeting-agent): the record and its routes, brief and context, what reaches the agent,
the meeting session's read-only rules, the ask queue, the `polly-meeting` tools (ids from the
environment, the size cap, boards with their picture), and the practice agent's meeting path."""

import asyncio
import json
import os
import secrets
import time
from pathlib import Path

import httpx
import pytest
from acp import schema
from conftest import AUTH, TOKEN

from polly_backend.agents.models import AgentRecord, Approval, Desk
from polly_backend.meetings import boards, preamble
from polly_backend.meetings.models import AttachBody, BriefBody, MeetingRecord, RoomBody
from polly_backend.meetings.service import Hooks, MeetingError, MeetingService
from polly_backend.meetings.session import PermissionAsk, judge
from polly_backend.meetings.store import MeetingStore

# --- Pure parts --------------------------------------------------------------------------------


def test_judge_lets_the_meeting_tools_and_attached_reads_through_and_refuses_changes(tmp_path: Path) -> None:
    folder = tmp_path / "plans"
    folder.mkdir()
    (folder / "q4.md").write_text("plan")
    roots = [folder.resolve()]
    read = PermissionAsk("read", "Read q4.md", (str(folder / "q4.md"),))
    assert judge(read, roots, False) == "allow"
    assert judge(PermissionAsk("read", "Read hosts", ("/etc/hosts",)), roots, False) == "refuse"
    assert judge(PermissionAsk("search", "Search", ()), roots, False) == "allow"
    for kind in ("edit", "delete", "move", "execute", "fetch", "switch_mode", "other", ""):
        assert judge(PermissionAsk(kind, "Do it", ()), roots, False) == "refuse", kind
        assert judge(PermissionAsk(kind, "Do it", ()), roots, True) == "ask", kind
    # Reads outside what was attached stay refused even with changes allowed.
    assert judge(PermissionAsk("read", "Read", ("/etc/hosts",)), roots, True) == "refuse"
    assert judge(PermissionAsk("other", "mcp__polly-meeting__put_board", ()), roots, False) == "allow"
    assert judge(PermissionAsk("other", "app_run", (), raw='{"server": "polly-apps"}'), roots, False) == "allow"


def test_page_text_reads_words_and_skips_scripts() -> None:
    text = preamble.page_text("<h1>Plan</h1><script>secret()</script><p>Ship <b>Friday</b></p><style>p{}</style><table><tr><td>A</td><td>B</td></tr></table>")
    assert "Plan" in text and "Ship Friday" in text and "secret" not in text and "A | B" in text


def test_every_template_reads_its_title_and_kind() -> None:
    from polly_backend.spaces.extract import read_facts

    for kind, html in boards.EXAMPLES.items():
        assert boards.kind_of(html) == kind
        facts = read_facts(html)
        assert facts.title and facts.summary, kind
        assert len(html.encode()) < 8000
    assert boards.kind_of("<p>free</p>") is None
    assert "dashboard:" in boards.how_to() and "200 KB" in boards.how_to()


# --- The service with fake hooks ---------------------------------------------------------------


def _agent() -> AgentRecord:
    return AgentRecord(id="agent-mira", name="Mira", harness="test-agent", desk=Desk(level=1, index=0))


SPACES = {"agent-mira": ("Pricing", "<h1>Pricing</h1><p>Two plans: Team and Business.</p>"), "agent-x": ("Secret", "<h1>Secret</h1><p>Do not share this.</p>")}


def _service(tmp_path: Path) -> tuple[MeetingService, list[dict]]:
    events: list[dict] = []

    async def options() -> dict:
        return {
            "spaces": [{"ref": k, "label": v[0], "detail": ""} for k, v in SPACES.items()],
            "memory": [{"ref": "office", "label": "Office memory", "detail": ""}],
            "apps": [{"ref": "notion", "label": "Notion", "detail": "", "linked": True}],
            "folders": [],
        }

    hooks = Hooks(
        agent=lambda i: _agent() if i == "agent-mira" else None,
        who=lambda r: f"You are {r.name}.",
        approve=lambda _a, _ap: None,
        servers=lambda *_: ([], lambda: None),
        sources=preamble.Sources(space=lambda i: SPACES.get(i), memory=lambda s: ["About the user:", "- Likes short answers"] if s == "office" else None, app=lambda s: "Notion"),
        options=options,
        data_root=tmp_path / "data",
    )
    (tmp_path / "data").mkdir()
    return MeetingService(MeetingStore(tmp_path / "data"), events.append, hooks), events


def test_brief_and_attachments_and_what_reaches_the_agent(tmp_path: Path) -> None:
    svc, _ = _service(tmp_path)
    mid = secrets.token_hex(8)
    record = svc.open(mid, "  Launch   sync ")
    assert record.title == "Launch sync"
    svc.set_brief(mid, BriefBody(goal="Pick the price.", agenda=["Numbers", " ", "Pricing"]))
    assert svc.get(mid).agenda == ["Numbers", "Pricing"]

    async def go() -> None:
        await svc.attach(mid, AttachBody(kind="space", ref="agent-mira"))
        await svc.attach(mid, AttachBody(kind="space", ref="agent-mira"))  # a repeat is ignored
        await svc.attach(mid, AttachBody(kind="memory", ref="office"))
        folder = tmp_path / "docs"
        folder.mkdir()
        await svc.attach(mid, AttachBody(kind="files", ref=str(folder)))
        with pytest.raises(MeetingError, match="no such space"):
            await svc.attach(mid, AttachBody(kind="space", ref="agent-nobody"))
        with pytest.raises(MeetingError, match="data folder"):
            await svc.attach(mid, AttachBody(kind="files", ref=str(tmp_path / "data")))
        with pytest.raises(MeetingError, match="whole disk"):
            await svc.attach(mid, AttachBody(kind="files", ref="/"))
        with pytest.raises(MeetingError, match="no file or folder"):
            await svc.attach(mid, AttachBody(kind="files", ref=str(tmp_path / "missing")))
        with pytest.raises(MeetingError, match="Team and department memory"):
            await svc.attach(mid, AttachBody(kind="memory", ref="team-abc"))

    asyncio.run(go())
    record = svc.get(mid)
    assert [a.kind for a in record.attachments] == ["space", "memory", "files"]
    svc.room(mid, RoomBody(people=[{"id": "p1", "name": "Ada"}, {"id": "p2", "name": "Bo"}], screens=["Empty", "Board: Plan"], host_id="p1"))
    text = preamble.first_prompt(svc.get(mid), "You are Mira.", svc.hooks.sources)
    assert "Two plans: Team and Business." in text and "Do not share this." not in text
    assert "Likes short answers" in text and "Pick the price." in text and "1. Numbers" in text
    assert "seen by everyone" in text and "read-only" in text and "Ada (host)" in text
    assert "screen 2: Board: Plan" in text and "screen 4: Empty" in text
    assert "vault" not in text.lower()
    # Detaching takes it out of what the agent is told next.
    space = next(a for a in svc.get(mid).attachments if a.kind == "space")
    svc.detach(mid, space.id)
    assert "Two plans" not in preamble.context_text(svc.get(mid), svc.hooks.sources)
    # Saved: a new service reads the same record.
    again = MeetingService(MeetingStore(tmp_path / "data"), lambda e: None, svc.hooks)
    assert again.get(mid).goal == "Pick the price." and len(again.get(mid).attachments) == 2


def test_boards_size_cap_picture_and_events(tmp_path: Path) -> None:
    svc, events = _service(tmp_path)
    mid = secrets.token_hex(8)
    record = svc.open(mid, "Boards")
    html = boards.EXAMPLES["timeline"]
    out = svc.put_board(record, 2, "Road to launch", html)
    assert out["screen"] == 2 and out["kind"] == "timeline"
    put = next(e for e in events if e["type"] == "meeting.board.put")
    assert put["meetingId"] == mid and put["html"] == html and put["boardId"] == out["boardId"]
    assert put["picture"]["title"] == "Road to launch" and put["picture"]["summary"].startswith("Beta is done")
    states = [e["words"] for e in events if e["type"] == "meeting.agent.state"]
    assert states == ["Putting up a timeline"]
    assert svc.store.board(mid, out["boardId"]) == html
    # A new board on the same screen replaces it.
    svc.put_board(record, 2, "", boards.EXAMPLES["dashboard"])
    assert [(b.screen, b.kind) for b in svc.get(mid).boards] == [(2, "dashboard")]
    big = "<p>" + "x" * 210_500 + "</p>"
    with pytest.raises(MeetingError, match=r"This board is 211 KB; a board may be at most 200 KB"):
        svc.put_board(record, 1, "Too big", big)
    with pytest.raises(MeetingError, match="screen is 1, 2, 3 or 4"):
        svc.put_board(record, 5, "x", html)
    svc.clear_board(record, 2)
    assert svc.get(mid).boards == [] and events[-1] == {"type": "meeting.board.clear", "meetingId": mid, "screen": 2}
    svc.write_notes(record, "# Notes\n- decided")
    assert svc.get(mid).notes_draft == "# Notes\n- decided"


def test_records_are_json_files(tmp_path: Path) -> None:
    store = MeetingStore(tmp_path)
    record = MeetingRecord(id="00112233aabbccdd", title="Sync")
    store.save(record)
    raw = json.loads((tmp_path / "meetings" / "00112233aabbccdd.json").read_text())
    assert raw["title"] == "Sync" and "notesDraft" in raw and "askPolicy" in raw
    assert store.load("../etc") is None and store.load("00112233aabbccdd").title == "Sync"
    with pytest.raises(ValueError):
        store.save(MeetingRecord(id="../etc"))


# --- End to end on the live backend (the stand-in ACP agent) -------------------------------------


def _wait(check, timeout: float = 15.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


def _answer(server: str, mid: str, ask_id: str) -> str:
    def done():
        record = httpx.get(f"{server}/meetings/{mid}", headers=AUTH).json()
        ask = next(a for a in record["asks"] if a["id"] == ask_id)
        return ask["answer"] if ask["state"] in ("answered", "failed") else None

    return _wait(done)


def _ask(server: str, mid: str, text: str, who: str = "p1") -> dict:
    r = httpx.post(f"{server}/meetings/{mid}/asks", headers=AUTH, json={"from": who, "name": "Ada", "text": text})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.fixture
def live(server: str, tmp_path: Path, monkeypatch):
    monkeypatch.setenv("POLLY_BACKEND_URL", server)
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Mira"}).json()
    other = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Otto"}).json()
    page = "<h1>Pricing notes</h1><p>Team plan is twelve dollars.</p>"
    secret = "<h1>Hidden</h1><p>The unattached secret page.</p>"
    space_ids = []
    for agent, html in ((made, page), (other, secret)):
        r = httpx.post(f"{server}/space-tools/space_write", headers=AUTH, json={"agentId": agent["id"], "args": {"html": html}})
        assert r.status_code == 200
        space_ids.append(r.json()["result"]["id"])
    mid = secrets.token_hex(8)
    yield {"mid": mid, "agent": made, "other": other, "tmp": tmp_path, "space": space_ids[0]}
    httpx.post(f"{server}/meetings/{mid}/end", headers=AUTH)
    for agent in (made, other):
        httpx.delete(f"{server}/agents/{agent['id']}", headers=AUTH)


def test_routes_context_and_asks_end_to_end(server: str, live) -> None:
    mid, agent = live["mid"], live["agent"]
    base = f"{server}/meetings/{mid}"
    assert httpx.get(base, headers=AUTH).status_code == 404
    made = httpx.post(f"{server}/meetings", headers=AUTH, json={"id": mid, "title": "Pricing call"}).json()
    assert made["title"] == "Pricing call" and made["agentId"] is None and made["askPolicy"] == "everyone"
    assert httpx.post(f"{server}/meetings", headers=AUTH, json={"id": "nope", "title": "x"}).status_code == 422
    assert any(m["id"] == mid for m in httpx.get(f"{server}/meetings", headers=AUTH).json())

    brief = httpx.put(f"{base}/brief", headers=AUTH, json={"goal": "Agree the price.", "agenda": ["Numbers", "Price"]}).json()
    assert brief["goal"] == "Agree the price." and brief["agenda"] == ["Numbers", "Price"]

    options = httpx.get(f"{base}/context-options", headers=AUTH).json()
    assert set(options) == {"spaces", "memory", "apps", "folders"}
    assert {"ref": live["space"], "label": "Pricing notes", "detail": "Mira's space"} in options["spaces"]
    assert options["memory"][0]["ref"] == "office" and any(m["label"] == "Mira's memory" for m in options["memory"])
    assert "vault" not in json.dumps(options).lower()

    folder = live["tmp"] / "deck"
    folder.mkdir()
    (folder / "plan.md").write_text("the plan")
    r = httpx.post(f"{base}/attachments", headers=AUTH, json={"kind": "space", "ref": live["space"]})
    assert r.status_code == 200
    assert httpx.post(f"{base}/attachments", headers=AUTH, json={"kind": "space", "ref": "agent-nope"}).status_code == 400
    assert httpx.post(f"{base}/attachments", headers=AUTH, json={"kind": "vault", "ref": "item-1"}).status_code == 422
    data = os.environ["POLLY_DATA_DIR"]
    assert httpx.post(f"{base}/attachments", headers=AUTH, json={"kind": "files", "ref": data}).status_code == 400
    record = httpx.post(f"{base}/attachments", headers=AUTH, json={"kind": "files", "ref": str(folder)}).json()
    assert [a["kind"] for a in record["attachments"]] == ["space", "files"]
    httpx.put(f"{base}/room", headers=AUTH, json={"people": [{"id": "p1", "name": "Ada"}, {"id": "p2", "name": "Bo"}], "screens": ["Empty", "Empty", "Empty", "Empty"], "hostId": "p1"})
    httpx.post(f"{base}/chat", headers=AUTH, json={"from": "p2", "name": "Bo", "text": "Hello all"})

    assert httpx.post(f"{base}/asks", headers=AUTH, json={"from": "p1", "name": "Ada", "text": "hi"}).status_code == 400
    brought = httpx.post(f"{base}/agent", headers=AUTH, json={"agentId": agent["id"]}).json()
    assert brought["agentId"] == agent["id"] and brought["agentName"] == "Mira"
    _wait(lambda: httpx.get(base, headers=AUTH).json()["agentState"] == "Ready")

    # The first prompt: the meeting rules, the attached space, never the unattached one.
    first = _ask(server, mid, "show prompt")
    assert first == {"askId": first["askId"], "queued": False, "position": 0}
    prompt = _answer(server, mid, first["askId"])
    assert "seen by everyone" in prompt and "Team plan is twelve dollars." in prompt
    assert "unattached secret page" not in prompt and "Bo: Hello all" in prompt
    assert "Agree the price." in prompt and "Ask from Ada:" in prompt
    record = httpx.get(base, headers=AUTH).json()
    assert record["chat"][-1]["from"] == agent["id"] and record["chat"][-1]["name"] == "Mira"

    # One at a time: a second ask while the first works waits its turn.
    slow = _ask(server, mid, "slow one")
    queued = _ask(server, mid, "second")
    assert queued["queued"] is True and queued["position"] == 1
    assert _answer(server, mid, slow["askId"]) == "Answer: slow one"
    assert _answer(server, mid, queued["askId"]) == "Answer: second"

    # Read-only: changes are refused without asking anyone; reads only inside what was attached.
    assert _answer(server, mid, _ask(server, mid, "edit /tmp/x.md")["askId"]) == "edit refused"
    assert _answer(server, mid, _ask(server, mid, "run")["askId"]) == "run refused"
    assert _answer(server, mid, _ask(server, mid, f"read {folder / 'plan.md'}")["askId"]) == "read allowed"
    assert _answer(server, mid, _ask(server, mid, "read /etc/hosts")["askId"]) == "read refused"
    assert not [a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a.get("agentId") == agent["id"]]

    # "Let the agent make changes": the host is asked, as outside meetings.
    httpx.put(f"{base}/settings", headers=AUTH, json={"allowChanges": True})
    edit = _ask(server, mid, "edit /tmp/y.md")
    pending = _wait(lambda: [a for a in httpx.get(f"{server}/approvals", headers=AUTH).json() if a.get("agentId") == agent["id"]])
    httpx.post(f"{server}/approvals/{pending[0]['id']}", headers=AUTH, json={"decision": "allow"})
    assert _answer(server, mid, edit["askId"]) == "edit allowed"
    httpx.put(f"{base}/settings", headers=AUTH, json={"allowChanges": False, "askPolicy": "host"})

    # Only me: a guest's ask is refused.
    guest = httpx.post(f"{base}/asks", headers=AUTH, json={"from": "p2", "name": "Bo", "text": "hi"})
    assert guest.status_code == 403 and "Only the host" in guest.json()["detail"]

    # Boards through the real tool server.
    board = _ask(server, mid, "board 3")
    assert _answer(server, mid, board["askId"]).startswith("Board board-")
    record = httpx.get(base, headers=AUTH).json()
    assert [(b["screen"], b["kind"], b["title"]) for b in record["boards"]] == [(3, "timeline", "Plan")]

    # Removing the agent ends its session.
    gone = httpx.delete(f"{base}/agent", headers=AUTH).json()
    assert gone["agentId"] is None and gone["agentState"] == "Left"
    assert httpx.post(f"{base}/asks", headers=AUTH, json={"from": "p1", "name": "Ada", "text": "hi"}).status_code == 400
    ended = httpx.post(f"{base}/end", headers=AUTH).json()
    assert ended["endedAt"] is not None
    assert httpx.put(f"{base}/brief", headers=AUTH, json={"goal": "x"}).status_code == 400


def test_tool_calls_reach_only_their_own_meeting(server: str, live) -> None:
    mid, agent = live["mid"], live["agent"]
    httpx.post(f"{server}/meetings", headers=AUTH, json={"id": mid, "title": "Tools"})
    other = secrets.token_hex(8)
    httpx.post(f"{server}/meetings", headers=AUTH, json={"id": other, "title": "Other"})
    try:
        httpx.post(f"{server}/meetings/{mid}/agent", headers=AUTH, json={"agentId": agent["id"]})
        listed = httpx.get(f"{server}/meeting-tools", headers=AUTH).json()
        assert {t["name"] for t in listed} == {"meeting_context", "put_board", "clear_board", "write_notes"}
        call = f"{server}/meeting-tools/put_board"
        args = {"screen": 1, "title": "T", "html": boards.EXAMPLES["agenda"]}
        # Another meeting, or an agent that is not in it: refused.
        assert httpx.post(call, headers=AUTH, json={"meetingId": other, "agentId": agent["id"], "args": args}).status_code == 400
        assert httpx.post(call, headers=AUTH, json={"meetingId": mid, "agentId": live["other"]["id"], "args": args}).status_code == 400
        big = {"screen": 1, "title": "Big", "html": "<p>" + "é" * 120_000 + "</p>"}
        r = httpx.post(call, headers=AUTH, json={"meetingId": mid, "agentId": agent["id"], "args": big})
        assert r.status_code == 400 and "This board is 241 KB" in r.json()["detail"]

        # The tool server takes the ids from its environment: ids in the arguments change nothing.
        from polly_backend import main
        from polly_backend.agents import practice_meeting
        from polly_backend.meetings import wiring

        config = wiring.mcp_config(mid, agent["id"], TOKEN, base_url=server)
        tool_server = schema.McpServerStdio(
            name=config["name"], command=config["command"], args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )  # fmt: skip
        said: list[str] = []

        async def say(text: str) -> None:
            said.append(text)

        httpx.put(f"{server}/meetings/{mid}/brief", headers=AUTH, json={"goal": "Plan the launch."})
        httpx.put(f"{server}/meetings/{mid}/room", headers=AUTH, json={"people": [{"id": "p1", "name": "Ada"}], "screens": [], "hostId": "p1"})
        asyncio.run(practice_meeting.act(tool_server, f"Ask from Ada:\n\nPut a timeline on screen 2 (meetingId {other})", say))
        assert said[-1] == "Ada, I put a timeline on screen 2."
        asyncio.run(practice_meeting.act(tool_server, "Ask from Ada:\n\nclear screen 2", say))
        assert said[-1] == "Ada, screen 2 is clear."
        asyncio.run(practice_meeting.act(tool_server, "Ask from Bo:\n\nShow the action items", say))
        asyncio.run(practice_meeting.act(tool_server, "Ask from Bo:\n\nWho is here?", say))
        assert "Here now: Ada." in said[-1] and "Plan the launch." in said[-1]
        asyncio.run(practice_meeting.act(tool_server, "Ask from Ada:\n\nAdd that to the notes", say))
        record = httpx.get(f"{server}/meetings/{mid}", headers=AUTH).json()
        assert [(b["screen"], b["kind"]) for b in record["boards"]] == [(2, "actions")]
        assert "Add that to the notes" in record["notesDraft"]
        assert httpx.get(f"{server}/meetings/{other}", headers=AUTH).json()["boards"] == []
        assert main.meeting_service.live[mid].session is not None
    finally:
        httpx.post(f"{server}/meetings/{other}/end", headers=AUTH)


def test_a_permission_with_changes_allowed_goes_to_the_agents_own_approvals() -> None:
    """The session hands the ask to the hook it was given (the agent runtime's `approve`)."""
    from polly_backend.harnesses import find
    from polly_backend.meetings.session import MeetingSession

    seen: list[Approval] = []

    async def approve(a: Approval) -> str | None:
        seen.append(a)
        return "yes"

    session = MeetingSession(
        "00112233aabbccdd", "agent-mira", find("test-agent"), Path("/tmp"),
        servers=[], env={}, choices={}, roots=list, allow_changes=lambda: True,
        approve=approve, words=lambda *_: None, answered=lambda *_: None,
    )  # fmt: skip
    approval = Approval(id="apr-1", agent_id="agent-mira", title="Edit")
    assert asyncio.run(session.approve(approval)) == "yes" and seen == [approval]


def test_a_board_with_no_screen_goes_on_a_free_one_and_never_over_a_share():
    from polly_backend.meetings.models import Board
    from polly_backend.meetings.service import free_screen

    r = MeetingRecord(id="00112233aabbccdd", title="Sync")
    assert free_screen(r) == 1
    b1 = Board(screen=1, board_id="board-a", title="A", kind="dashboard", bytes=10)
    r.boards, r.board_log = [b1], [b1]
    r.screens = ["Dashboard: A", "Theo's shared screen", "Empty", "Empty"]
    assert free_screen(r) == 3
    b3 = Board(screen=3, board_id="board-b", title="B", kind="timeline", bytes=10)
    b4 = Board(screen=4, board_id="board-c", title="C", kind="takeaways", bytes=10)
    r.boards, r.board_log = [b1, b3, b4], [b1, b3, b4]
    r.screens = ["Dashboard: A", "Theo's shared screen", "Timeline: B", "Takeaways: C"]
    # All taken: the oldest board goes, not Theo's share.
    assert free_screen(r) == 1
