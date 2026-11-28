"""Opt-in probe of a voice call against the real live model (spec voice-mode, tasks 1 and 6.2).

Runs `call.VoiceCall` exactly as the `/voice` socket does, with the voice settings of this Mac
(Settings > Voice), spoken lines made with macOS `say`, and a stand-in agent that answers after a
delay, so no agent harness runs. Never part of pytest.

    cd backend
    POLLY_VOICE_PROBE=1 uv run python scripts/voice_probe.py --case all
    POLLY_VOICE_PROBE=1 uv run python scripts/voice_probe.py --case talk --eos high

Cases:
- talk:  ask for work, talk while it runs, hear the result 15 s later (news as a backend turn).
- ask:   the agent asks for an approval; it is read out; "Yes, allow it once" answers it.
- renew: the line is renewed mid-call (a forced "going away"); "What have you done so far?" after.
"""

import argparse
import asyncio
import contextlib
import os
import random
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

if os.environ.get("POLLY_VOICE_PROBE") != "1":
    sys.exit("Set POLLY_VOICE_PROBE=1 to run the probe (it talks to the real live model).")

BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND / "src"))
for line in (BACKEND / ".env").read_text().splitlines() if (BACKEND / ".env").exists() else []:
    key, _, value = line.partition("=")
    if key.strip() == "GOOGLE_APPLICATION_CREDENTIALS" and value.strip():
        os.environ.setdefault("GOOGLE_APPLICATION_CREDENTIALS", value.strip().strip('"'))

from polly_backend.chief import settings_store, voice
from polly_backend.chief.call import VoiceCall
from polly_backend.chief.contract import Agent, Approval, ApprovalOption, Desk, Message

FRAME = 320 * 2  # 20 ms of 16 kHz PCM16
LINES = {
    "request": "Hey, ask the team to research three competitors for our pricing page and put a summary on the board.",
    "smalltalk": "Quick question while they work, can you hear me okay?",
    "allow": "Yes, allow it once.",
    "status": "What have you done so far?",
}
REPLY = (
    "I compared Linear, Notion and Asana. All three charge per seat, Notion is the cheapest for small "
    "teams, and the summary is on the team board."
)


# --- a stand-in agent ----------------------------------------------------------------------------


class ProbeAgents:
    """The bits of the agent service a call uses, with one scripted agent (the Chief)."""

    def __init__(self, case: str) -> None:
        self.case = case
        self.agent = Agent(id="chief", name="Chief", role="chief", desk=Desk(level=0, index=0))
        self.messages: list[Message] = []
        self.approvals: dict[str, Approval] = {}
        self.waiting: dict[str, asyncio.Future[str]] = {}
        self.queues: set[asyncio.Queue[dict]] = set()
        self.sent: list[tuple[str, str]] = []
        self.answers: list[tuple[str, str, str | None]] = []
        self.turn: asyncio.Task[None] | None = None

    def subscribe(self):
        q: asyncio.Queue[dict] = asyncio.Queue()
        self.queues.add(q)
        return q, lambda: self.queues.discard(q)

    def emit(self, event: dict) -> None:
        for q in list(self.queues):
            q.put_nowait(event)

    def get_agent(self, agent_id: str) -> Agent | None:
        return self.agent if agent_id == self.agent.id else None

    def history(self, agent_id: str) -> list[Message]:
        return list(self.messages)

    def pending_approvals(self) -> list[Approval]:
        return list(self.approvals.values())

    def current_step(self, agent_id: str) -> str:
        return "Comparing pricing pages" if self.agent.state == "working" else ""

    def _state(self, state: str, task: str = "") -> None:
        self.agent = self.agent.model_copy(update={"state": state, "currentTask": task})
        self.emit({"type": "agent.updated", "agent": self.agent.model_dump()})

    async def send_message(self, agent_id: str, text: str, files=None, via: str = "") -> Message:
        self.sent.append((via, text))
        m = Message(id=uuid.uuid4().hex, agentId=agent_id, role="user", text=text)
        self.messages.append(m)
        self.turn = asyncio.create_task(self._work(text))
        return m

    async def _work(self, text: str) -> None:
        self._state("working", text[:80])
        if self.case == "ask":
            await asyncio.sleep(6)
            await self._ask()
            await asyncio.sleep(4)
        else:
            await asyncio.sleep(15 if self.case == "talk" else 5)
        m = Message(id=uuid.uuid4().hex, agentId="chief", role="agent", text=REPLY)
        self.messages.append(m)
        self.emit({"type": "agent.message", "agentId": "chief", "role": "agent", "delta": REPLY, "done": True})
        self._state("idle")

    async def _ask(self) -> None:
        approval = Approval(
            id="ask-" + uuid.uuid4().hex[:6],
            agentId="chief",
            title="Open the pricing pages of Linear, Notion and Asana?",
            options=[
                ApprovalOption(id="allow-once", label="Allow once", kind="allow"),
                ApprovalOption(id="allow-task", label="Allow for this task", kind="allow"),
                ApprovalOption(id="deny", label="Don't allow", kind="deny"),
            ],
        )
        future: asyncio.Future[str] = asyncio.get_running_loop().create_future()
        self.approvals[approval.id] = approval
        self.waiting[approval.id] = future
        self._state("needs_you")
        self.emit({"type": "approval.requested", "approval": approval.model_dump()})
        try:
            await asyncio.wait_for(future, 60)
        except TimeoutError:
            pass
        self.approvals.pop(approval.id, None)
        self._state("working")

    async def cancel(self, agent_id: str) -> None:
        if self.turn:
            self.turn.cancel()
        self._state("idle")

    def resolve_approval(self, approval_id: str, decision: str, text: str | None = None, by: str | None = None) -> bool:
        future = self.waiting.pop(approval_id, None)
        if future is None or future.done():
            return False
        self.answers.append((approval_id, decision, by))
        future.set_result(decision)
        self.emit({"type": "approval.resolved", "approvalId": approval_id, "decision": decision, "by": by})
        return True


# --- the probe ----------------------------------------------------------------------------------


class Probe:
    def __init__(self, case: str, audio: dict[str, bytes]) -> None:
        self.case = case
        self.audio = audio
        self.t0 = time.monotonic()
        self.log: list[str] = []
        self.speech: list[bytes] = []
        self.spoken_end: dict[str, float] = {}
        self.tool_at: dict[str, list[float]] = {}
        self.tool_args: list[tuple[str, dict]] = []
        self.news_at: list[float] = []
        self.voice_first_audio_after: list[float] = []
        self.said: list[tuple[float, str]] = []
        self.ready_at: float | None = None
        self.renewed_at: float | None = None
        self.force_away = asyncio.Event()
        self.audio_on = False
        self.done = asyncio.Event()

    def now(self) -> float:
        return time.monotonic() - self.t0

    def note(self, text: str) -> None:
        line = f"{self.now():6.1f}s  {text}"
        self.log.append(line)
        print(line, flush=True)

    def speak(self, name: str) -> None:
        pcm = self.audio[name]
        self.note(f">> boss says ({name}): {LINES[name]!r}")
        frames = [pcm[i : i + FRAME] for i in range(0, len(pcm), FRAME)]
        self.speech.extend(frames)
        self.spoken_end[name] = self.now() + len(frames) * 0.02

    async def mic(self) -> AsyncIterator[bytes]:
        noise = random.Random(7)
        next_at = time.monotonic()
        while not self.done.is_set():
            if self.speech:
                frame = self.speech.pop(0)
            else:
                # A quiet room, not digital silence.
                frame = b"".join(struct.pack("<h", noise.randint(-40, 40)) for _ in range(FRAME // 2))
            yield frame
            next_at += 0.02
            await asyncio.sleep(max(0.0, next_at - time.monotonic()))

    async def send_json(self, frame: dict) -> None:
        kind = frame.get("type")
        if kind == "voice.ready":
            self.ready_at = self.now()
            self.note("<< ready")
        elif kind == "voice.caption" and frame.get("final"):
            who = "boss" if frame["role"] == "you" else "VOICE"
            self.note(f"<< {who}: {frame['text']!r}")
            if frame["role"] == "agent":
                self.said.append((self.now(), frame["text"]))
        elif kind in ("voice.work", "voice.ask", "voice.error", "voice.files.sent"):
            self.note(f"<< {kind} {({k: v for k, v in frame.items() if k != 'type'})}")

    async def send_bytes(self, data: bytes) -> None:
        if not self.audio_on:
            self.audio_on = True
            self.voice_first_audio_after.append(self.now())

    def watch(self, call: VoiceCall) -> None:
        handle = call.tools.handle

        async def traced(name: str, args: dict) -> dict:
            self.tool_at.setdefault(name, []).append(self.now())
            self.tool_args.append((name, args))
            self.note(f"<< TOOL {name} {args}")
            result = await handle(name, args)
            self.note(f"   -> {result}")
            return result

        call.tools.handle = traced  # type: ignore[method-assign]
        turn_complete = call.turns.turn_complete

        def done_turn() -> None:
            self.audio_on = False
            turn_complete()

        call.turns.turn_complete = done_turn  # type: ignore[method-assign]

    def connect(self, real):
        probe = self

        @contextlib.asynccontextmanager
        async def opener(system: str, declarations: list[dict], handle: str | None):
            if handle:
                probe.note(f".. renewing the line with a resumption handle ({len(handle)} chars)")
            async with real(system, declarations, handle) as live:
                if handle:
                    probe.renewed_at = probe.now()
                yield _Traced(live, probe)

        return opener


class _Traced:
    """The live session, with news timed and a forced "going away"."""

    def __init__(self, live: Any, probe: Probe) -> None:
        self.live = live
        self.probe = probe

    def __getattr__(self, name: str) -> Any:
        return getattr(self.live, name)

    async def send_news(self, text: str) -> None:
        self.probe.news_at.append(self.probe.now())
        self.probe.audio_on = False
        self.probe.note(f">> NEWS {text[:160]!r}")
        await self.live.send_news(text)

    async def events(self) -> AsyncIterator[dict]:
        merged: asyncio.Queue[dict | None] = asyncio.Queue()

        async def pump() -> None:
            async for event in self.live.events():
                await merged.put(event)
            await merged.put(None)

        async def away() -> None:
            await self.probe.force_away.wait()
            self.probe.force_away.clear()
            await merged.put({"go_away": 0})

        tasks = [asyncio.create_task(pump()), asyncio.create_task(away())]
        try:
            while (event := await merged.get()) is not None:
                yield event
                if "go_away" in event:
                    return
        finally:
            for task in tasks:
                task.cancel()


def make_audio(folder: Path) -> dict[str, bytes]:
    if not shutil.which("say") or not shutil.which("ffmpeg"):
        sys.exit("The probe needs macOS `say` and ffmpeg.")
    out: dict[str, bytes] = {}
    for name, text in LINES.items():
        aiff, pcm = folder / f"{name}.aiff", folder / f"{name}.pcm"
        subprocess.run(["say", "-v", "Samantha", "-o", str(aiff), text], check=True)
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-i", str(aiff), "-ac", "1", "-ar", "16000", "-f", "s16le", str(pcm)],
            check=True,
        )
        out[name] = pcm.read_bytes()
    return out


async def wait_for(check, limit: float, step: float = 0.1) -> bool:
    end = time.monotonic() + limit
    while time.monotonic() < end:
        if check():
            return True
        await asyncio.sleep(step)
    return False


async def run_case(case: str, audio: dict[str, bytes]) -> dict:
    agents = ProbeAgents(case)
    probe = Probe(case, audio)
    settings = settings_store.voice_settings()
    sensitivity, _silence = voice.turn_settings()
    probe.note(f"case {case}: {settings.provider} {settings.model}, end of speech {sensitivity or 'default'}")
    call = VoiceCall(agents, agents.agent, probe.connect(voice.call_connect), probe.send_json, probe.send_bytes)
    probe.watch(call)
    running = asyncio.create_task(call.run(probe.mic()))
    result: dict[str, Any] = {"case": case}
    try:
        await wait_for(lambda: probe.ready_at is not None, 120)
        result["connect_s"] = probe.ready_at
        await asyncio.sleep(1.0)
        probe.speak("request")
        await wait_for(lambda: "tell_agent" in probe.tool_at, 40)
        if "tell_agent" in probe.tool_at:
            result["handoff_s"] = round(probe.tool_at["tell_agent"][0] - probe.spoken_end["request"], 1)
        if case == "talk":
            await asyncio.sleep(3)
            heard = len(probe.voice_first_audio_after)
            probe.speak("smalltalk")
            await wait_for(lambda: len(probe.voice_first_audio_after) > heard and probe.now() > probe.spoken_end["smalltalk"], 25)
            later = [t for t in probe.voice_first_audio_after if t > probe.spoken_end["smalltalk"]]
            result["smalltalk_answer_s"] = round(later[0] - probe.spoken_end["smalltalk"], 1) if later else None
            await wait_for(lambda: bool(probe.news_at), 40)
            await asyncio.sleep(10)
            told = [t for t in probe.said if probe.news_at and t[0] > probe.news_at[0]]
            result["result_told"] = told[0][1] if told else None
            result["news_to_voice_s"] = (
                round(next((t for t in probe.voice_first_audio_after if t > probe.news_at[0]), 0) - probe.news_at[0], 1)
                if probe.news_at
                else None
            )
        elif case == "ask":
            await wait_for(lambda: bool(probe.news_at), 30)
            await wait_for(lambda: any(t > probe.news_at[0] for t, _ in probe.said) if probe.news_at else False, 25)
            await asyncio.sleep(1.5)
            told = [s for t, s in probe.said if probe.news_at and t > probe.news_at[0]]
            result["ask_told"] = told[0] if told else None
            probe.speak("allow")
            await wait_for(lambda: bool(agents.answers), 25)
            result["answered"] = agents.answers[0] if agents.answers else None
            await wait_for(lambda: len(probe.news_at) >= 2, 30)
            await asyncio.sleep(8)
            told = [s for t, s in probe.said if len(probe.news_at) >= 2 and t > probe.news_at[1]]
            result["result_told"] = told[0] if told else None
        elif case == "renew":
            await wait_for(lambda: bool(probe.news_at), 30)
            await asyncio.sleep(8)
            probe.note(".. forcing the line to renew")
            asked = probe.now()
            probe.force_away.set()
            await wait_for(lambda: probe.renewed_at is not None, 30)
            result["renew_s"] = round(probe.renewed_at - asked, 1) if probe.renewed_at else None
            await asyncio.sleep(2)
            probe.speak("status")
            await wait_for(lambda: "check_work" in probe.tool_at or len(agents.sent) > 1, 25)
            result["status_used_check_work"] = "check_work" in probe.tool_at
            result["status_started_new_work"] = len(agents.sent) > 1
            await asyncio.sleep(8)
            told = [s for t, s in probe.said if t > probe.spoken_end["status"]]
            result["status_told"] = told[0] if told else None
        result["passed_on_via_voice"] = bool(agents.sent) and agents.sent[0][0] == "voice"
    finally:
        probe.done.set()
        running.cancel()
        with contextlib.suppress(BaseException):
            await running
    return result


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--case", default="all", choices=["all", "talk", "ask", "renew"])
    parser.add_argument("--eos", choices=["high", "low"], help="end-of-speech sensitivity for this run")
    args = parser.parse_args()
    if args.eos:
        os.environ["POLLY_VOICE_EOS_SENSITIVITY"] = args.eos
    if not settings_store.voice_settings().ready:
        sys.exit(settings_store.not_ready_message())
    began = time.monotonic()
    from google import genai  # noqa: F401  (timed: the warm-up's job in the app)

    print(f"live SDK import: {time.monotonic() - began:.1f} s", flush=True)
    with tempfile.TemporaryDirectory() as folder:
        audio = make_audio(Path(folder))
    cases = ["talk", "ask", "renew"] if args.case == "all" else [args.case]
    results = []
    for case in cases:
        results.append(await run_case(case, audio))
        print(flush=True)
    print("\nRESULTS")
    for r in results:
        print(r)


if __name__ == "__main__":
    asyncio.run(main())
