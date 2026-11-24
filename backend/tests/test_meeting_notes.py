"""Meeting notes (meeting-notes): captions into the record and the agent's context, a segment
heard without being kept, the notes turn at the end saved as a space, the fallback to the draft
when the notes come too late, action items to tasks one at a time, past meetings and delete, and a
still refused for a harness that takes no images (and taken by one that does)."""

import base64
import secrets
import time
from pathlib import Path

import httpx
import pytest
from conftest import AUTH

from polly_backend.meetings import captions, notes
from polly_backend.meetings import service as service_module
from polly_backend.meetings import wiring as meetings_wiring
from polly_backend.meetings.models import Board, Caption, ChatLine, MeetingRecord, Person


def _wait(check, timeout: float = 15.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        value = check()
        if value:
            return value
        time.sleep(0.05)
    raise AssertionError("timed out")


# --- Pure parts --------------------------------------------------------------------------------

NOTES = """Some words first.

## Summary
We met about the launch.

It went well.

## Decisions
- Launch on the 12th
- None

## Action items
- [ ] Theo: Send the budget (Friday)
- [x] **Maya**: Book the review (due: next Tuesday)
- [ ] Check the pricing page
"""


def test_notes_read_back_into_sections_and_action_items() -> None:
    assert notes.looks_like_notes(NOTES)
    tidy = notes.tidy("```markdown\n" + NOTES + "\n```")
    assert tidy.startswith("## Summary") and not tidy.endswith("```")
    s = notes.sections(tidy)
    assert s.summary == "We met about the launch.\n\nIt went well."
    assert s.decisions == ["Launch on the 12th"]
    assert [(a.n, a.owner, a.text, a.due, a.done) for a in s.actions] == [
        (1, "Theo", "Send the budget", "Friday", False),
        (2, "Maya", "Book the review", "next Tuesday", True),
        (3, "", "Check the pricing page", "", False),
    ]
    assert notes.notes_title("Launch") == "Meeting notes: Launch"


def test_the_notes_page_and_prompt() -> None:
    from polly_backend.spaces.extract import read_facts

    record = MeetingRecord(id="0123456789abcdef", title="Launch <review>", came=[Person(id="p1", name="Maya Ito"), Person(id="p2", name="Theo")])
    record.transcript = [Caption(speaker="p2", name="Theo", text="I will send the budget by Friday.")]
    record.board_log = [Board(screen=2, board_id="board-1", title="Timeline")]
    record.notes_draft = "draft line"
    html = notes.page(record, notes.tidy(NOTES), "Ava")
    facts = read_facts(html)
    assert facts.title == "Launch <review>" and facts.summary.startswith("We met about the launch")
    assert {h.label: h.value for h in facts.highlights} == {"Decisions": "1", "Action items": "3", "People": "2", "Length": "1 min"}
    assert "&lt;review&gt;" in html and "<script" not in html and "MI" in html and "Written by Ava" in html
    prompt = notes.prompt(record)
    for part in ("## Action items", "Who came: Maya Ito, Theo.", "Theo: I will send the budget by Friday.", "Screen 2: Timeline", "draft line"):
        assert part in prompt, part
    plain = notes.fallback(record, "The agent did not write notes in time.")
    assert notes.looks_like_notes(plain) and "Maya Ito, Theo" in plain


def test_the_practice_agent_writes_notes_from_the_transcript() -> None:
    from polly_backend.agents.practice_meeting import NOTES_MARK, write_notes

    record = MeetingRecord(id="0123456789abcdef", title="Launch", came=[Person(id="p1", name="Maya")])
    record.transcript = [
        Caption(speaker="p1", name="Maya", text="Agreed, we decided to launch on the twelfth."),
        Caption(speaker="p2", name="Theo", text="I will send the budget by Friday."),
    ]
    prompt = notes.prompt(record)
    assert NOTES_MARK in prompt
    s = notes.sections(write_notes(prompt))
    assert s.decisions == ["Agreed, we decided to launch on the twelfth."]
    assert [(a.owner, a.text, a.due) for a in s.actions] == [("Theo", "Send the budget", "Friday")]


def _counts(summary: str) -> tuple[int, int]:
    """The numbers of decisions and action items a summary says."""
    import re

    d = re.search(r"(\d+) decisions?", summary)
    a = re.search(r"(\d+) action items?", summary)
    return int(d.group(1)) if d else -1, int(a.group(1)) if a else -1


REPEATED = """## Summary
Launch review with Maya, Priya, Theo. 4 decisions and 14 action items came out of it.

## Decisions
- Agreed, we decided to launch on the twelfth.
- agreed, we decided to launch on the twelfth
- Price stays at $12

## Action items
- [ ] Priya: Send the budget (Friday)
- [ ] Theo: Send the budget (Friday)
- [ ] Maya: send the budget.
- [ ] Theo: Update the pricing page (Wednesday)
- [ ] Maya: Update the pricing page

## What the agent was asked
- Theo: put the timeline up
"""


def test_notes_merge_repeated_items_and_count_from_the_final_lists() -> None:
    out = notes.normalise(REPEATED)
    s = notes.sections(out)
    assert s.decisions == ["Agreed, we decided to launch on the twelfth.", "Price stays at $12"]
    assert [(a.n, a.owner, a.text, a.due) for a in s.actions] == [
        (1, "Priya", "Send the budget", "Friday"),
        (2, "Theo", "Update the pricing page", "Wednesday"),
    ]
    assert _counts(s.summary) == (2, 2) == (len(s.decisions), len(s.actions))
    # Other sections stay, after the three.
    assert out.endswith("## What the agent was asked\n- Theo: put the timeline up")
    # Singular counts read right, and normalising twice changes nothing.
    one = notes.normalise("## Summary\n3 decisions and 9 action items.\n\n## Decisions\n- A\n\n## Action items\n- [ ] Bo: Ship it")
    assert "1 decision and 1 action item." in one and notes.normalise(one) == one


def test_every_path_says_the_counts_its_lists_have() -> None:
    from polly_backend.agents.practice_meeting import write_notes

    record = MeetingRecord(id="0123456789abcdef", title="Launch", agent_name="Ava", came=[Person(id="p1", name="Maya"), Person(id="p2", name="Theo"), Person(id="p3", name="Priya")])
    record.transcript = [
        Caption(speaker="p3", name="Priya", text="I will send the budget by Friday."),
        Caption(speaker="p2", name="Theo", text="I will send the budget by Friday."),
        Caption(speaker="p1", name="Maya", text="Agreed, we decided to launch on the twelfth."),
        Caption(speaker="p2", name="Theo", text="Agreed, we decided to launch on the twelfth."),
        Caption(speaker="p1", name="Maya", text="I will send the budget by Friday."),
        Caption(speaker="p2", name="Theo", text="I can own the design review next week."),
        Caption(speaker="p1", name="Maya", text="I can own the design review next week."),
    ]
    # The agent's own reply in the chat is not a promise of anyone's.
    record.chat = [ChatLine(from_="agent-1", name="Ava", text="Maya, I can see the screen you showed me.")]
    agent = write_notes(notes.prompt(record))
    draft = REPEATED
    plain = notes.fallback(record, "The agent did not write notes in time.")
    for written in (agent, draft, plain):
        s = notes.sections(notes.normalise(written))
        said = _counts(s.summary)
        if said != (-1, -1):
            assert said == (len(s.decisions), len(s.actions)), written
    s = notes.sections(notes.normalise(agent))
    assert [(a.owner, a.text, a.due) for a in s.actions] == [("Priya", "Send the budget", "Friday"), ("Theo", "Own the design review", "next week")]
    assert s.decisions == ["Agreed, we decided to launch on the twelfth."]


def test_fragments_with_no_verb_are_not_extracted_but_the_agents_are_kept() -> None:
    from polly_backend.agents.practice_meeting import write_notes

    assert notes.is_fragment("The design review next week") and notes.is_fragment("  ")
    assert not notes.is_fragment("Own the design review") and not notes.is_fragment("Send the budget")
    record = MeetingRecord(id="0123456789abcdef", title="Launch")
    record.transcript = [Caption(speaker="p1", name="Maya", text="I will the design review next week.")]
    assert notes.sections(write_notes(notes.prompt(record))).actions == []
    # Written by the agent itself, an item stays as written.
    kept = notes.sections(notes.normalise("## Summary\nx\n\n## Action items\n- [ ] Maya: The design review"))
    assert [a.text for a in kept.actions] == ["The design review"]


def test_the_fake_transcriber_and_wav() -> None:
    import asyncio

    fake = captions.FakeTranscriber()
    first = asyncio.run(fake.transcribe(b"\0\0" * 16000, "p1"))
    second = asyncio.run(fake.transcribe(b"\0\0" * 16000, "p1"))
    other = asyncio.run(fake.transcribe(b"\0\0" * 16000, "p2"))
    assert first == captions.FAKE_SCRIPT[0] and second == captions.FAKE_SCRIPT[1] and other != first
    assert fake.heard == 3 and fake.bytes == 96000
    wav = captions.wav(b"\0\0" * 160)
    assert wav[:4] == b"RIFF" and wav[8:12] == b"WAVE" and captions.seconds(b"\0\0" * 8000) == 0.5


# --- Routes, with the test agent ---------------------------------------------------------------


@pytest.fixture
def meeting(server: str, monkeypatch):
    monkeypatch.setenv("POLLY_BACKEND_URL", server)
    fake = captions.FakeTranscriber()
    monkeypatch.setattr(meetings_wiring.service, "transcriber", fake)
    agent = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Ava"}).json()
    other = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Otto"}).json()
    mid = secrets.token_hex(8)
    base = f"{server}/meetings/{mid}"
    httpx.post(f"{server}/meetings", headers=AUTH, json={"id": mid, "title": "Launch review"})
    httpx.put(f"{base}/room", headers=AUTH, json={"people": [{"id": "p1", "name": "Maya"}, {"id": "p2", "name": "Theo"}], "screens": ["Empty"] * 4, "hostId": "p1"})
    yield {"mid": mid, "base": base, "agent": agent, "other": other, "fake": fake}
    httpx.post(f"{base}/end", headers=AUTH, timeout=90)
    for a in (agent, other):
        httpx.delete(f"{server}/agents/{a['id']}", headers=AUTH)


def _bring(m: dict) -> None:
    httpx.post(f"{m['base']}/agent", headers=AUTH, json={"agentId": m["agent"]["id"]})
    _wait(lambda: httpx.get(m["base"], headers=AUTH).json()["agentState"] == "Ready")


def _pcm(seconds: float) -> str:
    return base64.b64encode(b"\x10\x00" * int(16000 * seconds)).decode()


def test_captions_hear_and_reach_the_agents_context(server: str, meeting) -> None:
    base = meeting["base"]
    # No agent: nothing is heard.
    r = httpx.post(f"{base}/hear", headers=AUTH, json={"speaker": "p2", "name": "Theo", "pcm": _pcm(1)})
    assert r.status_code == 400 and "only while the agent" in r.json()["detail"]
    _bring(meeting)
    record = httpx.get(base, headers=AUTH).json()
    assert record["captions"] == {"ready": True, "why": ""}

    heard = httpx.post(f"{base}/hear", headers=AUTH, json={"speaker": "p2", "name": "Theo", "pcm": _pcm(1.2)}).json()
    assert heard == {"text": captions.FAKE_SCRIPT[0]}
    # Too short to be speech; too long; not base64; odd bytes.
    assert httpx.post(f"{base}/hear", headers=AUTH, json={"speaker": "p2", "pcm": _pcm(0.1)}).json() == {"text": ""}
    assert httpx.post(f"{base}/hear", headers=AUTH, json={"speaker": "p2", "pcm": _pcm(16)}).status_code == 422
    assert httpx.post(f"{base}/hear", headers=AUTH, json={"speaker": "p2", "pcm": "%%%"}).status_code == 400
    assert meeting["fake"].heard == 1
    # Nothing of the audio is kept.
    assert "pcm" not in httpx.get(base, headers=AUTH).text

    line = httpx.post(f"{base}/captions", headers=AUTH, json={"speaker": "p2", "name": "Theo", "text": "x" * 700, "at": time.time() * 1000 - 3000}).json()
    assert len(line["text"]) == 500 and line["at"] <= time.time() - 2.5
    httpx.post(f"{base}/captions", headers=AUTH, json={"speaker": "p1", "name": "Maya", "text": "We decided to launch on the twelfth.", "at": time.time() * 1000})
    record = httpx.get(base, headers=AUTH).json()
    assert [c["name"] for c in record["transcript"]] == ["Theo", "Maya"]

    # The agent's meeting_context() has the recent transcript.
    svc = meetings_wiring.service
    context = svc.context(svc.get(meeting["mid"]))
    assert context["transcript"][-1] == "Maya: We decided to launch on the twelfth."


def test_end_writes_the_notes_as_a_space(server: str, meeting) -> None:
    base = meeting["base"]
    _bring(meeting)
    httpx.post(f"{base}/captions", headers=AUTH, json={"speaker": "p2", "name": "Theo", "text": "I will send the budget by Friday.", "at": time.time() * 1000})
    ended = httpx.post(f"{base}/end", headers=AUTH, timeout=90).json()
    n = ended["notes"]
    assert n["source"] == "agent" and n["by"] == "Ava" and n["markdown"].startswith("## Summary")
    assert "Maya, Theo" in n["summary"] and n["decisions"] == ["Launch on the 12th"]
    assert [(a["owner"], a["text"], a["due"]) for a in n["actions"]] == [("Theo", "Send the budget", "Friday"), ("Maya", "Book the review", "")]
    space = httpx.get(f"{server}/spaces/{n['spaceId']}", headers=AUTH).json()
    assert space["title"] == "Meeting notes: Launch review" and space["kind"] == "group"
    assert "Send the budget" in space["html"]
    # A second end changes nothing.
    again = httpx.post(f"{base}/end", headers=AUTH).json()
    assert again["notes"]["at"] == n["at"]

    # Past meetings list it with who came and the notes.
    past = httpx.get(f"{server}/meetings?past=1", headers=AUTH).json()
    row = next(p for p in past if p["id"] == meeting["mid"])
    assert row["people"] == ["Maya", "Theo"] and row["notesSpaceId"] == n["spaceId"] and row["actions"] == 2 and row["agentName"] == "Ava"
    assert all(p["endedAt"] is not None for p in past)


def test_late_notes_fall_back_to_the_draft(server: str, meeting, monkeypatch) -> None:
    base = meeting["base"]
    monkeypatch.setattr(service_module, "NOTES_WAIT", 1.0)
    _bring(meeting)
    httpx.post(f"{base}/captions", headers=AUTH, json={"speaker": "p2", "name": "Theo", "text": "notes slow", "at": time.time() * 1000})
    svc = meetings_wiring.service
    svc.get(meeting["mid"]).notes_draft = "## Summary\nThe draft.\n\n## Action items\n- [ ] Theo: Draft item"
    ended = httpx.post(f"{base}/end", headers=AUTH, timeout=30).json()
    assert ended["notes"]["source"] == "draft" and ended["notes"]["actions"][0]["text"] == "Draft item"
    assert ended["notes"]["markdown"].startswith("## Summary\nThe draft.")


def test_action_items_become_tasks_one_at_a_time(server: str, meeting) -> None:
    base = meeting["base"]
    _bring(meeting)
    assert httpx.post(f"{base}/actions/1/task", headers=AUTH, json={"agentId": meeting["other"]["id"]}).status_code == 404
    httpx.post(f"{base}/end", headers=AUTH, timeout=90)
    other = meeting["other"]["id"]
    done = httpx.post(f"{base}/actions/1/task", headers=AUTH, json={"agentId": other}).json()
    item = done["notes"]["actions"][0]
    assert item["taskAgentId"] == other and item["taskAgentName"] == "Otto" and item["taskAt"]
    messages = httpx.get(f"{server}/agents/{other}/messages", headers=AUTH).json()
    sent = [m for m in messages if m["role"] == "user"]
    assert "Send the budget" in sent[-1]["text"] and "Launch review" in sent[-1]["text"] and "Due: Friday" in sent[-1]["text"]
    again = httpx.post(f"{base}/actions/1/task", headers=AUTH, json={"agentId": other})
    assert again.status_code == 400 and "already a task for Otto" in again.json()["detail"]
    assert httpx.post(f"{base}/actions/9/task", headers=AUTH, json={"agentId": other}).status_code == 404
    assert httpx.post(f"{base}/actions/2/task", headers=AUTH, json={"agentId": "agent-nope"}).status_code == 404


def test_delete_a_past_meeting(server: str, meeting) -> None:
    base = meeting["base"]
    assert httpx.delete(base, headers=AUTH).status_code == 400
    httpx.post(f"{base}/end", headers=AUTH)
    assert httpx.delete(base, headers=AUTH).json() == {"ok": True}
    assert httpx.get(base, headers=AUTH).status_code == 404
    data = Path(meetings_wiring.service.store.root)
    assert not (data / f"{meeting['mid']}.json").exists() and not (data / meeting["mid"]).exists()


def test_a_still_needs_a_harness_that_takes_images(server: str, meeting, monkeypatch) -> None:
    base = meeting["base"]
    jpeg = base64.b64encode(b"\xff\xd8\xff" + b"0" * 2000).decode()
    body = {"screen": 2, "image": jpeg, "shows": "Theo's shared screen", "from": "p1", "name": "Maya"}
    assert httpx.post(f"{base}/still", headers=AUTH, json=body).status_code == 400
    _bring(meeting)
    refused = httpx.post(f"{base}/still", headers=AUTH, json=body)
    assert refused.status_code == 400 and refused.json()["detail"] == "Ava can't see images: its harness takes text only."
    assert httpx.post(f"{base}/still", headers=AUTH, json={**body, "screen": 5}).status_code == 422

    # A harness that takes images gets the still as an image block after the text.
    svc = meetings_wiring.service
    session = svc.live[meeting["mid"]].session
    sent: list = []

    async def prompt(text: str, images=None) -> str:
        sent.append((text, images))
        return "end_turn"

    monkeypatch.setattr(session.acp, "can_image", True)
    monkeypatch.setattr(session.acp, "prompt", prompt)
    out = httpx.post(f"{base}/still", headers=AUTH, json=body).json()
    assert out["queued"] is False
    _wait(lambda: sent)
    text, images = sent[0]
    assert "showing you screen 2 (Theo's shared screen)" in text and images == [("image/jpeg", jpeg)]
    big = base64.b64encode(b"0" * 1_000_001).decode()
    assert httpx.post(f"{base}/still", headers=AUTH, json={**body, "image": big}).status_code == 400
