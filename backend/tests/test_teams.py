"""Tests of the team feature: `uv run python -m unittest discover -s tests` from `backend/`."""

import asyncio
import json
import os
import socket
import subprocess
import threading
import time
import unittest

import uvicorn
from fake_team_agents import FakeAgentGateway
from fastapi import FastAPI, Header, HTTPException

from polly_backend.teams import drafter, tools, wiring
from polly_backend.teams.floors import pick_floor
from polly_backend.teams.hub import EventHub
from polly_backend.teams.models import AgentRecord, ProposalDraft, ProposalEdit, ProposedMember
from polly_backend.teams.service import TeamError, TeamService

GOAL = "Research three competitors, write a comparison page and review it"


def make(delay: float = 0.0) -> tuple[TeamService, FakeAgentGateway, list[dict]]:
    hub = EventHub()
    events: list[dict] = []
    hub.listen(events.append)
    gateway = FakeAgentGateway(hub, delay=delay)
    service = TeamService(gateway, hub)
    gateway.tools = lambda agent_id, name, args: tools.call_tool(service, agent_id, name, args)
    return service, gateway, events


async def settle(service: TeamService, timeout: float = 5.0) -> None:
    """Waits until no agent has mail or a turn in progress."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        await asyncio.sleep(0.01)
        if not service._workers and not any(service._mail.values()):
            return
    raise AssertionError("the team did not settle")


class SilentGateway(FakeAgentGateway):
    """Agents that take their mail and do nothing."""

    async def _turn(self, agent: AgentRecord, text: str) -> None:
        return


class DrafterTest(unittest.TestCase):
    def test_fills_everything_from_a_goal(self) -> None:
        p = drafter.draft(ProposalDraft(goal=GOAL))
        self.assertTrue(p.name.endswith("Team"))
        self.assertEqual([m.role for m in p.members].count("lead"), 1)
        titles = [m.title for m in p.members if m.role == "member"]
        self.assertIn("Researcher", titles)
        self.assertIn("Writer", titles)
        self.assertIn("Reviewer", titles)
        self.assertGreaterEqual(len(p.deliverables), 3)
        self.assertEqual(p.signoffs, [])
        self.assertEqual(drafter.problems(p), [])

    def test_risky_goals_get_signoffs(self) -> None:
        p = drafter.draft(
            ProposalDraft(goal="Write and publish the launch post, then email customers")
        )
        self.assertTrue(any("published" in s for s in p.signoffs))
        self.assertTrue(any("sent" in s for s in p.signoffs))

    def test_keeps_what_the_caller_sent_and_avoids_taken_names(self) -> None:
        members = [ProposedMember(name="Ann", role="lead"), ProposedMember(name="Bo")]
        p = drafter.draft(ProposalDraft(goal="x y z", name="Blue", members=members, signoffs=[]))
        self.assertEqual((p.name, [m.name for m in p.members]), ("Blue", ["Ann", "Bo"]))
        q = drafter.draft(ProposalDraft(goal=GOAL), taken_names=["Mira", "Theo"])
        self.assertNotIn("Mira", [m.name for m in q.members])
        self.assertNotIn("Theo", [m.name for m in q.members])

    def test_problems(self) -> None:
        many = [ProposedMember(name=f"M{i}") for i in range(7)]
        p = drafter.draft(ProposalDraft(goal="g", members=many))
        text = " ".join(drafter.problems(p))
        self.assertIn("exactly one Lead", text)
        self.assertIn("at most 6", text)

    def test_floors(self) -> None:
        # Level 1 is the Open office; teams take the lowest free level from 2, past the named
        # floors 26, 27 and 28 (the Meeting floor).
        self.assertEqual(pick_floor([]), 2)
        self.assertEqual(pick_floor([1, 2, 4]), 3)
        self.assertEqual(pick_floor(range(1, 26)), 29)
        self.assertEqual(pick_floor([*range(1, 26), 29]), 30)


class TeamRunTest(unittest.IsolatedAsyncioTestCase):
    async def test_a_goal_finishes_without_the_user(self) -> None:
        service, gateway, events = make()
        proposal = service.propose(ProposalDraft(goal=GOAL))
        team = await service.approve(proposal.id)
        self.assertEqual(team.floor, 2)
        self.assertEqual(len(gateway.agents), len(proposal.members))
        lead = gateway.agents[team.leadId]
        self.assertEqual((lead.role, lead.desk.level, lead.desk.index), ("lead", 2, 0))
        self.assertEqual(
            sorted(a.desk.index for a in gateway.agents.values()),
            list(range(len(proposal.members))),
        )
        self.assertIn("assign_task", lead.instructions)
        await settle(service)
        self.assertEqual(team.status, "delivered")
        tasks = service.tasks_of(team)
        self.assertEqual(len(tasks), len(team.memberIds))
        self.assertTrue(all(t.status == "done" and t.result for t in tasks))
        self.assertEqual({t.ownerId for t in tasks}, set(team.memberIds))
        self.assertTrue(team.summary and team.result)
        kinds = [e["type"] for e in events]
        for kind in (
            "team.proposed",
            "team.created",
            "task.created",
            "task.updated",
            "team.message",
            "team.delivered",
            "agent.created",
        ):
            self.assertIn(kind, kinds)
        self.assertNotIn(proposal.id, service.proposals)
        # Approving again changes nothing.
        with self.assertRaises(TeamError):
            await service.approve(proposal.id)
        self.assertEqual(len(service.teams), 1)

    async def test_signoff_stops_the_team_until_the_user_answers(self) -> None:
        service, _, events = make()
        proposal = service.propose(
            ProposalDraft(goal="Write and publish a blog post about the office")
        )
        self.assertTrue(proposal.signoffs)
        team = await service.approve(proposal.id)
        await settle(service)
        self.assertEqual(team.status, "needs_you")
        asked = [e for e in events if e["type"] == "approval.requested"]
        self.assertEqual(len(asked), 1)
        with self.assertRaises(TeamError):
            service.deliver(team.leadId, "s", "r")
        service.resolve_signoff(asked[0]["approval"]["id"], "allow")
        await settle(service)
        self.assertEqual(team.status, "delivered")
        resolved = next(e for e in events if e["type"] == "approval.resolved")
        self.assertEqual(
            (resolved["id"], resolved["decision"]), (asked[0]["approval"]["id"], "allow")
        )
        self.assertEqual([o["id"] for o in asked[0]["approval"]["options"]], ["allow", "deny"])

    async def test_a_message_while_waiting_does_not_ask_twice(self) -> None:
        service, _, events = make(delay=0.05)
        team = await service.approve(
            service.propose(ProposalDraft(goal="Write and publish a blog post")).id
        )
        await settle(service)
        self.assertEqual(team.status, "needs_you")
        # The Lead is told about a direct message, and the user answers while that turn runs.
        service.notify_direct_message(team.memberIds[0], "keep it short")
        await asyncio.sleep(0.02)
        asked = [e for e in events if e["type"] == "approval.requested"]
        service.resolve_signoff(asked[0]["approval"]["id"], "allow")
        await settle(service)
        self.assertEqual(team.status, "delivered")
        self.assertEqual(len([e for e in events if e["type"] == "approval.requested"]), 1)

    async def test_teams_get_their_own_floors_and_dismissal_frees_one(self) -> None:
        service, gateway, events = make()
        a = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        b = await service.approve(
            service.propose(ProposalDraft(goal="Design a logo and build a site")).id
        )
        self.assertEqual((a.floor, b.floor), (2, 3))
        names = [x.name for x in gateway.agents.values()]
        self.assertEqual(len(names), len(set(names)))
        await settle(service)
        await service.dismiss(a.id)
        self.assertNotIn(a.id, service.teams)
        self.assertFalse([x for x in gateway.agents.values() if x.teamId == a.id])
        self.assertFalse([t for t in service.tasks.values() if t.teamId == a.id])
        self.assertIn("team.dismissed", [e["type"] for e in events])
        c = await service.approve(
            service.propose(ProposalDraft(goal="Audit the docs and fix them")).id
        )
        self.assertEqual(c.floor, 2)

    async def test_dismissing_a_working_team_cancels_it(self) -> None:
        service, gateway, _ = make(delay=0.2)
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        await asyncio.sleep(0.3)
        await service.dismiss(team.id)
        await asyncio.sleep(0.5)
        self.assertEqual((service.teams, gateway.agents, service._workers), ({}, {}, {}))

    async def test_permissions(self) -> None:
        service, gateway, _ = make()
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        await settle(service)
        member, other = team.memberIds[0], team.memberIds[1]
        theirs = next(t for t in service.tasks_of(team) if t.ownerId == other)
        for name, args in (
            ("assign_task", {"member": "x", "title": "t"}),
            ("deliver", {"summary": "s", "result": "r"}),
            ("request_signoff", {"question": "q"}),
            ("propose_team", {"goal": "g"}),
        ):
            with self.assertRaises(TeamError, msg=name):
                tools.call_tool(service, member, name, args)
        with self.assertRaises(TeamError):
            tools.call_tool(
                service, member, "update_task", {"task_id": theirs.id, "status": "todo"}
            )
        with self.assertRaises(TeamError):
            tools.call_tool(service, member, "report_result", {"task_id": theirs.id, "result": "r"})
        with self.assertRaises(TeamError):
            tools.call_tool(service, "nobody", "list_team", {})
        self.assertNotIn("assign_task", [t["name"] for t in tools.tools_for(service, member)])
        self.assertIn("deliver", [t["name"] for t in tools.tools_for(service, team.leadId)])
        chief = await gateway.create_agent(AgentRecord(id="", name="Chief", role="chief"))
        self.assertEqual([t["name"] for t in tools.tools_for(service, chief.id)], ["propose_team"])
        made = tools.call_tool(
            service, chief.id, "propose_team", {"goal": "Plan the offsite and book it"}
        )
        self.assertIn(made["id"], service.proposals)

    async def test_a_quiet_team_is_nudged_then_stuck(self) -> None:
        hub = EventHub()
        gateway = SilentGateway(hub, delay=0)
        service = TeamService(gateway, hub)
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        await settle(service)
        self.assertEqual(team.status, "stuck")
        nudges = [m for m in service.messages if m.kind == "nudge"]
        self.assertEqual(len(nudges), 3)
        # Any progress brings it back.
        service.assign_task(team.leadId, team.people[1].name, "Do a thing")
        self.assertEqual(team.status, "working")

    async def test_mail_to_a_busy_agent_waits_for_its_turn_to_end(self) -> None:
        hub = EventHub()
        prompts: list[tuple[str, str]] = []
        running = 0
        overlap = False

        class Slow(SilentGateway):
            async def prompt(self, agent_id: str, text: str) -> None:
                nonlocal running, overlap
                running += 1
                overlap = overlap or running > 1
                prompts.append((agent_id, text))
                await asyncio.sleep(0.05)
                running -= 1

        service = TeamService(Slow(hub, delay=0), hub)
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        await asyncio.sleep(0.01)  # the Lead is now in its first turn
        member = team.people[1]
        service.message_teammate(member.id, team.people[0].name, "first")
        service.message_teammate(member.id, team.people[0].name, "second")
        await asyncio.sleep(0.12)
        to_lead = [t for a, t in prompts if a == team.leadId]
        self.assertFalse(overlap)
        self.assertIn("The goal for your team", to_lead[0])
        self.assertIn("first", to_lead[1])
        self.assertIn("second", to_lead[1])  # both waited and arrived together
        await service.dismiss(team.id)

    async def test_the_lead_is_told_when_the_user_talks_to_a_member(self) -> None:
        service, _, events = make()
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        await settle(service)
        member = team.people[1]
        note = service.notify_direct_message(member.id, "Use the blue palette")
        self.assertEqual((note.toId, note.kind), (team.leadId, "direct_notice"))
        self.assertIn(member.name, note.text)
        self.assertIn("blue palette", note.text)
        self.assertIsNone(service.notify_direct_message(team.leadId, "hello"))
        self.assertIsNone(service.notify_direct_message("someone-else", "hello"))
        shown = [
            e["message"]
            for e in events
            if e["type"] == "team.message" and e["message"]["kind"] == "direct_notice"
        ]
        self.assertEqual(len(shown), 1)
        await settle(service)

    async def test_edit_reject_keep_and_follow_up(self) -> None:
        service, _, _ = make()
        p = service.propose(ProposalDraft(goal=GOAL))
        edited = service.edit_proposal(p.id, ProposalEdit(name="Rivals"))
        self.assertEqual(edited.name, "Rivals")
        bad = service.edit_proposal(
            p.id, ProposalEdit(members=[ProposedMember(name="Solo", role="lead")])
        )
        with self.assertRaises(TeamError):
            await service.approve(bad.id)
        service.reject(p.id)
        self.assertEqual(service.proposals, {})
        team = await service.approve(service.propose(ProposalDraft(goal=GOAL)).id)
        with self.assertRaises(TeamError):
            service.keep(team.id)
        await settle(service)
        service.keep(team.id)
        self.assertEqual(team.status, "kept")
        first = {t.id for t in service.tasks_of(team)}
        service.add_goal(team.id, "Now compare pricing and summarize it")
        await settle(service)
        self.assertEqual((team.status, team.round), ("delivered", 2))
        self.assertFalse(first & {t.id for t in service.tasks_of(team)})


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class McpServerTest(unittest.TestCase):
    """The stdio MCP server against a real backend over HTTP."""

    @classmethod
    def setUpClass(cls) -> None:
        app = FastAPI()

        def require_token(authorization: str = Header(default="")) -> None:
            if authorization != "Bearer secret":
                raise HTTPException(401, "invalid token")

        os.environ["POLLY_FAKE_DELAY"] = "0"
        hub = EventHub()
        gateway = FakeAgentGateway(hub)
        cls.service = wiring.install(app, require_token, gateway=gateway, hub=hub)
        svc = cls.service
        gateway.tools = lambda agent_id, name, args: tools.call_tool(svc, agent_id, name, args)
        cls.port = free_port()
        cls.server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=cls.port, log_level="warning")
        )
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        while not cls.server.started:
            time.sleep(0.02)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.should_exit = True
        cls.thread.join(timeout=5)

    def rpc(
        self, proc: subprocess.Popen, method: str, params: dict | None = None, msg_id: int = 1
    ) -> dict:
        proc.stdin.write(
            json.dumps({"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params or {}})
            + "\n"
        )
        proc.stdin.flush()
        return json.loads(proc.stdout.readline())

    def test_tools_over_stdio(self) -> None:
        async def setup() -> tuple[str, str]:
            team = await self.service.approve(self.service.propose(ProposalDraft(goal=GOAL)).id)
            return team.leadId, team.people[1].name

        lead, member = self._on_server(setup)
        config = wiring.mcp_config(lead, "secret", f"http://127.0.0.1:{self.port}")
        env = {**os.environ, **{e["name"]: e["value"] for e in config["env"]}}
        proc = subprocess.Popen(
            [config["command"], *config["args"]],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            env=env,
        )
        try:
            init = self.rpc(
                proc,
                "initialize",
                {
                    "protocolVersion": "2025-06-18",
                    "capabilities": {},
                    "clientInfo": {"name": "t", "version": "0"},
                },
            )
            self.assertEqual(init["result"]["serverInfo"]["name"], "polly-team")
            self.assertIn("tools", init["result"]["capabilities"])
            proc.stdin.write(
                json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n"
            )
            listed = self.rpc(proc, "tools/list", msg_id=2)["result"]["tools"]
            names = [t["name"] for t in listed]
            self.assertIn("assign_task", names)
            self.assertNotIn("propose_team", names)
            self.assertTrue(all(t["inputSchema"]["type"] == "object" for t in listed))
            board = self.rpc(proc, "tools/call", {"name": "list_team", "arguments": {}}, 3)[
                "result"
            ]
            self.assertFalse(board["isError"])
            self.assertEqual(json.loads(board["content"][0]["text"])["you"]["id"], lead)
            sent = self.rpc(
                proc,
                "tools/call",
                {"name": "message_teammate", "arguments": {"to": member, "text": "Over MCP"}},
                4,
            )["result"]
            self.assertFalse(sent["isError"])
            self.assertEqual(json.loads(sent["content"][0]["text"])["text"], "Over MCP")
            refused = self.rpc(
                proc,
                "tools/call",
                {"name": "message_teammate", "arguments": {"to": "Nobody", "text": "x"}},
                6,
            )["result"]
            self.assertTrue(refused["isError"])
            self.assertIn("Nobody", refused["content"][0]["text"])
            self.assertIn("error", self.rpc(proc, "nope", msg_id=5))
        finally:
            proc.stdin.close()
            proc.stdout.close()
            proc.wait(timeout=5)

    def _on_server(self, make_coro):
        """Runs a coroutine on the server's event loop (the service's tasks live there)."""
        done: dict = {}
        ready = threading.Event()

        async def run() -> None:
            try:
                done["value"] = await make_coro()
            except Exception as e:  # noqa: BLE001
                done["error"] = e
            ready.set()

        # Any request handler runs on the loop; so does a callback scheduled from a route.
        import urllib.request

        loop_holder: dict = {}

        @self.server.config.app.get("/_loop")
        async def grab() -> dict:
            loop_holder["loop"] = asyncio.get_running_loop()
            return {}

        urllib.request.urlopen(f"http://127.0.0.1:{self.port}/_loop").read()
        asyncio.run_coroutine_threadsafe(run(), loop_holder["loop"])
        ready.wait(10)
        if "error" in done:
            raise done["error"]
        return done["value"]


if __name__ == "__main__":
    unittest.main()
