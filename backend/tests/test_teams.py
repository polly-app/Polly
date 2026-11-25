"""Teams as group chats: proposals with a card in the Chief's chat, the team's agents and floor,
tags that wake people, replies posted back to the chat, the routine, the report to the Chief,
saving, and the tools over MCP."""

import asyncio
import json
import os
import socket
import subprocess
import threading
import time
import unittest
from pathlib import Path

from fake_team_agents import FakeAgentGateway

from polly_backend.schedules.models import Timing
from polly_backend.teams import drafter, tools, wiring
from polly_backend.teams.hub import EventHub
from polly_backend.teams.models import (
    POLLY,
    ROUTINE,
    USER,
    AgentRecord,
    ProposalDraft,
    ProposalEdit,
    ProposedMember,
    RoutineBody,
    RoutineDraft,
)
from polly_backend.teams.service import HEADER, RUN_LIMIT, TeamError, TeamService
from polly_backend.teams.store import TeamStore

GOAL = "Research three competitors and write a comparison page"
MEMBERS = [
    ProposedMember(name="Mira", role="lead", title="Team Lead", about="Runs it."),
    ProposedMember(name="Theo", title="Researcher", about="Finds the facts.", apps=["googledrive"]),
    ProposedMember(name="Nia", title="Writer", about="Writes the page.", apps=["notion", "gmail"]),
]


class Clock:
    def __init__(self, t: float = 1_700_000_000.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t


def make(script=None, store: TeamStore | None = None, clock=None):
    hub = EventHub()
    events: list[dict] = []
    hub.listen(events.append)
    gateway = FakeAgentGateway(hub) if script is None else FakeAgentGateway(hub, script)
    gateway.agents["chief"] = AgentRecord(id="chief", name="Chief of Staff", role="chief")
    service = TeamService(gateway, hub, store=store, clock=clock or time.time)
    gateway.tools = lambda agent_id, name, args: tools.call_tool(service, agent_id, name, args)
    return service, gateway, events


async def settle(service: TeamService) -> None:
    """Until every woken agent has had its turn."""
    for _ in range(500):
        if not service._workers:
            return
        await asyncio.sleep(0.001)
    raise AssertionError("the team never went quiet")


def texts(service: TeamService, team_id: str) -> list[tuple[str, str]]:
    team = service.team(team_id)
    return [(service.name_of(team, p.fromId), p.text) for p in service.posts_of(team_id)]


def prompted(gateway: FakeAgentGateway, name: str) -> list[str]:
    ids = {a.id for a in gateway.agents.values() if a.name == name}
    return [text for agent_id, text, _ in gateway.prompts if agent_id in ids]


class DrafterTest(unittest.TestCase):
    def test_fills_everyone_from_a_goal(self) -> None:
        p = drafter.draft(ProposalDraft(goal=GOAL), taken_names=["Mira"])
        lead = [m for m in p.members if m.role == "lead"]
        self.assertEqual(len(lead), 1)
        self.assertNotEqual(lead[0].name, "Mira")
        self.assertTrue(all(m.title and m.about for m in p.members))
        self.assertIsNone(p.routine)
        self.assertTrue(p.name.endswith("Team"))
        self.assertEqual(drafter.problems(p), [])

    def test_names_must_be_taggable(self) -> None:
        p = drafter.draft(
            ProposalDraft(
                goal=GOAL,
                members=[ProposedMember(name="Mary Ann", role="lead"), ProposedMember(name="Chief")],
            )
        )
        issues = " ".join(drafter.problems(p))
        self.assertIn("one-word names", issues)
        self.assertIn("You, Chief or Everyone", issues)


class TeamChatTest(unittest.IsolatedAsyncioTestCase):
    async def approved(self, service: TeamService, routine: RoutineDraft | None = None):
        proposal = service.propose(ProposalDraft(goal=GOAL, name="Rivals", members=MEMBERS, routine=routine))
        return await service.approve(proposal.id)

    async def test_a_proposal_is_a_card_in_the_chiefs_chat(self) -> None:
        service, gateway, events = make()
        proposal = service.propose(ProposalDraft(goal=GOAL, members=MEMBERS))
        card = gateway.cards[proposal.cardId]
        self.assertEqual((card["agentId"], card["type"], card["status"]), ("chief", "team_proposal", "pending"))
        self.assertEqual(card["proposalId"], proposal.id)
        self.assertIn("team.proposed", [e["type"] for e in events])
        service.reject(proposal.id)
        self.assertEqual(gateway.cards[proposal.cardId]["status"], "declined")
        self.assertEqual(service.proposals, {})

    async def test_editing_a_proposal_can_drop_its_routine(self) -> None:
        service, _, _ = make()
        routine = RoutineDraft(name="Check", message="Look", timing=Timing(every="weekdays", at="10:00"))
        proposal = service.propose(ProposalDraft(goal=GOAL, members=MEMBERS, routine=routine))
        self.assertIsNotNone(proposal.routine)
        edited = service.edit_proposal(proposal.id, ProposalEdit.model_validate({"routine": None}))
        self.assertIsNone(edited.routine)
        renamed = service.edit_proposal(proposal.id, ProposalEdit(name="Renamed"))
        self.assertEqual((renamed.name, len(renamed.members)), ("Renamed", 3))

    async def test_approving_makes_the_agents_and_briefs_the_lead_in_the_chat(self) -> None:
        service, gateway, _ = make()
        routine = RoutineDraft(name="Check", message="Look", timing=Timing(every="weekdays", at="10:00"), who=["Theo"])
        team = await self.approved(service, routine)
        await settle(service)
        agents = [gateway.agents[i] for i in [team.leadId, *team.memberIds]]
        self.assertTrue(all(a.teamId == team.id and a.desk.level == team.floor for a in agents))
        self.assertEqual([a.title for a in agents], ["Team Lead", "Researcher", "Writer"])
        self.assertEqual(gateway.grants[team.memberIds[1]], ["notion", "gmail"])
        self.assertEqual(team.routine.who, [team.memberIds[0]])
        self.assertEqual(team.routine.when, "Every weekday at 10:00")
        posts = service.posts_of(team.id)
        self.assertEqual([p.kind for p in posts], ["system", "system", "message"])
        brief = posts[-1]
        self.assertEqual((brief.fromId, brief.mentions), ("chief", [team.leadId]))
        self.assertIn(GOAL, brief.text)
        # Only the Lead was woken, with what is new in the chat; its own chat keeps a short form.
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.leadId])
        _, text, saved = gateway.prompts[0]
        self.assertTrue(text.startswith(f"{HEADER}Rivals"))
        self.assertIn("Chief tagged you", text)
        self.assertTrue(saved.startswith(f"{HEADER}Rivals\n"))
        (card,) = gateway.cards.values()
        self.assertEqual((card["status"], card["teamId"]), ("approved", team.id))
        self.assertEqual(service.team(team.id).status, "quiet")

    async def test_names_that_already_work_here_are_refused(self) -> None:
        service, gateway, _ = make()
        gateway.agents["x"] = AgentRecord(id="x", name="Theo")
        proposal = service.propose(ProposalDraft(goal=GOAL, members=MEMBERS))
        with self.assertRaises(TeamError) as raised:
            await service.approve(proposal.id)
        self.assertIn("Theo already works here", str(raised.exception))

    async def test_tags_wake_people_and_replies_go_back_to_the_chat(self) -> None:
        def script(agent: AgentRecord, text: str) -> str:
            if agent.name == "Mira" and "Here is the brief" in text:
                return "@Theo find three rivals. @Nia write the page once Theo is done."
            if agent.name == "Theo":
                return "Found them: A, B and C. @Nia over to you."
            if agent.name == "Nia" and "over to you" in text:
                return "Page written. @Mira have a look."
            if agent.name == "Mira" and "have a look" in text:
                return "Looks good, thanks both."
            return "NO_REPLY"

        service, gateway, _ = make(script)
        team = await self.approved(service)
        await settle(service)
        said = [who for who, _ in texts(service, team.id)]
        self.assertEqual(said[-5:], ["Chief", "Mira", "Theo", "Nia", "Mira"])
        # Nia was tagged twice (by Mira, then by Theo), Mira's last reply tags nobody.
        self.assertEqual(len(prompted(gateway, "Theo")), 1)
        self.assertGreaterEqual(len(prompted(gateway, "Nia")), 1)
        self.assertEqual(len(prompted(gateway, "Mira")), 2)
        # A woken agent is shown what others said since it last looked, not its own posts.
        second = prompted(gateway, "Mira")[1]
        self.assertIn("Nia: Page written.", second)
        self.assertNotIn("Mira: @Theo", second)

    async def test_the_user_reaches_the_lead_unless_they_tag_someone(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        gateway.prompts.clear()
        service.post_user(team.id, "How is it going?")
        await settle(service)
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.leadId])
        gateway.prompts.clear()
        post = service.post_user(team.id, "@nia make it shorter")
        await settle(service)
        self.assertEqual(post.mentions, [team.memberIds[1]])
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.memberIds[1]])
        # NO_REPLY is never posted.
        self.assertEqual([p.fromId for p in service.posts_of(team.id)][-1], USER)

    async def test_a_post_with_files_reaches_the_lead_with_the_files(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        gateway.prompts.clear()
        ref = service.save_file(team.id, "brief.txt", b"the brief")
        post = service.post_user(team.id, "", [ref.id])
        await settle(service)
        self.assertEqual((post.fromId, post.files), (USER, [ref]))
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.leadId])
        self.assertIn("[attached: brief.txt]", gateway.prompts[0][1])
        self.assertEqual(gateway.files[-1], (team.leadId, [service.file_path(team.id, ref.id)]))
        with self.assertRaises(TeamError):
            service.post_user(team.id, "  ")
        with self.assertRaises(TeamError):
            service.post_user(team.id, "see this", ["0123456789abcdef__nope.txt"])
        await service.dismiss(team.id)
        self.assertFalse(service.inbox.folder(team.id).exists())

    async def test_a_new_team_starts_with_its_board(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        self.assertEqual(len(gateway.spaces), 1)
        made = gateway.spaces[0]
        self.assertEqual((made["owner"], made["title"], made["by"]), (team.id, "Team board", team.leadId))
        self.assertIn(f'"who": "{team.leadId}"', made["html"])
        for person in team.people:
            self.assertIn(f'"id": "{person.id}"', made["html"])

    async def test_a_post_with_team_say_is_not_posted_twice(self) -> None:
        def script(agent: AgentRecord, text: str) -> str:
            if agent.name == "Mira":
                gateway.call(agent.id, "team_say", text="Starting now. @Theo you first.")
                return "Starting now. @Theo you first."
            return "NO_REPLY"

        service, gateway, _ = make(script)
        team = await self.approved(service)
        await settle(service)
        mira = [t for who, t in texts(service, team.id) if who == "Mira"]
        self.assertEqual(mira, ["Starting now. @Theo you first."])
        self.assertEqual(len(prompted(gateway, "Theo")), 1)

    async def test_asking_the_user_needs_them_until_they_answer(self) -> None:
        service, _, _ = make(lambda a, t: "@You which tone do you want?" if a.name == "Mira" else "NO_REPLY")
        team = await self.approved(service)
        await settle(service)
        self.assertEqual(service.team(team.id).status, "needs_you")
        service.post_user(team.id, "Friendly")
        self.assertEqual(service.team(team.id).status, "working")

    async def test_mentions(self) -> None:
        service, _, _ = make()
        team = await self.approved(service)
        await settle(service)
        lead, theo, nia = team.leadId, *team.memberIds
        self.assertEqual(service.mentions(team, "@Theo's notes, then @NIA."), [theo, nia])
        self.assertEqual(service.mentions(team, "@everyone and @You"), [lead, theo, nia, USER])
        self.assertEqual(service.mentions(team, "ask @chief, mail me@example.com"), ["chief"])

    async def test_agents_talking_on_their_own_pause_after_a_while(self) -> None:
        service, gateway, _ = make(
            lambda a, t: "@Theo your turn." if a.name == "Mira" else "@Mira your turn." if a.name == "Theo" else "NO_REPLY"
        )
        team = await self.approved(service)
        await settle(service)
        self.assertEqual(service.team(team.id).status, "paused")
        agent_posts = [p for p in service.posts_of(team.id) if p.fromId in (team.leadId, team.memberIds[0])]
        self.assertEqual(len(agent_posts), RUN_LIMIT + 1)
        self.assertEqual(service.posts_of(team.id)[-1].fromId, POLLY)
        gateway.script = lambda a, t: "NO_REPLY"
        service.post_user(team.id, "Stop and summarise.")
        self.assertEqual(service.team(team.id).status, "working")

    async def test_a_busy_agent_is_waited_for(self) -> None:
        service, gateway, _ = make()
        proposal = service.propose(ProposalDraft(goal=GOAL, members=MEMBERS))
        gateway.busy_ids.add("pending")
        team = await service.approve(proposal.id)
        gateway.busy_ids = {team.leadId}
        service.post_user(team.id, "Hello")
        await asyncio.sleep(0.01)
        self.assertEqual(prompted(gateway, "Mira"), [])
        gateway.busy_ids.clear()
        await asyncio.sleep(1.2)
        await settle(service)
        self.assertEqual(len(prompted(gateway, "Mira")), 1)

    async def test_an_agent_that_cannot_run_leaves_the_team_stuck(self) -> None:
        service, gateway, _ = make()
        proposal = service.propose(ProposalDraft(goal=GOAL, members=MEMBERS))
        gateway.fail.add("never")
        team = await service.approve(proposal.id)
        gateway.fail.add(team.leadId)
        await settle(service)
        self.assertEqual(service.team(team.id).status, "stuck")
        self.assertIn("could not run", service.posts_of(team.id)[-1].text)

    async def test_the_routine_comes_into_the_chat_for_who_it_is_for(self) -> None:
        clock = Clock()
        service, gateway, _ = make(clock=clock)
        team = await self.approved(service)
        await settle(service)
        gateway.prompts.clear()
        set_by_agent = gateway.call(
            team.memberIds[0],
            "set_routine",
            name="Callback check",
            message="Check open callbacks.",
            timing={"every": "hours", "interval": 2},
            who=["Theo"],
        )
        self.assertEqual(set_by_agent["routine"]["who"], ["Theo"])
        self.assertIn("Theo set the routine", service.posts_of(team.id)[-1].text)
        self.assertEqual(service.tick(), [])
        clock.t = service.team(team.id).routine.nextRunAt + 1
        ran = service.tick()
        await settle(service)
        self.assertEqual(len(ran), 1)
        self.assertEqual((ran[0].fromId, ran[0].kind, ran[0].mentions), (ROUTINE, "routine", [team.memberIds[0]]))
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.memberIds[0]])
        # One routine per team: setting another replaces it.
        service.set_routine(team.id, RoutineBody(name="Weekly", message="Plan", timing=Timing(every="week", days=[0], at="09:00")))
        self.assertEqual(service.team(team.id).routine.name, "Weekly")
        self.assertEqual(service.team(team.id).routine.who, [team.leadId])
        service.toggle_routine(team.id, False)
        self.assertIsNone(service.team(team.id).routine.nextRunAt)
        service.remove_routine(team.id)
        self.assertIsNone(service.team(team.id).routine)

    async def test_the_lead_reports_to_the_chief(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        with self.assertRaises(TeamError):
            gateway.call(team.memberIds[0], "report_to_chief", summary="Done")
        gateway.call(team.leadId, "report_to_chief", summary="The page is in the team space.")
        await asyncio.sleep(0.01)
        self.assertEqual(service.posts_of(team.id)[-1].kind, "report")
        self.assertEqual(service.team(team.id).summary, "The page is in the team space.")
        chief = [t for a, t, _ in gateway.prompts if a == "chief"]
        self.assertEqual(len(chief), 1)
        self.assertIn("Report from Mira", chief[0])

    async def test_the_chief_can_pass_work_on_and_be_tagged(self) -> None:
        service, gateway, _ = make(lambda a, t: "@Chief is the budget fixed?" if a.name == "Mira" and "New:" in t else "NO_REPLY")
        team = await self.approved(service)
        await settle(service)
        gateway.prompts.clear()
        post = service.post_from_chief(team.id, "New: add a pricing table.")
        await settle(service)
        self.assertEqual(post.fromId, "chief")
        self.assertEqual([a for a, _, _ in gateway.prompts], [team.leadId, "chief"])

    async def test_team_info_and_reading_the_chat(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        info = gateway.call(team.memberIds[0], "team_info")
        self.assertEqual(info["you"]["name"], "Theo")
        self.assertEqual([p["tag"] for p in info["people"]], ["@Mira", "@Theo", "@Nia"])
        self.assertEqual(info["people"][2]["apps"], ["notion", "gmail"])
        read = gateway.call(team.leadId, "team_read", limit=1)
        self.assertEqual(read[0]["from"], "Chief")
        with self.assertRaises(TeamError):
            tools.call_tool(service, "chief", "team_info", {})

    async def test_teams_and_their_chat_are_saved(self) -> None:
        import tempfile

        root = Path(tempfile.mkdtemp())
        service, gateway, _ = make(store=TeamStore(root))
        team = await self.approved(service)
        await settle(service)
        service.post_user(team.id, "Saved?")
        await settle(service)
        pending = service.propose(ProposalDraft(goal="Another goal entirely"))
        again = TeamService(gateway, EventHub(), store=TeamStore(root))
        self.assertEqual(list(again.teams), [team.id])
        self.assertEqual(again.posts_of(team.id)[-1].text, "Saved?")
        self.assertEqual(list(again.proposals), [pending.id])
        self.assertEqual(again.team_of(team.memberIds[0]).id, team.id)

    async def test_one_member_can_leave_but_not_the_lead(self) -> None:
        service, gateway, _ = make()
        team = await self.approved(service)
        await settle(service)
        with self.assertRaises(TeamError):
            await service.remove_member(team.id, "Mira")
        theo = team.memberIds[0]
        await service.remove_member(team.id, "theo")
        self.assertNotIn(theo, gateway.agents)
        self.assertEqual([p.name for p in service.team(team.id).people], ["Mira", "Nia"])
        self.assertEqual(service.posts_of(team.id)[-1].text, "Theo left the team.")
        with self.assertRaises(TeamError):
            await service.remove_member(team.id, "Nia")

    async def test_dismissing_removes_the_agents_and_the_chat(self) -> None:
        service, gateway, events = make()
        team = await self.approved(service)
        await settle(service)
        await service.dismiss(team.id)
        self.assertEqual(set(gateway.agents), {"chief"})
        self.assertEqual(service.posts_of(team.id), [])
        self.assertEqual(events[-1]["type"], "team.dismissed")
        with self.assertRaises(TeamError):
            service.post_user(team.id, "Anyone?")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class McpServerTest(unittest.TestCase):
    """The tool server a real agent's harness starts, against a live backend."""

    @classmethod
    def setUpClass(cls) -> None:
        import uvicorn
        from fastapi import FastAPI, Header, HTTPException

        app = FastAPI()

        def require_token(authorization: str = Header(default="")) -> None:
            if authorization != "Bearer secret":
                raise HTTPException(401, "invalid token")

        hub = EventHub()
        gateway = FakeAgentGateway(hub)
        gateway.agents["chief"] = AgentRecord(id="chief", name="Chief of Staff", role="chief")
        cls.service = wiring.install(app, require_token, gateway=gateway, hub=hub)
        svc = cls.service
        gateway.tools = lambda agent_id, name, args: tools.call_tool(svc, agent_id, name, args)
        cls.port = free_port()
        cls.server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=cls.port, log_level="warning"))
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        while not cls.server.started:
            time.sleep(0.02)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.should_exit = True
        cls.thread.join(timeout=5)

    def rpc(self, proc: subprocess.Popen, method: str, params: dict | None = None, msg_id: int = 1) -> dict:
        proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params or {}}) + "\n")
        proc.stdin.flush()
        return json.loads(proc.stdout.readline())

    def test_tools_over_stdio(self) -> None:
        import httpx

        base = f"http://127.0.0.1:{self.port}"
        auth = {"Authorization": "Bearer secret"}
        proposal = httpx.post(
            f"{base}/teams/proposals",
            headers=auth,
            json={"goal": GOAL, "members": [m.model_dump() for m in MEMBERS]},
        ).json()
        team = httpx.post(f"{base}/teams/proposals/{proposal['id']}/approve", headers=auth).json()
        lead = team["leadId"]
        config = wiring.mcp_config(lead, "secret", base)
        env = {**os.environ, **{e["name"]: e["value"] for e in config["env"]}}
        proc = subprocess.Popen([config["command"], *config["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=env)
        try:
            init = self.rpc(proc, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}})
            self.assertEqual(init["result"]["serverInfo"]["name"], "polly-team")
            names = [t["name"] for t in self.rpc(proc, "tools/list", msg_id=2)["result"]["tools"]]
            self.assertEqual(set(names), {"team_info", "team_read", "team_say", "set_routine", "remove_routine", "report_to_chief"})
            said = self.rpc(proc, "tools/call", {"name": "team_say", "arguments": {"text": "Over MCP @Theo"}}, 3)["result"]
            self.assertFalse(said["isError"])
            self.assertEqual(json.loads(said["content"][0]["text"])["tagged"], ["Theo"])
            empty = self.rpc(proc, "tools/call", {"name": "team_say", "arguments": {"text": " "}}, 4)["result"]
            self.assertTrue(empty["isError"])
            chat = httpx.get(f"{base}/teams/{team['id']}", headers=auth).json()["posts"]
            self.assertIn("Over MCP @Theo", [p["text"] for p in chat])
        finally:
            proc.stdin.close()
            proc.stdout.close()
            proc.wait(timeout=5)


if __name__ == "__main__":
    unittest.main()
