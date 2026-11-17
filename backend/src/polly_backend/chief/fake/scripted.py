"""Scripted responders for the fake store: enough behaviour to exercise the tablet without a
real agent. Delete with the rest of this package at merge."""

import asyncio
import re

from .. import mcp_server
from ..contract import AgentCreate, Desk
from .store import FakeAgentStore, Turn

# The demo roster of the web office (`interior/roster.ts`), so cards match the people on the floor.
DEMO = [
    ("agent-ava", "Ava", "kiro", "Answers support tickets."),
    ("agent-ben", "Ben", "claude-code", "Second-line support."),
    ("agent-cleo", "Cleo", "codex", "Writes marketing copy."),
    ("agent-dev", "Dev", "kiro", "Researches competitors."),
    ("agent-eli", "Eli", "gemini", "Designs landing pages."),
    ("agent-fay", "Fay", "opencode", "Triages the inbox."),
    ("agent-gus", "Gus", "claude-code", "Runs campaigns."),
    ("agent-hal", "Hal", "goose", "Reads papers and summarises them."),
]


async def member(turn: Turn) -> None:
    """Any ordinary agent: acknowledges, pretends to work, and asks when the text calls for it."""
    text = turn.text.lower()
    turn.activity("Reading the brief")
    await asyncio.sleep(0.4)
    if re.search(r"\b(deploy|delete|send|publish|pay)\b", text):
        decision = await turn.ask("Go ahead with this?", turn.text[:200])
        if decision.decision != "allow":
            await turn.say("Understood, I will not do that.")
            return
    if "which" in text or "ask me" in text:
        answer = await turn.ask("Which option should I use?", turn.text[:200], kind="question")
        await turn.say(f"Thanks, going with: {answer.text or 'your call'}.")
        return
    turn.activity("Working on it")
    await asyncio.sleep(0.6)
    await turn.say(f"On it. I will report back here when this is done: {turn.text.strip()[:160]}")


_ROLE = re.compile(r"\bhire\b(?: me)?(?: an?| the)?\s+([a-z][a-z -]{2,40})", re.IGNORECASE)
_LET_GO = re.compile(r"\b(?:remove|fire|let go of|let go)\s+([A-Za-z]+)", re.IGNORECASE)
_NAMES = ["Rhea", "Milo", "Nora", "Theo", "Iris", "Omar", "Lena", "Kai"]


async def chief(turn: Turn) -> None:
    """The Chief with no harness installed: understands "hire a ..." and "who works here",
    using the same tools the real one is given."""
    text = turn.text
    match = _ROLE.search(text)
    if match:
        role = match.group(1).strip(" .!?")
        turn.activity(f"Hiring a {role}")
        taken = {a["name"] for a in await asyncio.to_thread(mcp_server.list_agents)}
        name = next((n for n in _NAMES if n not in taken), f"Agent {len(taken) + 1}")
        result = await asyncio.to_thread(
            mcp_server.hire_agent, name, f"You are the team's {role}. Do that job well."
        )
        hired = result["hired"]
        await turn.say(
            f"Done. {hired['name']} is your new {role} and has a desk. Brief them any time."
        )
        return
    gone = _LET_GO.search(text)
    if gone:
        staff = await asyncio.to_thread(mcp_server.list_agents)
        who = next((a for a in staff if a["name"].lower() == gone.group(1).lower()), None)
        if who is None or who["role"] == "chief":
            await turn.say(f"Nobody called {gone.group(1)} works here.")
            return
        # Letting someone go always asks the boss first, as it does for the real Chief.
        decision = await turn.ask(f"Let {who['name']} go?", "They leave the office for good.")
        if decision.decision != "allow":
            await turn.say(f"Okay, {who['name']} stays.")
            return
        await asyncio.to_thread(mcp_server.remove_agent, who["id"])
        await turn.say(f"{who['name']} has left.")
        return
    if re.search(r"\bwho\b|\bstaff\b|\bteam\b", text, re.IGNORECASE):
        staff = await asyncio.to_thread(mcp_server.list_agents)
        names = ", ".join(a["name"] for a in staff if a["role"] != "chief") or "nobody yet"
        await turn.say(f"On staff right now: {names}.")
        return
    await turn.say(
        "No agent CLI is installed on this Mac, so I am running on a script. "
        'I can still hire for you: try "hire me a researcher".'
    )


def seed_demo(store: FakeAgentStore) -> None:
    """The demo staff, with one approval and one question already waiting."""
    for n, (agent_id, name, harness, job) in enumerate(DEMO):
        store.create_agent(
            AgentCreate(name=name, harness=harness, instructions=job, desk=Desk(level=1, index=n)),
            agent_id=agent_id,
        )

    async def waiting(turn: Turn) -> None:
        if turn.agent_id == "agent-ava":
            decision = await turn.ask(
                "Send the refund email to 3 customers?",
                "Orders 1042, 1057 and 1063. Total refund: $148.20.",
            )
            done = decision.decision == "allow"
            await turn.say("Refund emails sent." if done else "Okay, holding the refunds.")
        else:
            answer = await turn.ask(
                "Which competitors should the report cover?",
                "I have five candidates; I can cover three in depth.",
                kind="question",
            )
            await turn.say(f"Got it, covering: {answer.text or 'my top three'}.")

    async def start() -> None:
        for agent_id, text in (
            ("agent-ava", "Process this morning's refund queue"),
            ("agent-dev", "Write the competitor report"),
        ):
            store.set_responder(agent_id, waiting)
            await store.send_message(agent_id, text)
            # One scripted turn, then back to the ordinary responder.
            task = store._turns[agent_id]
            task.add_done_callback(lambda _t, a=agent_id: store._responders.pop(a, None))

    store._seed_task = asyncio.ensure_future(start())
