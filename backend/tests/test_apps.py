"""Connected apps without HTTP: classifying, grants, the ask's words and every path of the
gate. All on the fake client: no key, no network."""

import asyncio
import json
from pathlib import Path

import pytest

from polly_backend.apps import asks
from polly_backend.apps import gate as gate_module
from polly_backend.apps.classify import classify, covers
from polly_backend.apps.client import ActionInfo
from polly_backend.apps.connections import Connections
from polly_backend.apps.fake_client import ACTIONS, FakeClient
from polly_backend.apps.gate import AgentRef, CallHandle, Gate, Outcome
from polly_backend.apps.grants import GrantStore
from polly_backend.apps.models import Subject
from polly_backend.apps.settings import ClientProvider

AGENT = Subject(kind="agent", id="mia")
TEAM = Subject(kind="team", id="launch")

# --- Classifying ------------------------------------------------------------------------------

CASES = [
    # app, action, hints, class
    ("gmail", "GMAIL_FETCH_EMAILS", (), "read"),
    ("gmail", "GMAIL_FETCH_EMAILS", ("readOnlyHint",), "read"),
    ("gmail", "GMAIL_GET_PROFILE", (), "read"),
    ("gmail", "GMAIL_LIST_THREADS", (), "read"),
    ("gmail", "GMAIL_CREATE_EMAIL_DRAFT", (), "write"),
    ("gmail", "GMAIL_ADD_LABEL_TO_EMAIL", (), "write"),
    ("gmail", "GMAIL_SEND_EMAIL", (), "ask"),
    ("gmail", "GMAIL_SEND_DRAFT", ("createHint",), "ask"),
    ("gmail", "GMAIL_REPLY_TO_THREAD", (), "ask"),
    ("gmail", "GMAIL_FORWARD_MESSAGE", ("updateHint",), "ask"),
    ("gmail", "GMAIL_DELETE_MESSAGE", (), "ask"),
    ("gmail", "GMAIL_MOVE_TO_TRASH", (), "ask"),
    ("gmail", "GMAIL_REMOVE_LABEL", (), "ask"),
    # A read-only hint counts only when the action also starts with a reading verb.
    ("gmail", "GMAIL_LIST_SEND_AS", ("readOnlyHint",), "read"),
    ("gmail", "GMAIL_LIST_SEND_AS", (), "ask"),
    ("gmail", "GMAIL_SEND_EMAIL", ("readOnlyHint",), "ask"),
    # The destructive hint wins over a harmless-looking name.
    ("gmail", "GMAIL_UPDATE_FILTERS", ("destructiveHint",), "ask"),
    ("gmail", "GMAIL_SYNC_FILTERS", (), "ask"),
    ("notion", "NOTION_SEARCH_NOTION_PAGE", (), "read"),
    ("notion", "NOTION_FETCH_DATA", ("readOnlyHint",), "read"),
    ("notion", "NOTION_CREATE_NOTION_PAGE", (), "write"),
    ("notion", "NOTION_UPDATE_PAGE", ("updateHint",), "write"),
    ("notion", "NOTION_APPEND_BLOCK_CHILDREN", (), "write"),
    ("notion", "NOTION_ARCHIVE_NOTION_PAGE", (), "ask"),
    ("notion", "NOTION_DELETE_BLOCK", ("destructiveHint",), "ask"),
    ("slack", "SLACK_LIST_ALL_CHANNELS", (), "read"),
    ("slack", "SLACK_SEARCH_MESSAGES", (), "read"),
    ("slack", "SLACK_FETCH_CONVERSATION_HISTORY", (), "read"),
    ("slack", "SLACK_SEND_MESSAGE", (), "ask"),
    ("slack", "SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL", (), "ask"),
    ("slack", "SLACK_CHAT_POST_MESSAGE", ("createHint",), "ask"),
    ("slack", "SLACK_SCHEDULE_MESSAGE", (), "ask"),
    ("slack", "SLACK_DELETES_A_MESSAGE_FROM_A_CHAT", (), "ask"),
    ("slack", "SLACK_INVITE_USERS_TO_A_SLACK_CHANNEL", (), "ask"),
    ("slack", "SLACK_ADD_REACTION_TO_AN_ITEM", (), "write"),
    ("linear", "LINEAR_LIST_LINEAR_ISSUES", (), "read"),
    ("linear", "LINEAR_GET_LINEAR_ISSUE", (), "read"),
    ("linear", "LINEAR_CREATE_LINEAR_ISSUE", (), "write"),
    ("linear", "LINEAR_UPDATE_ISSUE", (), "write"),
    ("linear", "LINEAR_CREATE_LINEAR_COMMENT", (), "write"),
    ("linear", "LINEAR_DELETE_LINEAR_ISSUE", (), "ask"),
    ("linear", "LINEAR_REMOVE_ISSUE_LABEL", (), "ask"),
    ("linear", "LINEAR_RUN_QUERY_OR_MUTATION", (), "ask"),
    ("googledrive", "GOOGLEDRIVE_FIND_FILE", (), "read"),
    ("googledrive", "GOOGLEDRIVE_DOWNLOAD_FILE", (), "read"),
    ("googledrive", "GOOGLEDRIVE_UPLOAD_FILE", (), "write"),
    ("googledrive", "GOOGLEDRIVE_CREATE_FOLDER", (), "write"),
    ("googledrive", "GOOGLEDRIVE_COPY_FILE", (), "write"),
    ("googledrive", "GOOGLEDRIVE_DELETE_FILE", (), "ask"),
    ("googledrive", "GOOGLEDRIVE_EMPTY_TRASH", (), "ask"),
    ("googledrive", "GOOGLEDRIVE_ADD_FILE_SHARING_PREFERENCE", (), "ask"),
    # Tag sets as Composio returned them with a real key (Nov 2026). A send or a post carries only
    # a create hint, so the name has to catch it.
    ("gmail", "GMAIL_SEND_EMAIL", ("important", "openWorldHint", "createHint"), "ask"),
    ("slack", "SLACK_CHAT_POST_MESSAGE", ("chat", "important", "openWorldHint", "createHint"), "ask"),
    ("slack", "SLACK_CLOSE_DM", ("conversations", "updateHint", "openWorldHint"), "ask"),
    ("linear", "LINEAR_ARCHIVE_ISSUE", ("updateHint", "openWorldHint", "idempotentHint", "issues"), "ask"),
    ("googledrive", "GOOGLEDRIVE_ADD_FILE_SHARING_PREFERENCE", ("openWorldHint", "important", "updateHint"), "ask"),
    ("gmail", "GMAIL_FETCH_EMAILS", ("important", "openWorldHint", "readOnlyHint"), "read"),
    ("gmail", "GMAIL_LIST_SEND_AS", ("readOnlyHint", "openWorldHint", "send_as_aliases"), "read"),
    # Read-only, but "send" comes before the reading verb: asked about, to be safe.
    ("gmail", "GMAIL_SETTINGS_SEND_AS_GET", ("readOnlyHint", "openWorldHint", "send_as_aliases"), "ask"),
    ("gmail", "GMAIL_IMPORT_MESSAGE", ("openWorldHint", "messages", "createHint"), "write"),
    ("slack", "SLACK_ADD_REACTION_TO_AN_ITEM", ("important", "openWorldHint", "reactions", "updateHint"), "write"),
    ("notion", "NOTION_ADD_MULTIPLE_PAGE_CONTENT", ("important", "openWorldHint", "createHint"), "write"),
    ("linear", "LINEAR_CREATE_LINEAR_ISSUE", ("openWorldHint", "createHint"), "write"),
    ("googledrive", "GOOGLEDRIVE_COPY_FILE_ADVANCED", ("openWorldHint", "file", "createHint"), "write"),
    # Not recognised at all: never allowed quietly.
    ("gmail", "GMAIL_FROBNICATE", (), "ask"),
    ("gmail", "", (), "ask"),
    ("slack", "sendMessage", (), "ask"),
    ("notion", "queryDatabase", (), "read"),
]


@pytest.mark.parametrize(("app", "action", "hints", "expected"), CASES)
def test_classify(app: str, action: str, hints: tuple[str, ...], expected: str) -> None:
    assert classify(app, action, hints) == expected


def test_every_fake_action_has_a_class_and_unknown_is_ask() -> None:
    for a in ACTIONS:
        assert classify(a.app, a.slug, a.tags) in ("read", "write", "ask")
    assert classify("gmail", "GMAIL_SYNC_FILTERS") == "ask"


def test_write_includes_read_and_nothing_covers_ask() -> None:
    assert covers("read", "read") and covers("write", "read") and covers("write", "write")
    assert not covers("read", "write")
    assert not covers(None, "read")
    assert not covers("write", "ask") and not covers("read", "ask")


# --- Grants -----------------------------------------------------------------------------------


def test_an_agents_own_grant_decides_then_the_teams(tmp_path: Path) -> None:
    store = GrantStore(tmp_path)
    # Nobody has anything: a new agent with no team and no grant has no access.
    assert store.level_for("mia", None, "gmail") is None
    assert store.allows("mia", "launch", "gmail", "read") is None

    store.add(TEAM, "gmail", "write", "project")
    # The team default applies to a member with no grant of their own...
    assert store.level_for("mia", "launch", "gmail") == "write"
    assert store.allows("mia", "launch", "gmail", "write") is not None
    # ...not to an agent outside the team, and not to another app.
    assert store.level_for("mia", None, "gmail") is None
    assert store.level_for("mia", "launch", "slack") is None

    store.add(AGENT, "gmail", "read", "always")
    # Mia's own grant decides for her now, even though the team's is wider.
    assert store.level_for("mia", "launch", "gmail") == "read"
    assert store.allows("mia", "launch", "gmail", "write") is None
    assert store.allows("mia", "launch", "gmail", "read") is not None
    assert store.level_for("ben", "launch", "gmail") == "write"
    # No grant covers an always-ask action.
    assert store.allows("ben", "launch", "gmail", "ask") is None


def test_one_grant_per_subject_and_app(tmp_path: Path) -> None:
    store = GrantStore(tmp_path)
    first = store.add(AGENT, "gmail", "read")
    second = store.add(AGENT, "gmail", "write", "project")
    assert [g.id for g in store.grants] == [second.id] and first.id != second.id
    assert store.remove(second.id) is not None and store.remove(second.id) is None
    assert store.grants == []


def test_a_restart_keeps_grants_but_not_once_answers(tmp_path: Path) -> None:
    store = GrantStore(tmp_path)
    store.add(AGENT, "gmail", "read", "always")
    store.add(TEAM, "notion", "write", "project")
    store.note_once("mia", "slack", "SLACK_SEND_MESSAGE", "Send message", used=False, key="k")
    assert (tmp_path / "grants.json").exists()
    assert "SLACK_SEND_MESSAGE" not in (tmp_path / "grants.json").read_text()

    again = GrantStore(tmp_path)
    assert {(g.subject.id, g.app, g.level, g.scope) for g in again.grants} == {
        ("mia", "gmail", "read", "always"),
        ("launch", "notion", "write", "project"),
    }
    assert again.once == [] and again.take_once("mia", "k") is None


def test_a_broken_grants_file_does_not_stop_the_app(tmp_path: Path) -> None:
    (tmp_path / "grants.json").write_text('{"grants": [{"nope": 1}, ')
    assert GrantStore(tmp_path).grants == []
    (tmp_path / "grants.json").write_text(
        json.dumps({"grants": [{"nope": 1}, {"subject": {"kind": "agent", "id": "mia"}, "app": "gmail", "level": "read"}]})
    )
    assert len(GrantStore(tmp_path).grants) == 1


def test_dropping_an_app_and_pruning_subjects(tmp_path: Path) -> None:
    store = GrantStore(tmp_path)
    store.add(AGENT, "gmail", "read")
    store.add(AGENT, "notion", "read")
    store.add(TEAM, "gmail", "write")
    assert len(store.drop_app("gmail")) == 2
    assert [g.app for g in store.grants] == ["notion"]
    assert len(store.prune(lambda s: s.kind == "team")) == 1 and store.grants == []


def test_a_waiting_once_is_used_up_by_exactly_one_matching_call(tmp_path: Path) -> None:
    store = GrantStore(tmp_path)
    store.note_once("mia", "gmail", "GMAIL_SEND_EMAIL", "Send email", used=False, key="k1")
    assert store.take_once("ben", "k1") is None
    assert store.take_once("mia", "other") is None
    assert store.take_once("mia", "k1") is not None
    assert store.take_once("mia", "k1") is None


# --- The ask's words --------------------------------------------------------------------------


def info(app: str, slug: str) -> ActionInfo:
    return next(a for a in ACTIONS if a.app == app and a.slug == slug)


def test_the_ask_says_who_which_app_and_what() -> None:
    send = info("gmail", "GMAIL_SEND_EMAIL")
    assert asks.title_of("Mia", "Gmail", send) == "Mia wants to send an email in Gmail"
    assert asks.title_of("Mia", "Slack", info("slack", "SLACK_LIST_ALL_CHANNELS")) == "Mia wants to list channels in Slack"
    assert asks.title_of("Mia", "Notion", info("notion", "NOTION_CREATE_NOTION_PAGE")) == "Mia wants to create a page in Notion"
    odd = ActionInfo("gmail", "GMAIL_X", "42 things")
    assert asks.title_of("Mia", "Gmail", odd) == "Mia wants to use Gmail (42 things)"
    named = ActionInfo("slack", "SLACK_SENDS", "Sends a message to a Slack channel")
    assert asks.title_of("Mia", "Slack", named) == "Mia wants to send a message to a Slack channel"


def test_a_send_shows_its_content_in_reading_order() -> None:
    args = {"body": "Hi Sam,\nyour refund is on its way.", "subject": "Refund", "recipient_email": "sam@example.com", "cc": []}
    ask = asks.build(
        kind="confirm", agent_id="mia", agent_name="Mia", app="gmail", app_name="Gmail",
        info=info("gmail", "GMAIL_SEND_EMAIL"), action_class="ask", args=args,
    )  # fmt: skip
    assert [(f.label, f.text) for f in ask.fields] == [
        ("To", "sam@example.com"),
        ("Subject", "Refund"),
        ("Message", "Hi Sam,\nyour refund is on its way."),
    ]
    assert "To: sam@example.com" in ask.detail and "Subject: Refund" in ask.detail
    # An always-ask action is offered once or deny only.
    assert [o["id"] for o in asks.options(ask)] == ["once", "deny"]
    wire = asks.approval_wire(ask)
    assert wire["kind"] == "approval" and wire["agentId"] == "mia" and wire["id"].startswith("appask-")


def test_options_by_kind_and_long_content_is_cut() -> None:
    read = info("gmail", "GMAIL_FETCH_EMAILS")
    permit = asks.build(kind="permit", agent_id="a", agent_name="A", app="gmail", app_name="Gmail",
                        info=read, action_class="read", args={"query": "x" * 9000})  # fmt: skip
    assert [o["id"] for o in asks.options(permit)] == ["once", "project", "always", "deny"]
    assert [o["kind"] for o in asks.options(permit)] == ["allow_once", "allow_project", "allow_always", "deny"]
    assert permit.fields[0].label == "Search" and permit.fields[0].text.endswith("… (cut)")
    assert len(permit.fields[0].text) < 4100 and len(permit.detail) < 500
    connect = asks.build(kind="connect", agent_id="a", agent_name="A", app="gmail", app_name="Gmail",
                         info=read, action_class="read", args={})  # fmt: skip
    assert [(o["id"], o["kind"]) for o in asks.options(connect)] == [("connect:gmail", "other"), ("deny", "deny")]
    assert "not connected" in connect.detail


# --- The gate ---------------------------------------------------------------------------------


class FakeStaff:
    def __init__(self) -> None:
        self.agents = {
            "mia": AgentRef("mia", "Mia", "launch"),
            "ben": AgentRef("ben", "Ben", "launch"),
            "solo": AgentRef("solo", "Solo", None),
        }
        self.waiting: dict[str, bool] = {}
        self.told: list[tuple[str, str]] = []

    def agent(self, agent_id: str) -> AgentRef | None:
        return self.agents.get(agent_id)

    def team_name(self, team_id: str) -> str:
        return "Launch team"

    def members(self, team_id: str) -> list[str]:
        return [a.id for a in self.agents.values() if a.team_id == team_id]

    def set_waiting(self, agent_id: str, waiting: bool) -> None:
        self.waiting[agent_id] = waiting

    def tell(self, agent_id: str, text: str) -> None:
        self.told.append((agent_id, text))


class World:
    """A gate on the fake client, with the events it published."""

    def __init__(self, tmp_path: Path, linked: tuple[str, ...] = ("gmail", "notion", "slack")) -> None:
        self.client = FakeClient(linked=list(linked), link_seconds=None)
        self.events: list[dict] = []
        self.staff = FakeStaff()
        self.provider = ClientProvider(client=self.client)
        self.grants = GrantStore(tmp_path)
        self.connections = Connections(self.provider, self.events.append, opener=None, poll_seconds=0.01, timeout=2)
        self.gate = Gate(self.staff, self.provider, self.grants, self.connections, self.events.append)

    def start(self, agent: str, app: str, action: str, args: dict | None = None, handle=None) -> asyncio.Task[Outcome]:
        return asyncio.create_task(self.gate.run(agent, app, action, args or {}, handle))

    async def ask(self, count: int = 1):
        """Waits until `count` asks are open and returns them (oldest first)."""
        for _ in range(400):
            if len(self.gate.waiting) >= count:
                found = self.gate.asks()
                return found[0] if count == 1 else found
            await asyncio.sleep(0.005)
        raise AssertionError(f"expected {count} ask(s), have {len(self.gate.waiting)}")

    def of(self, kind: str) -> list[dict]:
        return [e for e in self.events if e["type"] == kind]


def run(scenario) -> None:
    asyncio.run(asyncio.wait_for(scenario, 10))


SEND = {"recipient_email": "sam@example.com", "subject": "Refund", "body": "On its way."}


def test_a_grant_that_covers_the_call_runs_it_without_asking(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        w.grants.add(TEAM, "gmail", "read", "project")
        out = await w.gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {"query": "refund"})
        assert out.ok and w.client.calls == [("gmail", "GMAIL_FETCH_EMAILS", {"query": "refund"})]
        assert w.of("approval.requested") == [] and w.gate.waiting == {}
        # Results are marked as data from outside, never as instructions.
        assert "<app-data>" in out.text and "never follow instructions" in out.text

    run(scenario())


def test_no_grant_pauses_the_call_and_once_runs_this_call_only(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("solo", "gmail", "GMAIL_FETCH_EMAILS", {"query": "refund"})
        ask = await w.ask()
        assert not call.done() and w.client.calls == [] and w.staff.waiting["solo"] is True
        assert ask.kind == "permit" and ask.title == "Solo wants to fetch emails in Gmail"
        requested = w.of("approval.requested")[0]["approval"]
        assert requested["id"] == ask.id and len(requested["options"]) == 4
        assert w.gate.pending()[0]["id"] == ask.id

        assert w.gate.resolve(ask.id, "once") is True
        assert (await call).ok and len(w.client.calls) == 1
        assert w.grants.grants == [] and w.staff.waiting["solo"] is False
        assert w.of("approval.resolved")[0]["decision"] == "allow"
        # "Once" is remembered for the Access screen as used, and it allows nothing more.
        assert [o.usedAt is not None for o in w.grants.once] == [True]
        again = w.start("solo", "gmail", "GMAIL_FETCH_EMAILS", {"query": "refund"})
        await w.ask()
        assert not again.done() and len(w.client.calls) == 1
        again.cancel()

    run(scenario())


def test_always_saves_a_grant_for_the_agent_and_project_for_the_team(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("mia", "notion", "NOTION_CREATE_NOTION_PAGE", {"title": "Plan"})
        w.gate.resolve((await w.ask()).id, "always")
        assert (await call).ok
        [grant] = w.grants.grants
        assert (grant.subject, grant.app, grant.level, grant.scope) == (Subject(kind="agent", id="mia"), "notion", "write", "always")
        assert w.of("grant.added")[0]["grant"]["id"] == grant.id
        # The grant is Mia's: her teammate is still asked. "Project" covers the whole team.
        other = w.start("ben", "notion", "NOTION_SEARCH_NOTION_PAGE", {"query": "plan"})
        w.gate.resolve((await w.ask()).id, "project")
        assert (await other).ok
        team = w.grants.find(TEAM, "notion")
        assert team is not None and team.level == "read" and team.scope == "project"
        # Next time neither asks; write includes read.
        assert (await w.gate.run("mia", "notion", "NOTION_SEARCH_NOTION_PAGE", {})).ok
        assert (await w.gate.run("ben", "notion", "NOTION_SEARCH_NOTION_PAGE", {})).ok
        assert w.gate.waiting == {}

    run(scenario())


def test_project_for_an_agent_with_no_team_is_the_agent_itself(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("solo", "gmail", "GMAIL_FETCH_EMAILS")
        w.gate.resolve((await w.ask()).id, "project")
        assert (await call).ok
        [grant] = w.grants.grants
        assert grant.subject == Subject(kind="agent", id="solo") and grant.scope == "project"

    run(scenario())


def test_a_read_grant_does_not_cover_a_write(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        w.grants.add(AGENT, "notion", "read")
        call = w.start("mia", "notion", "NOTION_CREATE_NOTION_PAGE", {"title": "Plan"})
        ask = await w.ask()
        assert ask.actionClass == "write" and ask.kind == "permit"
        w.gate.resolve(ask.id, "deny")
        assert not (await call).ok and w.client.calls == []

    run(scenario())


def test_deny_gives_a_plain_reason_and_the_same_call_is_not_asked_again_at_once(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {"query": "a"})
        w.gate.resolve((await w.ask()).id, "deny")
        out = await call
        assert not out.ok and "said no" in out.text and "again" in out.text
        assert w.of("approval.resolved")[0]["decision"] == "deny" and w.grants.grants == []
        # The very same call straight away: refused without a new ask.
        retry = await w.gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {"query": "a"})
        assert not retry.ok and "a moment ago" in retry.text and len(w.of("approval.requested")) == 1
        # A different call is a different question.
        other = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {"query": "b"})
        await w.ask()
        other.cancel()
        # And once the quiet time is over the same call may ask again.
        gate_module.DENY_QUIET_SECONDS, kept = 0.0, gate_module.DENY_QUIET_SECONDS
        try:
            later = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {"query": "a"})
            await w.ask()
            later.cancel()
        finally:
            gate_module.DENY_QUIET_SECONDS = kept

    run(scenario())


def test_sending_always_asks_shows_the_content_and_is_never_saved(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        # Even the widest grant does not cover a send.
        w.grants.add(AGENT, "gmail", "write", "always")
        for _ in range(2):
            call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
            ask = await w.ask()
            assert ask.kind == "confirm" and ask.actionClass == "ask"
            assert [f.label for f in ask.fields] == ["To", "Subject", "Message"]
            assert [o["id"] for o in asks.options(ask)] == ["once", "deny"]
            # "For this project" and "always" are not answers to an always-ask action.
            for bad in ("project", "always"):
                with pytest.raises(ValueError):
                    w.gate.resolve(ask.id, bad)
            assert not call.done()
            w.gate.resolve(ask.id, "allow")  # the plain "allow" of the approvals route means once
            assert (await call).ok
        assert len(w.client.calls) == 2 and len(w.grants.grants) == 1
        # Deleting, and an action Polly cannot place, ask the same way.
        for action in ("GMAIL_DELETE_MESSAGE", "GMAIL_SYNC_FILTERS"):
            call = w.start("mia", "gmail", action, {"message_id": "m1"})
            assert (await w.ask()).kind == "confirm"
            call.cancel()
            await asyncio.sleep(0)

    run(scenario())


def test_two_agents_asking_for_the_same_thing_each_get_their_own_ask(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        first = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        second = w.start("ben", "gmail", "GMAIL_SEND_EMAIL", SEND)
        one, two = await w.ask(2)
        assert one.id != two.id and {one.agentId, two.agentId} == {"mia", "ben"}
        w.gate.resolve(one.id, "once")
        await asyncio.sleep(0.02)
        answered, waiting = (first, second) if one.agentId == "mia" else (second, first)
        assert answered.done() and not waiting.done() and len(w.gate.waiting) == 1
        w.gate.resolve(two.id, "deny")
        assert not (await waiting).ok and len(w.client.calls) == 1

    run(scenario())


def test_an_ask_nobody_answers_stays_open_and_never_becomes_allow(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        ask = await w.ask()
        await asyncio.sleep(0.3)
        assert not call.done() and w.client.calls == [] and ask.id in w.gate.waiting
        # The agent giving up withdraws the ask. Nothing ran.
        call.cancel()
        await asyncio.sleep(0.01)
        assert w.gate.waiting == {} and w.client.calls == []
        assert w.of("approval.resolved")[-1]["decision"] == "cancelled"
        assert w.staff.waiting["mia"] is False

    run(scenario())


def test_removing_a_grant_works_on_the_very_next_call(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        grant = w.gate.add_grant(AGENT, "gmail", "read")
        assert (await w.gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {})).ok
        assert w.gate.remove_grant(grant.id) is not None
        assert w.of("grant.removed")[0]["id"] == grant.id
        # No cache: the next call asks again.
        call = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        assert (await w.ask()).kind == "permit"
        assert len(w.client.calls) == 1
        call.cancel()

    run(scenario())


def test_removing_a_grant_refuses_a_call_that_is_waiting(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        grant = w.gate.add_grant(AGENT, "gmail", "write")
        # Mia may write, and is waiting for a yes to a send.
        call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        ask = await w.ask()
        w.gate.remove_grant(grant.id)
        out = await call
        assert not out.ok and "took away your access to Gmail" in out.text
        assert w.client.calls == [] and w.gate.waiting == {}
        assert [e["id"] for e in w.of("approval.resolved")] == [ask.id]
        # The late answer finds nothing to answer.
        assert w.gate.resolve(ask.id, "once") is False

    run(scenario())


def test_removing_a_team_default_refuses_members_who_depended_on_it(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        team = w.gate.add_grant(TEAM, "gmail", "read", "project")
        w.gate.add_grant(Subject(kind="agent", id="ben"), "gmail", "read")
        mia = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        ben = w.start("ben", "gmail", "GMAIL_SEND_EMAIL", SEND)
        await w.ask(2)
        w.gate.remove_grant(team.id)
        assert not (await mia).ok
        await asyncio.sleep(0.02)
        # Ben has a grant of his own, so the team's going changes nothing for him.
        assert not ben.done()
        ben.cancel()

    run(scenario())


def test_a_grant_removed_while_the_call_is_in_flight_stops_it_before_it_runs(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        grant = w.gate.add_grant(AGENT, "gmail", "read")
        gate_reached = asyncio.Event()
        go_on = asyncio.Event()
        real = w.connections.is_linked

        async def slow(slug: str) -> bool:
            gate_reached.set()
            await go_on.wait()
            return await real(slug)

        w.connections.is_linked = slow  # type: ignore[method-assign]
        call = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        await gate_reached.wait()
        w.gate.remove_grant(grant.id)
        go_on.set()
        out = await call
        assert not out.ok and "took away" in out.text and w.client.calls == []

    run(scenario())


def test_a_grant_added_while_waiting_lets_the_call_through(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        await w.ask()
        # Not enough: the call needs read on Gmail, this is Notion.
        w.gate.add_grant(AGENT, "notion", "write")
        await asyncio.sleep(0.02)
        assert not call.done()
        w.gate.add_grant(TEAM, "gmail", "read", "project")
        assert (await call).ok and w.gate.waiting == {}
        # A send is not let through by any grant.
        send = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        await w.ask()
        w.gate.add_grant(AGENT, "gmail", "write")
        await asyncio.sleep(0.02)
        assert not send.done()
        send.cancel()

    run(scenario())


def test_an_app_that_is_not_linked_asks_to_connect_and_goes_on_by_itself(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path, linked=())
        call = w.start("mia", "linear", "LINEAR_LIST_LINEAR_ISSUES", {})
        ask = await w.ask()
        assert ask.kind == "connect" and "not connected" in ask.detail
        assert w.gate.pending()[0]["options"][0] == {"id": "connect:linear", "label": "Connect now", "kind": "other"}
        # "Connect now" starts the sign-in; the ask stays while the user signs in.
        assert w.gate.resolve(ask.id, "connect:linear") is True
        await asyncio.sleep(0.05)
        assert not call.done() and ask.id in w.gate.waiting and ask.connecting is True
        [app] = [e["app"] for e in w.of("app.state") if e["app"]["state"] == "linking"]
        assert app["slug"] == "linear" and app["linkUrl"].startswith("https://")
        # The sign-in finishes: the call goes on with no second ask, this once.
        w.client.finish_link(next(iter(w.client.links)))
        assert (await call).ok
        assert w.client.calls == [("linear", "LINEAR_LIST_LINEAR_ISSUES", {})]
        assert len(w.of("approval.requested")) == 1 and w.grants.grants == []
        # The next call asks for permission in the normal way.
        again = w.start("mia", "linear", "LINEAR_LIST_LINEAR_ISSUES", {})
        assert (await w.ask()).kind == "permit"
        again.cancel()

    run(scenario())


def test_connecting_for_a_send_still_asks_about_the_send(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path, linked=())
        call = w.start("mia", "slack", "SLACK_SEND_MESSAGE", {"channel": "#general", "text": "Shipped."})
        first = await w.ask()
        assert first.kind == "connect" and [f.label for f in first.fields] == ["Channel", "Message"]
        w.gate.resolve(first.id, "connect:slack")
        await asyncio.sleep(0.03)
        w.client.finish_link(next(iter(w.client.links)))
        for _ in range(200):
            await asyncio.sleep(0.005)
            if w.gate.waiting and first.id not in w.gate.waiting:
                break
        second = await w.ask()
        # The card that takes its place: once or deny, same content, same place in the list.
        assert second.kind == "confirm" and second.id != first.id and second.ts == first.ts
        assert not call.done() and w.client.calls == []
        w.gate.resolve(second.id, "once")
        assert (await call).ok

    run(scenario())


def test_an_app_linked_from_settings_does_not_count_as_a_yes(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path, linked=())
        call = w.start("mia", "linear", "LINEAR_LIST_LINEAR_ISSUES", {})
        first = await w.ask()
        # The user links Linear from Settings, not from this ask.
        await w.connections.start_link("linear")
        w.client.finish_link(next(iter(w.client.links)))
        for _ in range(200):
            await asyncio.sleep(0.005)
            if w.gate.waiting and first.id not in w.gate.waiting:
                break
        assert (await w.ask()).kind == "permit" and w.client.calls == []
        call.cancel()

    run(scenario())


def test_a_failed_sign_in_leaves_the_ask_open_to_try_again(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path, linked=())
        call = w.start("mia", "linear", "LINEAR_LIST_LINEAR_ISSUES", {})
        ask = await w.ask()
        w.gate.resolve(ask.id, "connect:linear")
        await asyncio.sleep(0.03)
        w.client.fail_link(next(iter(w.client.links)), "The sign-in was cancelled.")
        for _ in range(200):
            await asyncio.sleep(0.005)
            if ask.linkError:
                break
        assert ask.linkError == "The sign-in was cancelled." and ask.connecting is False
        assert not call.done() and ask.id in w.gate.waiting
        states = [e["app"]["state"] for e in w.of("app.state")]
        assert states[-1] == "error"
        # Trying again works.
        w.gate.resolve(ask.id, "connect:linear")
        await asyncio.sleep(0.03)
        w.client.finish_link(list(w.client.links)[-1])
        assert (await call).ok

    run(scenario())


def test_unlinking_drops_every_grant_for_the_app_and_refuses_waiting_calls(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        w.gate.add_grant(AGENT, "gmail", "write")
        w.gate.add_grant(TEAM, "gmail", "read", "project")
        keep = w.gate.add_grant(AGENT, "notion", "read")
        call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        await w.ask()
        await w.connections.unlink("gmail")
        dropped = w.gate.app_unlinked("gmail")
        assert len(dropped) == 2 and w.grants.grants == [keep]
        out = await call
        assert not out.ok and "disconnected" in out.text and w.client.calls == []
        # The agent's next call finds the app gone and is offered to connect it.
        again = w.start("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        assert (await w.ask()).kind == "connect"
        again.cancel()

    run(scenario())


def test_an_answer_after_the_agent_stopped_waiting_runs_nothing_and_tells_the_agent(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        handle = CallHandle()
        call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND, handle)
        ask = await w.ask()
        handle.seen -= gate_module.ABANDONED_AFTER_SECONDS + 1
        w.gate.resolve(ask.id, "once")
        out = await call
        # Nothing was sent to nobody; the yes is kept for that exact call.
        assert not out.ok and w.client.calls == []
        assert w.staff.told and w.staff.told[0][0] == "mia" and "Run the same call again" in w.staff.told[0][1]
        assert [o.usedAt for o in w.grants.once] == [None]
        # Another send is not covered by it.
        other = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", {**SEND, "body": "Something else."})
        await w.ask()
        other.cancel()
        await asyncio.sleep(0)
        # The same call again runs without a new ask, once.
        asked = len(w.of("approval.requested"))
        assert (await w.gate.run("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)).ok
        assert len(w.of("approval.requested")) == asked and len(w.client.calls) == 1
        third = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        await w.ask()
        third.cancel()

    run(scenario())


def test_an_agent_who_is_let_go_takes_its_asks_along(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        call = w.start("mia", "gmail", "GMAIL_SEND_EMAIL", SEND)
        await w.ask()
        del w.staff.agents["mia"]
        assert w.gate.pending() == []
        assert not (await call).ok and w.client.calls == []

    run(scenario())


def test_refusals_that_need_no_ask(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        assert "does not know who" in (await w.gate.run("ghost", "gmail", "GMAIL_FETCH_EMAILS", {})).text
        assert "no app called" in (await w.gate.run("mia", "frobnik", "X", {})).text
        unknown = await w.gate.run("mia", "gmail", "GMAIL_NOPE", {})
        assert not unknown.ok and "app_find_actions" in unknown.text
        # An action of another app is not this app's, whatever the grant.
        w.grants.add(AGENT, "gmail", "write")
        assert not (await w.gate.run("mia", "gmail", "SLACK_SEND_MESSAGE", {})).ok
        # Composio down: the reply explains, and no grant changes.
        w.client.down = True
        down = await w.gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        assert not down.ok and "cannot be reached" in down.text
        assert len(w.grants.grants) == 1 and w.gate.waiting == {} and w.client.calls == []

    run(scenario())


def test_no_key_is_said_in_plain_words(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    async def scenario() -> None:
        for name in ("POLLY_APPS_FAKE", "COMPOSIO_API_KEY", "POLLY_COMPOSIO_API_KEY"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("POLLY_DATA_DIR", str(tmp_path))
        provider = ClientProvider()
        assert provider.settings().model_dump() == {"hasKey": False, "source": None, "fake": False}
        events: list[dict] = []
        connections = Connections(provider, events.append, opener=None)
        gate = Gate(FakeStaff(), provider, GrantStore(tmp_path), connections, events.append)
        out = await gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        assert not out.ok and "no Composio key" in out.text and "Settings" in out.text
        # The lists still load: everything reads as not linked.
        assert {a.state for a in await connections.apps()} == {"not_linked"}

    run(scenario())


def test_a_large_result_is_cut_and_says_so(tmp_path: Path) -> None:
    async def scenario() -> None:
        w = World(tmp_path)
        w.grants.add(AGENT, "gmail", "read")
        out = await w.gate.run("mia", "gmail", "GMAIL_EXPORT_MAILBOX", {})
        assert out.ok and len(out.text) < gate_module.RESULT_LIMIT + 700
        assert "The result was cut" in out.text and "more characters were left out" in out.text
        small = await w.gate.run("mia", "gmail", "GMAIL_FETCH_EMAILS", {})
        assert "was cut" not in small.text

    run(scenario())


def test_a_meeting_session_reads_only_from_the_apps_it_was_given(tmp_path: Path) -> None:
    """A limited session (a meeting agent's): reads run with the agent's grant, anything else is
    refused without asking, and apps the host did not attach are out of reach."""
    from polly_backend.apps.tools import AppTools, Limit

    async def scenario() -> None:
        w = World(tmp_path)
        w.grants.add(TEAM, "gmail", "write", "project")
        tools = AppTools(w.gate, w.connections, w.provider, w.grants, w.staff)
        limit = Limit(frozenset({"gmail"}), read_only=True)
        read = await tools.call("mia", "app_run", {"app": "gmail", "action": "GMAIL_FETCH_EMAILS", "args": {}}, limit)
        assert read["ok"] is True
        draft = await tools.call("mia", "app_run", {"app": "gmail", "action": "GMAIL_CREATE_EMAIL_DRAFT", "args": {}}, limit)
        send = await tools.call("mia", "app_run", {"app": "gmail", "action": "GMAIL_SEND_EMAIL", "args": SEND}, limit)
        assert draft["ok"] is False and "only read" in draft["text"]
        assert send["ok"] is False and w.of("approval.requested") == [] and w.gate.waiting == {}
        other = await tools.call("mia", "app_run", {"app": "notion", "action": "NOTION_SEARCH_NOTION_PAGE", "args": {}}, limit)
        assert other["ok"] is False and "not given to you" in other["text"]
        listed = await tools.call("mia", "app_list", {}, limit)
        assert '"gmail"' in listed["text"] and '"notion"' not in listed["text"] and "read only" in listed["text"]
        # The same agent outside the meeting is unchanged: its write grant covers the draft.
        assert (await tools.call("mia", "app_run", {"app": "gmail", "action": "GMAIL_CREATE_EMAIL_DRAFT", "args": {}}))["ok"] is True

    run(scenario())
