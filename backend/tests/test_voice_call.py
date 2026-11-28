"""Voice mode (spec voice-mode): a call between the boss and an agent, on a scripted stand-in for
the live model and the fake agent store. No key, no network."""

import asyncio
import contextlib
import json
import time

import httpx
from conftest import AUTH, TOKEN
from fake_agent_store import FakeAgentStore, Turn

from polly_backend.chief.call import VoiceCall
from polly_backend.chief.call.memory import CallMemory
from polly_backend.chief.call.news import FINISHED, NEEDS_YOU, News, NewsQueue, Turns
from polly_backend.chief.call.tools import ANSWER, CHECK, STOP, TELL, system_instruction
from polly_backend.chief.contract import AgentCreate, ApprovalOption


class ScriptLive:
    """A live session the test drives: it records what it is sent and yields what is pushed."""

    def __init__(self, handle: str | None) -> None:
        self.handle = handle
        self.queue: asyncio.Queue[dict | None] = asyncio.Queue()
        self.audio = 0
        self.audio_end = 0
        self.news: list[str] = []
        self.notes: list[str] = []
        self.responses: list[tuple[str, dict]] = []

    async def send_audio(self, pcm: bytes) -> None:
        self.audio += len(pcm)

    async def send_audio_end(self) -> None:
        self.audio_end += 1

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        self.responses.append((name, response))

    async def send_news(self, text: str) -> None:
        # Like the live model: it tells the news, then its turn ends.
        self.news.append(text)
        self.push(audio=b"\0\0" * 10, output_text="(news told)")
        self.push(turn_complete=True)

    async def send_note(self, text: str) -> None:
        self.notes.append(text)

    def push(self, **event: object) -> None:
        self.queue.put_nowait(event)

    def tool(self, name: str, **args: object) -> None:
        self.push(tool_call={"id": f"c{time.monotonic_ns()}", "name": name, "args": args})

    async def events(self):
        while (event := await self.queue.get()) is not None:
            yield event
            if "go_away" in event:
                return


class Call:
    """One call under test: the agent store, the live sessions opened, the page's frames."""

    def __init__(self, store: FakeAgentStore, agent_id: str, fail_after: int | None = None) -> None:
        self.store = store
        self.agent = store.get_agent(agent_id)
        self.lives: list[ScriptLive] = []
        self.frames: list[dict] = []
        self.audio_out = 0
        self.page: asyncio.Queue[bytes | dict | None] = asyncio.Queue()
        self.fail_after = fail_after
        self.task: asyncio.Task[None] | None = None
        self.call: VoiceCall | None = None

    @contextlib.asynccontextmanager
    async def connect(self, system: str, declarations: list[dict], handle: str | None):
        if self.fail_after is not None and len(self.lives) >= self.fail_after:
            raise ConnectionError("no line")
        live = ScriptLive(handle)
        self.lives.append(live)
        yield live

    @property
    def live(self) -> ScriptLive:
        return self.lives[-1]

    async def incoming(self):
        while (item := await self.page.get()) is not None:
            yield item

    async def send_json(self, frame: dict) -> None:
        self.frames.append(frame)

    async def send_bytes(self, data: bytes) -> None:
        self.audio_out += len(data)

    async def start(self) -> "Call":
        self.call = VoiceCall(
            self.store,
            self.agent,
            self.connect,
            self.send_json,
            self.send_bytes,
            quiet=0.2,
            tick=0.02,
            reconnect_notice=0.2,
        )
        self.task = asyncio.create_task(self.call.run(self.incoming()))
        await until(lambda: any(f["type"] == "voice.ready" for f in self.frames))
        return self

    async def end(self) -> None:
        self.page.put_nowait(None)
        assert self.task is not None
        await asyncio.wait_for(self.task, 3)

    def of(self, kind: str) -> list[dict]:
        return [f for f in self.frames if f["type"] == kind]


async def until(check, limit: float = 3.0) -> None:
    end = time.monotonic() + limit
    while time.monotonic() < end:
        if check():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("timed out")


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 20))


def store_with(name: str = "Rhea", role: str = "member") -> tuple[FakeAgentStore, str]:
    store = FakeAgentStore()
    agent = store.create_agent(AgentCreate(name=name, role=role))
    return store, agent.id


# --- talking while the agent works -------------------------------------------------------------


def test_the_boss_talks_while_the_agent_works_and_hears_the_result() -> None:
    async def scenario():
        store, rhea = store_with()

        async def respond(turn: Turn) -> None:
            await asyncio.sleep(0.6)
            await turn.say("I found Linear, Notion and Asana. The summary is on the board.", delay=0)

        store.set_responder(rhea, respond)
        call = await Call(store, rhea).start()
        call.live.push(input_text="research three competitors")
        call.live.tool(TELL, instruction="Research three competitors for the pricing page.")
        await until(lambda: call.live.responses)
        name, response = call.live.responses[0]
        # Returned at once, with the message passed on as the boss's, marked as said.
        assert name == TELL and response["received"] is True
        assert store.sent == [
            {"agentId": rhea, "text": "Research three competitors for the pricing page.", "files": [], "via": "voice"}
        ]
        # Small talk while the agent works is answered by the voice.
        call.live.push(input_text="can you hear me")
        call.live.push(audio=b"\0\0" * 100, output_text="Yes, I can hear you.")
        call.live.push(turn_complete=True)
        await until(lambda: any(c["role"] == "agent" and c["final"] for c in call.of("voice.caption")))
        # The result is told when it comes, as news.
        await until(lambda: call.live.news, 4)
        assert call.live.news[0].startswith("<news>Rhea finished.")
        assert "Linear, Notion and Asana" in call.live.news[0]
        work = [f.get("line") for f in call.of("voice.work")]
        assert "working" in work and work[-1] is None
        await call.end()

    run(scenario())


def test_a_result_is_told_however_late_it_comes() -> None:
    async def scenario():
        store, rhea = store_with()

        async def respond(turn: Turn) -> None:
            await asyncio.sleep(2.5)
            await turn.say("Done at last.", delay=0)

        store.set_responder(rhea, respond)
        call = await Call(store, rhea).start()
        call.live.tool(TELL, instruction="Do the long thing.")
        await until(lambda: call.live.news, 6)
        assert "Done at last." in call.live.news[0]
        await call.end()

    run(scenario())


def test_news_waits_until_nobody_is_talking() -> None:
    now = [100.0]
    turns = Turns(clock=lambda: now[0], quiet=1.2, reply_wait=10.0)
    assert turns.idle()
    turns.heard()
    now[0] += 1.0
    assert not turns.idle()  # the boss spoke a second ago
    now[0] += 0.3
    assert turns.idle()
    turns.voice_audio()
    assert not turns.idle()  # the voice is speaking
    turns.turn_complete()
    turns.tools = 1
    assert not turns.idle()  # a tool is running
    turns.tools = 0
    turns.news_sent()
    assert not turns.idle()  # the voice has not answered the last news yet
    now[0] += 10.0
    assert turns.idle()


def test_news_for_one_agent_merges_and_an_answered_ask_is_dropped() -> None:
    queue = NewsQueue()
    queue.put(News(NEEDS_YOU, "a", "Rhea asks."))
    queue.put(News(FINISHED, "a", "Rhea finished."))
    assert [i.text for i in queue.items] == ["Rhea finished."]
    queue.put(News(FINISHED, "b", "Sam finished."))
    queue.put(News(NEEDS_YOU, "a", "Rhea asks again.", valid=lambda: False))
    assert len(queue) == 2
    assert queue.pop().text == "Sam finished."
    # Merged into one, and no longer valid when it is due.
    assert queue.pop() is None


# --- reading, answering, stopping ---------------------------------------------------------------


def test_a_status_question_reads_the_work_without_starting_any() -> None:
    async def scenario():
        store, rhea = store_with()
        release = asyncio.Event()

        async def respond(turn: Turn) -> None:
            turn.activity("Reading the pricing pages")
            await release.wait()
            await turn.say("All done.", delay=0)

        store.set_responder(rhea, respond)
        call = await Call(store, rhea).start()
        call.live.tool(TELL, instruction="Compare pricing.")
        await until(lambda: store.get_agent(rhea).state == "working")
        before = len(store.history(rhea))
        call.live.tool(CHECK)
        await until(lambda: len(call.live.responses) == 2)
        name, read = call.live.responses[1]
        assert name == CHECK and read["state"] == "working"
        assert read["working_on"] == "Reading the pricing pages"
        assert len(store.history(rhea)) == before and len(store.sent) == 1
        release.set()
        await call.end()

    run(scenario())


def test_an_ask_is_read_out_and_answered_by_voice() -> None:
    async def scenario():
        store, rhea = store_with()
        sam = store.create_agent(AgentCreate(name="Sam")).id
        decided: list[str] = []

        async def respond(turn: Turn) -> None:
            decision = await turn.ask(
                "Open three websites?",
                options=[
                    ApprovalOption(id="once", label="Allow once", kind="allow"),
                    ApprovalOption(id="task", label="Allow for this task", kind="allow"),
                    ApprovalOption(id="no", label="Don't allow", kind="deny"),
                ],
            )
            decided.append(decision.decision)
            await turn.say("Opened them.", delay=0)

        async def sam_asks(turn: Turn) -> None:
            await turn.ask("Sam's own question?")

        store.set_responder(rhea, respond)
        store.set_responder(sam, sam_asks)
        call = await Call(store, rhea).start()
        call.live.tool(TELL, instruction="Look at the competitors.")
        await until(lambda: call.live.news)
        ask = call.of("voice.ask")[-1]["ask"]
        assert ask["question"] == "Open three websites?" and [o["n"] for o in ask["options"]] == [1, 2, 3]
        assert f"ask_id {ask['approvalId']}" in call.live.news[0] and "option_id once" in call.live.news[0]
        # Another agent's ask, an option it did not offer, and an id not open are refused.
        await store.send_message(sam, "go")
        await until(lambda: len(store.pending_approvals()) == 2)
        other = next(a for a in store.pending_approvals() if a.agentId == sam)
        call.live.tool(ANSWER, ask_id=other.id, option_id="allow")
        call.live.tool(ANSWER, ask_id=ask["approvalId"], option_id="maybe")
        call.live.tool(ANSWER, ask_id="nope", option_id="once")
        await until(lambda: len(call.live.responses) == 4)
        assert [r[1].get("error") for r in call.live.responses[1:]] == ["not-this-agent", "no-such-option", "not-open"]
        # The boss's choice, by voice.
        call.live.tool(ANSWER, ask_id=ask["approvalId"], option_id="once")
        await until(lambda: decided == ["once"])
        assert call.live.responses[-1][1] == {"ok": True, "chose": "Allow once"}
        await until(lambda: call.of("voice.ask")[-1]["ask"] is None)
        await until(lambda: len(call.live.news) == 2)
        assert "Opened them." in call.live.news[1]
        await store.cancel(sam)
        await call.end()

    run(scenario())


def test_stop_work_cancels_the_turn() -> None:
    async def scenario():
        store, rhea = store_with()

        async def respond(turn: Turn) -> None:
            await asyncio.sleep(30)

        store.set_responder(rhea, respond)
        call = await Call(store, rhea).start()
        call.live.tool(TELL, instruction="Do something slow.")
        await until(lambda: store.get_agent(rhea).state == "working")
        call.live.tool(STOP)
        await until(lambda: store.get_agent(rhea).state == "idle")
        assert call.live.responses[-1] == (STOP, {"ok": True})
        await call.end()

    run(scenario())


def test_the_chief_s_hand_offs_are_followed() -> None:
    async def scenario():
        store, chief = store_with("Chief", "chief")
        rhea = store.create_agent(AgentCreate(name="Rhea")).id

        async def chief_turn(turn: Turn) -> None:
            await store.send_message(rhea, "Research the competitors.")
            await turn.say("Rhea is on it.", delay=0)

        async def rhea_turn(turn: Turn) -> None:
            await asyncio.sleep(0.4)
            await turn.say("The summary is on the board.", delay=0)

        store.set_responder(chief, chief_turn)
        store.set_responder(rhea, rhea_turn)
        call = await Call(store, chief).start()
        call.live.tool(TELL, instruction="Get competitor research done.")
        await until(lambda: len(call.live.news) >= 3, 5)
        joined = " | ".join(call.live.news)
        assert "Chief handed work to Rhea." in joined
        assert "Chief finished." in joined and "Rhea finished." in joined
        await call.end()

    run(scenario())


# --- the line, the mic, files and the record ----------------------------------------------------


def test_a_renewed_line_keeps_the_call_and_its_memory() -> None:
    async def scenario():
        store, rhea = store_with()
        call = await Call(store, rhea).start()
        call.live.tool(TELL, instruction="Write the launch note.")
        await until(lambda: call.live.responses)
        call.live.push(resume_handle="handle-1")
        call.live.push(go_away=5)
        await until(lambda: len(call.lives) == 2)
        renewed = call.live
        assert renewed.handle == "handle-1"
        await until(lambda: renewed.notes)
        assert renewed.notes[0].startswith("<call-memory>") and "Write the launch note." in renewed.notes[0]
        # Audio goes to the new line; the page never saw an error.
        call.page.put_nowait(b"\0\0" * 160)
        await until(lambda: renewed.audio == 320)
        assert not call.of("voice.error") and len(call.of("voice.ready")) == 1
        await call.end()

    run(scenario())


def test_a_line_that_cannot_be_renewed_ends_the_call() -> None:
    async def scenario():
        store, rhea = store_with()
        call = await Call(store, rhea, fail_after=1).start()
        call.live.push(go_away=0)
        await asyncio.wait_for(call.task, 8)
        assert call.of("voice.error")[-1]["code"] == "dropped"
        assert any(f.get("line") == "reconnecting" for f in call.of("voice.work"))

    run(scenario())


def test_mute_mic_ends_the_audio_stream_once_and_drops_frames() -> None:
    async def scenario():
        store, rhea = store_with()
        call = await Call(store, rhea).start()
        call.page.put_nowait(b"\0\0" * 10)
        await until(lambda: call.live.audio == 20)
        call.page.put_nowait({"type": "voice.mute", "mic": True})
        call.page.put_nowait({"type": "voice.mute", "mic": True})
        call.page.put_nowait(b"\0\0" * 10)
        call.page.put_nowait({"type": "voice.mute", "mic": False})
        call.page.put_nowait(b"\0\0" * 5)
        await until(lambda: call.live.audio == 30)
        assert call.live.audio_end == 1
        await call.end()

    run(scenario())


def test_files_attached_during_a_call_go_with_the_next_instruction() -> None:
    async def scenario():
        store, rhea = store_with()
        call = await Call(store, rhea).start()
        call.page.put_nowait({"type": "voice.files", "ids": ["f1"], "names": ["brand-guide.pdf"]})
        await until(lambda: call.live.news)
        assert "The boss attached brand-guide.pdf" in call.live.news[0]
        call.live.tool(TELL, instruction="Follow the brand guide.", files=True)
        await until(lambda: store.sent)
        assert store.sent[0]["files"] == ["f1"] and store.sent[0]["via"] == "voice"
        assert call.of("voice.files.sent") == [{"type": "voice.files.sent", "ids": ["f1"]}]
        await call.end()

    run(scenario())


def test_captions_and_the_call_record() -> None:
    async def scenario():
        store, rhea = store_with()
        kept: list[tuple[str, dict]] = []
        store.record_call = lambda agent_id, entry: kept.append((agent_id, entry))  # type: ignore[attr-defined]
        call = await Call(store, rhea).start()
        call.live.push(input_text="hello ")
        call.live.push(input_text="there")
        call.live.push(audio=b"\0\0" * 50, output_text="Hi, ")
        call.live.push(output_text="boss.")
        call.live.push(turn_complete=True)
        await until(lambda: len([c for c in call.of("voice.caption") if c["final"]]) == 2)
        finals = [(c["role"], c["text"]) for c in call.of("voice.caption") if c["final"]]
        assert finals == [("you", "hello there"), ("agent", "Hi, boss.")]
        assert [f["who"] for f in call.of("voice.speaker")] == ["you", "agent"]
        await call.end()
        assert [e["title"] for _, e in kept] == ["started", "ended"]
        end = kept[1][1]
        assert end["kind"] == "call" and end["minutes"] == 0
        assert [(line["role"], line["text"]) for line in end["lines"]] == finals
        assert call.of("voice.call.end")

    run(scenario())


def test_the_instruction_keeps_the_voice_from_doing_the_work() -> None:
    store, rhea = store_with()
    text = system_instruction(store.get_agent(rhea))
    for rule in ("never do the work", "<news>", "Never choose for the boss", "No progress chatter", "check_work"):
        assert rule in text


def test_call_memory_after_a_reconnect() -> None:
    now = [1000.0]
    memory = CallMemory(clock=lambda: now[0])
    memory.asked("Write   the launch note")
    memory.handed_to("r", "Rhea")
    memory.working("Rhea", 1000.0)
    now[0] += 130
    text = memory.text()
    assert "2 min ago the boss asked: Write the launch note" in text
    assert "Rhea is working, for 2 min." in text and "do not speak about it" in text


# --- the socket ---------------------------------------------------------------------------------


def test_the_voice_socket_runs_a_call_on_the_stand_in(server: str, monkeypatch) -> None:
    from websockets.sync.client import connect

    monkeypatch.setenv("POLLY_VOICE_FAKE", "1")
    monkeypatch.setenv("POLLY_VOICE_FAKE_SAYS", "write a haiku about the office")
    made = httpx.post(f"{server}/agents", headers=AUTH, json={"name": "Vera"}).json()
    frames: list[dict] = []
    try:
        with connect(server.replace("http", "ws") + f"/voice?token={TOKEN}&agentId={made['id']}") as ws:
            ready = json.loads(ws.recv(timeout=10))
            assert ready["type"] == "voice.ready" and ready["mode"] == "call"
            for _ in range(25):
                ws.send(b"\0\0" * 1600)  # 0.1 s each
            end = time.monotonic() + 10
            while time.monotonic() < end:
                m = ws.recv(timeout=10)
                if isinstance(m, bytes):
                    continue
                frames.append(json.loads(m))
                if frames[-1]["type"] == "voice.instruction":
                    break
            ws.send(json.dumps({"type": "voice.stop"}))
        assert any(f["type"] == "voice.call.start" for f in frames)
        assert {"type": "voice.instruction", "text": "write a haiku about the office"} in frames
        messages = httpx.get(f"{server}/agents/{made['id']}/messages", headers=AUTH).json()
        said = [m for m in messages if m["role"] == "user"]
        assert said and said[0]["text"] == "write a haiku about the office" and said[0]["via"] == "voice"

        def entries() -> list[dict]:
            transcript = httpx.get(f"{server}/agents/{made['id']}/transcript", headers=AUTH).json()
            return [a for a in transcript["activities"] if a["kind"] == "call"]

        deadline = time.monotonic() + 5
        while len(entries()) < 2 and time.monotonic() < deadline:
            time.sleep(0.05)
        started, ended = entries()[:2]
        assert started["title"] == "started" and ended["title"] == "ended"
        assert any(line["role"] == "you" for line in ended["lines"])
    finally:
        httpx.delete(f"{server}/agents/{made['id']}", headers=AUTH)


def test_the_voice_matches_the_agent_s_character() -> None:
    from polly_backend.chief.call.voices import FEMALE, MALE, voice_for

    assert voice_for("agent-1", "f") in FEMALE and voice_for("agent-1", "m") in MALE
    # The same agent keeps its voice; others of the same gender are spread over the voices.
    assert voice_for("agent-1", "f") == voice_for("agent-1", "f")
    assert len({voice_for(f"agent-{i}", "m") for i in range(40)}) == len(MALE)
    assert voice_for("agent-1", "") is None
