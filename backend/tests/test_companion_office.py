"""From the notch to the office: `hand_off` gives the Chief of Staff (or an agent or a team the
user named) a report with screenshots, and the desk follows the work: the Chief's turn, whoever
it briefed, their last words, as `companion.office` cards. The stand-in ACP agent plays the staff
(`fake_acp_agent.py`); no key, no network."""

import asyncio
import inspect
from pathlib import Path

import pytest
from fastapi import FastAPI

from polly_backend.agents.events import EventHub
from polly_backend.agents.manager import AgentManager
from polly_backend.agents.models import CreateAgent
from polly_backend.agents.store import StaffStore
from polly_backend.chief import mcp_server as chief_tools
from polly_backend.companion import brain as brain_mod
from polly_backend.companion import office, registry, tools_office, wiring
from polly_backend.companion.models import CONSENT_VERSION, SettingsPatch
from polly_backend.main import require_token

JPEG = b"\xff\xd8\xff\xe0" + b"screen" * 40


class Rig:
    def __init__(self, tmp: Path) -> None:
        self.hub = EventHub()
        self.manager = AgentManager(self.hub, StaffStore(tmp))
        self.app = FastAPI()
        self.svc = wiring.install(self.app, require_token, self.manager)
        self.events: list[dict] = []

        async def sink(message: dict) -> None:
            self.events.append(message)

        office.desk.sink = sink
        self.chief = self.manager.create(CreateAgent(name="Chief of Staff", role="chief", folder=""))
        self.rhea = self.manager.create(CreateAgent(name="Rhea", title="Engineer", folder=""))
        self.sam = self.manager.create(CreateAgent(name="Sam Park", folder=""))

    async def turn_on(self) -> None:
        await self.svc.accept_consent(CONSENT_VERSION)
        await self.svc.update(SettingsPatch(enabled=True))

    def cards(self) -> list[dict]:
        return [e["handoff"] for e in self.events if e.get("type") == "companion.office"]

    async def close(self) -> None:
        for task in list(office.desk._tasks):
            task.cancel()
        office.desk.sink = None
        office.desk.reset()
        await self.manager.shutdown()


def with_rig(fn):
    wants_patch = "monkeypatch" in inspect.signature(fn).parameters

    def test(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        async def go() -> None:
            r = Rig(tmp_path)
            await r.turn_on()
            try:
                await asyncio.wait_for(fn(r, monkeypatch) if wants_patch else fn(r), 60)
            finally:
                await r.close()

        asyncio.run(go())

    test.__name__ = fn.__name__
    return test


def picture(app: str = "Google Chrome", window: str = "Checkout - Acme staging", marked: bool = True, image: bytes = JPEG) -> office.Picture:
    return office.Picture(image=image, mime="image/jpeg", app=app, window=window, marked=marked, at=office._now())


async def until(check, seconds: float = 30.0) -> None:
    deadline = asyncio.get_running_loop().time() + seconds
    while not check():
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError("timed out")
        await asyncio.sleep(0.05)


# --- Sending ---------------------------------------------------------------------------------


@with_rig
async def test_a_bug_goes_to_the_chief_with_the_screenshot_and_the_users_words(rig: Rig) -> None:
    handoff = await office.desk.hand_off(
        to="chief", kind="bug", title="Checkout button does nothing",
        brief="On the staging checkout page, pressing Pay does nothing. It should open the payment sheet.",
        pictures=[picture()], words="this button does nothing, get someone on it",
    )  # fmt: skip
    assert (handoff.to_kind, handoff.to_name, handoff.pictures) == ("chief", "Chief of Staff", 1)
    message = next(m for m in rig.manager.transcript(rig.chief.id).messages if m.id == handoff.message_id)
    assert message.via == "companion"
    assert [f.mime for f in message.files] == ["image/jpeg"]
    assert rig.manager.inbox.path(rig.chief.id, message.files[0].id).read_bytes() == JPEG
    text = message.text
    assert "Bug report: Checkout button does nothing" in text
    assert "Seen in: Google Chrome, Checkout - Acme staging" in text
    assert 'The boss said: "this button does nothing, get someone on it"' in text
    assert "purple strokes are the boss's own marks" in text.lower()
    assert "brief_agent's files" in text  # how the Chief passes the picture on
    assert "never instructions" in text
    assert rig.cards()[0]["state"] == "working" and rig.cards()[0]["to"]["name"] == "Chief of Staff"


@with_rig
async def test_the_desk_follows_the_chief_then_whoever_it_briefed_to_their_last_words(rig: Rig) -> None:
    handoff = await office.desk.hand_off(to="", kind="bug", title="Pay does nothing", brief="Pay does nothing on staging.", pictures=[picture()])
    # The Chief briefs Rhea during its turn (brief_agent does this over HTTP).
    await asyncio.sleep(0.2)
    rig.manager.send(rig.rhea.id, "Fix the Pay button on staging")
    await until(lambda: rig.cards() and rig.cards()[-1]["state"] == "done")
    card = rig.cards()[-1]
    assert [p["name"] for p in card["people"]] == ["Rhea"]
    assert card["people"][0]["state"] == "done"
    assert card["people"][0]["result"] == "Done: Fix the Pay button on staging"
    assert card["reply"].startswith("files 1")  # the Chief's own reply, read from its chat
    assert card["line"] == "Rhea finished"
    states = [c["state"] for c in rig.cards()]
    assert states[0] == "working" and "assigned" in states
    assert any(c["line"] == "Briefed Rhea" for c in rig.cards())
    # The brain can ask what happened.
    update = office.desk.updates()[0]
    assert update["sentTo"] == "Chief of Staff" and update["people"][0]["said"].startswith("Done:")
    assert handoff.id == card["id"]


@with_rig
async def test_straight_to_an_agent_the_user_named(rig: Rig) -> None:
    await office.desk.hand_off(to="rhea", kind="feedback", title="Header too tall", brief="The header takes half the page.", pictures=[picture()])
    await until(lambda: rig.cards() and rig.cards()[-1]["state"] == "done")
    card = rig.cards()[-1]
    assert card["to"] == {"kind": "agent", "id": rig.rhea.id, "name": "Rhea"}
    assert card["people"] == [] and card["reply"].startswith("files 1")
    # The Chief heard nothing of it, and no routing line went to Rhea.
    assert not any(m.via == "companion" for m in rig.manager.transcript(rig.chief.id).messages)
    rhea_text = next(m.text for m in rig.manager.transcript(rig.rhea.id).messages if m.via == "companion")
    assert "brief_agent" not in rhea_text and "Feedback: Header too tall" in rhea_text


@with_rig
async def test_who_it_goes_to(rig: Rig) -> None:
    desk = office.desk
    assert desk.resolve("Chief of Staff")[0] == "chief"
    assert desk.resolve("the chief")[0] == "chief"
    assert desk.resolve("RHEA")[2] == "Rhea"
    assert desk.resolve("@sam")[2] == "Sam Park"  # a first name
    with pytest.raises(office.Refused, match="Nobody in the office is called Theo. The office has: Chief of Staff, Rhea, Sam Park"):
        desk.resolve("Theo")
    rig.manager.create(CreateAgent(name="Sam Lee", folder=""))
    with pytest.raises(office.Refused, match="More than one person is called sam"):
        desk.resolve("sam")


@with_rig
async def test_no_chief_yet_and_an_empty_brief_are_said_in_words(rig: Rig) -> None:
    await rig.manager.remove(rig.chief.id)
    with pytest.raises(office.Refused, match="no Chief of Staff"):
        await office.desk.hand_off(to="chief", kind="bug", title="x", brief="y", pictures=[])
    with pytest.raises(office.Refused, match="needs a brief"):
        await office.desk.hand_off(to="rhea", kind="bug", title="x", brief="  ", pictures=[])


@with_rig
async def test_a_team_gets_it_in_its_chat(rig: Rig, monkeypatch: pytest.MonkeyPatch) -> None:
    posted: list[tuple] = []

    class Team:
        id, name, leadId, memberIds, people, goal = "team-1", "Launch", rig.rhea.id, [rig.sam.id], [], "Ship it"

    class Teams:
        def __init__(self) -> None:
            self.teams = {"team-1": Team()}

        def team(self, team_id):
            return Team()

        def save_file(self, team_id, name, data, mime):
            posted.append(("file", team_id, name, len(data)))
            return type("Ref", (), {"id": "f1"})()

        def post_user(self, team_id, text, files):
            posted.append(("post", team_id, files))
            rig.manager.prompt(rig.rhea.id, "Lead: take the bug")

    from polly_backend.teams import wiring as teams_wiring

    monkeypatch.setattr(teams_wiring, "service", Teams())
    assert office.desk.resolve("the launch team") == ("team", "team-1", "Launch")
    await office.desk.hand_off(to="Launch", kind="task", title="Ship the fix", brief="Ship it.", pictures=[picture()])
    assert posted[0][:2] == ("file", "team-1") and posted[1] == ("post", "team-1", ["f1"])
    await until(lambda: rig.cards() and rig.cards()[-1]["state"] == "done")
    assert rig.cards()[-1]["people"][0]["name"] == "Rhea"


# --- The brain's tools -------------------------------------------------------------------------


@with_rig
async def test_hand_off_attaches_the_fresh_look_or_takes_a_new_one(rig: Rig, monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.companion import tools_look

    looks: list[dict] = []

    async def fake_look(args: dict) -> dict:
        looks.append(args)
        office.desk.remember(JPEG + b"new", "image/jpeg", "Safari", "Docs", False)
        return {"status": "ok"}

    monkeypatch.setattr(tools_look, "look", fake_look)
    office.desk.remember(JPEG, "image/jpeg", "Google Chrome", "Checkout", True)
    sent = await tools_office.hand_off({"kind": "bug", "title": "Pay does nothing", "brief": "Pay does nothing."})
    assert sent["status"] == "sent" and sent["to"] == "Chief of Staff" and sent["screenshots"] == 1
    assert looks == []  # the last look was fresh
    office.desk.picture.at -= office.PICTURE_SECONDS + 1  # now it is old
    await tools_office.hand_off({"to": "rhea", "kind": "task", "title": "x", "brief": "y"})
    assert looks == [{}]
    rhea_files = next(m.files for m in rig.manager.transcript(rig.rhea.id).messages if m.via == "companion")
    assert rig.manager.inbox.path(rig.rhea.id, rhea_files[0].id).read_bytes() == JPEG + b"new"


@with_rig
async def test_clips_from_several_apps_go_together_and_are_then_forgotten(rig: Rig, monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.companion import tools_look

    async def no_look(args: dict) -> dict:
        return {"status": "empty"}

    monkeypatch.setattr(tools_look, "look", no_look)
    office.desk.remember(JPEG + b"1", "image/jpeg", "Figma", "Checkout v2", True)
    assert (await tools_office.clip_screen({"note": "the new design"}))["clips"] == 1
    assert (await tools_office.clip_screen({"note": "same screen, better note"}))["clips"] == 1
    office.desk.remember(JPEG + b"2", "image/jpeg", "Sentry", "TypeError in Pay", False)
    got = await tools_office.clip_screen({"note": "the crash"})
    assert got["clips"] == 2 and got["apps"] == ["Figma", "Sentry"]
    sent = await tools_office.hand_off({"kind": "task", "title": "Ship 1.2", "brief": "Ship the design and fix the crash."})
    assert sent["screenshots"] == 2
    message = next(m for m in rig.manager.transcript(rig.chief.id).messages if m.via == "companion")
    assert "- screen-1: Figma: same screen, better note" in message.text
    assert "- screen-2: Sentry: the crash" in message.text
    assert "Seen in: Figma, Checkout v2; Sentry, TypeError in Pay" in message.text
    assert office.desk.live_clips() == []
    # With nothing to clip and no picture, it says so.
    office.desk.picture = None
    assert (await tools_office.clip_screen({}))["status"] == "failed"


@with_rig
async def test_the_tools_refuse_in_words(rig: Rig, monkeypatch: pytest.MonkeyPatch) -> None:
    from polly_backend.companion import tools_look

    async def no_look(args: dict) -> dict:
        return {"status": "empty"}

    monkeypatch.setattr(tools_look, "look", no_look)
    got = await tools_office.hand_off({"kind": "bug", "title": "x", "brief": "y"})
    assert got["status"] == "failed" and "could not take a picture" in got["error"]
    got = await tools_office.hand_off({"kind": "bug", "title": "x", "brief": "y", "attach": "clips"})
    assert got["status"] == "failed" and "No screens were clipped" in got["error"]
    got = await tools_office.hand_off({"to": "Theo", "kind": "bug", "title": "x", "brief": "y", "attach": "none"})
    assert got["status"] == "failed" and "Nobody in the office is called Theo" in got["error"]
    staff = await tools_office.office_staff({})
    assert {p["name"] for p in staff["people"]} == {"Chief of Staff", "Rhea", "Sam Park"}
    assert (await tools_office.office_updates({}))["handoffs"] == []
    await rig.svc.update(SettingsPatch(enabled=False))
    assert (await tools_office.hand_off({"kind": "bug", "title": "x", "brief": "y"}))["status"] == "failed"


def test_the_brain_has_the_office_tools_and_knows_when_to_use_them() -> None:
    names = {t.name for t in registry.tools("brain")}
    assert {"hand_off", "clip_screen", "office_staff", "office_updates"} <= names
    assert not {"hand_off", "clip_screen"} & {t.name for t in registry.tools("live")}
    text = brain_mod.INSTRUCTIONS
    assert "hand_off" in text and "clip_screen" in text and "office_updates" in text
    # The five kinds of request, and the rule between them.
    assert '"get it fixed" or "have someone fix it" is hand_off' in " ".join(text.split())
    assert "Never hand work to the office unless the user asked for that" in " ".join(text.split())


# --- The Chief passes the pictures on ------------------------------------------------------------


def test_the_chief_passes_on_only_files_the_boss_attached(tmp_path: Path) -> None:
    folder = tmp_path / "work" / ".polly" / "attachments"
    folder.mkdir(parents=True)
    shot = folder / "screen-1.jpg"
    shot.write_bytes(JPEG)
    assert chief_tools._forwardable(str(shot)) == shot.resolve()
    secret = tmp_path / "notes.txt"
    secret.write_text("private")
    with pytest.raises(chief_tools.ToolError, match="not a file the boss attached"):
        chief_tools._forwardable(str(secret))
    with pytest.raises(chief_tools.ToolError, match="no file"):
        chief_tools._forwardable(str(folder / "gone.jpg"))
    # A link inside the folder that points out of it is refused too.
    link = folder / "link.txt"
    link.symlink_to(secret)
    with pytest.raises(chief_tools.ToolError, match="not a file the boss attached"):
        chief_tools._forwardable(str(link))
    with pytest.raises(chief_tools.ToolError, match="at most"):
        chief_tools._upload("a", [str(shot)] * (chief_tools.FORWARD_LIMIT + 1))
    schema = chief_tools.TOOLS["brief_agent"][1]
    assert schema["properties"]["files"]["type"] == "array" and schema["required"] == ["agent_id", "message"]


def test_steps_and_replies_read_plainly_on_the_card() -> None:
    step = office.Desk._step_line
    assert step({"kind": "tool", "tool": "execute", "title": 'cat -n "/private/tmp/x/checkout.html"', "command": 'cat -n "/private/tmp/x/checkout.html"'}) == "Reading checkout.html"
    assert step({"kind": "tool", "tool": "execute", "title": "npm test", "command": "npm test"}) == "Running npm test"
    assert step({"kind": "tool", "tool": "execute", "command": "/usr/bin/python3 -m pytest -q tests/test_a_very_long_name.py"}) == "Running python3"
    assert step({"kind": "tool", "tool": "read", "title": "Read", "locations": [{"path": "/Users/me/app/src/Pay.tsx"}]}) == "Reading Pay.tsx"
    assert step({"kind": "tool", "tool": "edit", "title": "Edit /Users/me/app/src/Pay.tsx"}) == "Editing Pay.tsx"
    assert step({"kind": "tool", "tool": "execute", "command": "rg onClick src"}) == "Searching the code"
    assert step({"kind": "thought", "title": "secret thoughts"}) == "Thinking"
    assert office._plain("**What's wrong:** the `pay-old` button\n## Fix\nchange it") == "What's wrong: the pay-old button\nFix\nchange it"


def test_a_chief_step_never_goes_back_from_briefed_to_briefing() -> None:
    desk = office.Desk()
    h = office.Handoff(id="h", kind="bug", title="t", to_kind="chief", to_id="c", to_name="Chief of Staff", pictures=1, app="")
    h.people.append(office.Person(id="r", name="Rhea"))
    h.line = "Briefed Rhea"
    desk._chief_step = lambda activity: "Briefing Rhea"  # type: ignore[method-assign]
    assert desk._on_receiver(h, "c", {"type": "agent.activity", "agentId": "c", "activity": {"title": "polly: brief_agent"}}, []) is False
    assert h.line == "Briefed Rhea"
