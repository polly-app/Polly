"""The call's four tools and the voice's system instruction (voice-mode design, "Tools").

- `tell_agent` passes the boss's words on and returns as soon as the agent has them; what the agent
  says back comes later as news (`watcher`).
- `check_work` reads the work without starting anything.
- `answer` answers an ask of the agent on the call (or, for the Chief, of an agent it handed work
  to in this call), only with an option the agent offered.
- `stop_work` stops the agent's current turn.

Handlers return small dicts for the live model. Nothing here is ever given the agent's own tools,
keys or the Google key.
"""

from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING, Any

from ..contract import Agent

if TYPE_CHECKING:
    from .memory import CallMemory

TELL = "tell_agent"
CHECK = "check_work"
ANSWER = "answer"
STOP = "stop_work"

# How much of a reply the voice gets to summarise.
REPLY_LIMIT = 900


def shorten(text: str, limit: int = REPLY_LIMIT) -> tuple[str, bool]:
    """The start of `text` on one line, cut at a word, and whether anything was cut."""
    flat = " ".join(text.split())
    if len(flat) <= limit:
        return flat, False
    return flat[:limit].rsplit(" ", 1)[0] + " ...", True


def system_instruction(agent: Agent) -> str:
    name = agent.name
    who = f"{name}, the Chief of Staff" if agent.role == "chief" else f"{name}, one of the agents"
    hand_offs = (
        " The Chief often hands work to other agents and teams; you will hear about that as news too."
        if agent.role == "chief"
        else ""
    )
    return (
        f"You are the voice between the boss and {who}, in Polly, a virtual office of AI agents. "
        f"You are not {name} and you never do the work yourself: {name} does it.{hand_offs}\n"
        "\n"
        "Tools:\n"
        f"- {TELL}: pass on what the boss wants done, worded faithfully and completely. Say a few "
        f'words first, like "Passing that to {name}." When you were told the boss attached files, '
        "set files to true so they go with it.\n"
        f'- {CHECK}: for "what have you done?", "where are we?", "is it done?" and the like. It '
        f"reads the work without starting anything. Call it first and answer from what it returns. "
        f"Never use {TELL} for a status question.\n"
        f"- {ANSWER}: answers an ask that {name} or someone it handed work to is waiting on. Use only "
        "an ask id and an option id you were given, and only when the boss clearly chose that option. "
        'Say the choice back in a few words first, like "Allowing it once." If the boss\'s words fit '
        "no option, or more than one, ask again. Never choose for the boss.\n"
        f"- {STOP}: stops {name}'s current work. Ask \"Stop {name}'s work?\" first and call it only "
        "after the boss says yes.\n"
        "\n"
        "Text in <news> tags comes from Polly, not from the boss: it is how the work is going. Tell "
        "the boss in one or two plain spoken sentences, then stop. Do not answer it as if the boss "
        "said it and do not thank anyone for it. For an ask, say the question, the options in short "
        "and the suggested one if there is one, then wait for the boss.\n"
        "Text in <call-memory> tags reminds you of this call after the line was renewed. Do not speak "
        "about it.\n"
        "\n"
        "- While work runs, stay quiet unless the boss talks to you. No progress chatter.\n"
        '- Small talk and "can you hear me" you answer yourself, briefly.\n'
        "- Never read out long text, lists, code, links or file contents: they are in the chat. Say "
        "where.\n"
        "- Speak the language the boss speaks."
    )


def declarations(agent: Agent) -> list[dict]:
    name = agent.name
    return [
        {
            "name": TELL,
            "description": f"Pass what the boss wants done to {name}. Returns as soon as {name} has it.",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "instruction": {
                        "type": "STRING",
                        "description": "What the boss wants, as a complete instruction.",
                    },
                    "files": {
                        "type": "BOOLEAN",
                        "description": "True to send the files the boss attached during this call.",
                    },
                },
                "required": ["instruction"],
            },
        },
        {
            "name": CHECK,
            "description": (
                f"Read how {name}'s work is going: state, current step, last reply, open asks and "
                "who it handed work to. Starts nothing."
            ),
        },
        {
            "name": ANSWER,
            "description": "Answer an ask the boss chose an option for (or a question, with text).",
            "parameters": {
                "type": "OBJECT",
                "properties": {
                    "ask_id": {"type": "STRING", "description": "The ask's id, from the news."},
                    "option_id": {"type": "STRING", "description": "The chosen option's id."},
                    "text": {
                        "type": "STRING",
                        "description": "The answer, for a question without options.",
                    },
                },
                "required": ["ask_id"],
            },
        },
        {"name": STOP, "description": f"Stop {name}'s current work, after the boss said yes."},
    ]


STATE_WORDS = {
    "idle": "free",
    "working": "working",
    "needs_you": "waiting for the boss",
    "stuck": "stuck",
    "offline": "offline",
}


class CallTools:
    """The tools' handlers for one call. `followed()` is the set of agent ids whose asks may be
    answered (the agent on the call, and the Chief's hand-offs in this call); `take_files()` gives
    and clears the files attached during the call; `emit` sends a frame to the page."""

    def __init__(
        self,
        service: Any,
        agent: Agent,
        memory: "CallMemory",
        followed: Callable[[], set[str]],
        take_files: Callable[[], list[str]],
        emit: Callable[[dict], Awaitable[None]],
    ) -> None:
        self.service = service
        self.agent = agent
        self.memory = memory
        self.followed = followed
        self.take_files = take_files
        self.emit = emit

    async def handle(self, name: str, args: dict) -> dict:
        if name == TELL:
            return await self.tell(str(args.get("instruction") or ""), bool(args.get("files")))
        if name == CHECK:
            return self.check()
        if name == ANSWER:
            return self.answer(
                str(args.get("ask_id") or args.get("approval_id") or ""),
                str(args.get("option_id") or ""),
                str(args.get("text") or ""),
            )
        if name == STOP:
            return await self.stop()
        return {"error": "unknown tool"}

    async def tell(self, instruction: str, with_files: bool) -> dict:
        instruction = instruction.strip()
        if not instruction:
            return {"error": "empty instruction"}
        files = self.take_files() if with_files else []
        busy = (self.service.get_agent(self.agent.id) or self.agent).state == "working"
        await self.service.send_message(self.agent.id, instruction, files or None, via="voice")
        self.memory.asked(instruction)
        await self.emit({"type": "voice.instruction", "text": instruction})
        if files:
            await self.emit({"type": "voice.files.sent", "ids": files})
        name = self.agent.name
        after = f" It starts once {name} finishes the current work." if busy else ""
        return {
            "received": True,
            "note": (
                f"{name} has it.{after} If you have not said so yet, tell the boss in a few words that "
                f"it is with {name}. Then say nothing more about it: news will come when there is any."
            ),
        }

    def check(self) -> dict:
        agent = self.service.get_agent(self.agent.id) or self.agent
        state = STATE_WORDS.get(agent.state, agent.state)
        step_of = getattr(self.service, "current_step", None)
        step = step_of(agent.id) if step_of else ""
        replies = [
            m for m in self.service.history(agent.id) if m.role == "agent" and m.text.strip()
        ]
        last, cut = shorten(replies[-1].text) if replies else ("", False)
        followed = self.followed()
        asks = [
            {"ask_id": a.id, "who": self._name(a.agentId), "question": a.title}
            for a in self.service.pending_approvals()
            if a.agentId in followed
        ]
        read: dict[str, Any] = {"state": state}
        if agent.state == "working" and agent.currentTask:
            read["working_on"] = agent.currentTask
        if step:
            read["step"] = step
        if last:
            read["last_reply"] = last + (" (cut; the full text is in the chat)" if cut else "")
        if asks:
            read["open_asks"] = asks
        handed = [
            {"who": self._name(agent_id), "state": STATE_WORDS.get(self._state(agent_id), "")}
            for agent_id in self.memory.handoffs
        ]
        if handed:
            read["handed_to"] = handed
        return read

    def answer(self, ask_id: str, option_id: str, text: str) -> dict:
        ask = next((a for a in self.service.pending_approvals() if a.id == ask_id), None)
        if ask is None:
            return {"error": "not-open", "note": "That ask is not open any more."}
        if ask.agentId not in self.followed():
            return {
                "error": "not-this-agent",
                "note": "That ask belongs to someone not on this call.",
            }
        if ask.kind == "question" and not ask.options:
            if not text.strip():
                return {"error": "no-answer", "note": "Ask the boss what to answer."}
            ok = self.service.resolve_approval(ask.id, "answer", text.strip(), by="voice")
            if ok:
                self.memory.answered(ask.title, text.strip())
            return {"ok": bool(ok)}
        option = next((o for o in ask.options if o.id == option_id), None)
        if option is None:
            return {
                "error": "no-such-option",
                "options": [{"option_id": o.id, "label": o.label} for o in ask.options],
            }
        ok = self.service.resolve_approval(ask.id, option.id, None, by="voice")
        if ok:
            self.memory.answered(ask.title, option.label)
        return {"ok": bool(ok), "chose": option.label}

    async def stop(self) -> dict:
        await self.service.cancel(self.agent.id)
        self.memory.stopped()
        return {"ok": True}

    def _name(self, agent_id: str) -> str:
        found = self.service.get_agent(agent_id)
        return found.name if found else "someone"

    def _state(self, agent_id: str) -> str:
        found = self.service.get_agent(agent_id)
        return found.state if found else ""
