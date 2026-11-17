"""The voice interpreter: a live voice layer that sits between the user and one agent.

The page opens `/voice?token=&agentId=` and streams microphone audio (16 kHz mono PCM16,
binary frames). The backend holds the Gemini Live session, so the API key never reaches the
page, and streams speech back (24 kHz mono PCM16, binary frames) with JSON frames for state
and transcripts.

Gemini does not answer the user itself. It has one tool, `tell_agent`: the backend posts the
instruction to the agent as a normal chat message, waits for the agent's turn to end, and hands
back a cut-down reply. Gemini then speaks one or two sentences. Long output is never read
aloud: it is already in the chat on screen.
"""

import asyncio
import contextlib
import logging
import secrets
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from typing import Any, Protocol

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, status

from . import settings_store
from .contract import Agent
from .service import AgentService

log = logging.getLogger("polly.voice")

INPUT_RATE = 16000
OUTPUT_RATE = 24000
# How much of an agent's reply the voice model gets to summarise.
REPLY_LIMIT = 900
# How long `tell_agent` waits for the agent before saying it is still working.
TURN_TIMEOUT = 90.0

TOOL_NAME = "tell_agent"


def system_instruction(agent: Agent) -> str:
    who = "the Chief of Staff" if agent.role == "chief" else f"{agent.name}, one of the agents"
    return (
        f"You are the voice interpreter between the boss and {who} in Polly, a virtual office "
        "of AI agents. You are not the agent and you do not do the work.\n"
        f"- When the boss says something meant for the agent, call {TOOL_NAME} once with the "
        "instruction, worded faithfully and completely. Do not answer it yourself.\n"
        "- When the tool returns, say a short spoken version of the reply: one or two plain "
        "sentences. Never read out long text, lists, code, links or file contents. If there is "
        "more, say it is on the screen.\n"
        "- If the tool says the agent needs an answer or approval, say so in one sentence.\n"
        "- Small talk and 'can you hear me' you answer yourself, briefly.\n"
        "- Speak the language the boss speaks."
    )


def tool_declaration() -> dict:
    return {
        "name": TOOL_NAME,
        "description": "Pass the boss's instruction to the agent and get the agent's reply.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "instruction": {
                    "type": "STRING",
                    "description": "What the boss wants, as a complete instruction.",
                }
            },
            "required": ["instruction"],
        },
    }


def shorten(reply: str, limit: int = REPLY_LIMIT) -> tuple[str, bool]:
    """The start of a reply, cut at a word, and whether anything was cut."""
    text = " ".join(reply.split())
    if len(text) <= limit:
        return text, False
    return text[:limit].rsplit(" ", 1)[0] + " ...", True


async def tell_agent(
    service: AgentService, agent_id: str, instruction: str, timeout: float = TURN_TIMEOUT
) -> dict:
    """Sends one instruction and waits for the agent's turn to end. Returns what the voice
    model needs to speak about it."""
    queue, unsubscribe = service.subscribe()
    try:
        await service.send_message(agent_id, instruction)
        parts: list[str] = []
        state = "working"
        started = False
        try:
            async with asyncio.timeout(timeout):
                while True:
                    event = await queue.get()
                    kind = event.get("type")
                    if kind == "agent.message" and event.get("agentId") == agent_id:
                        if event.get("role") == "agent":
                            # The engine sends the new text as `delta`.
                            parts.append(event.get("delta") or "")
                            if event.get("done"):
                                parts.append("\n")
                    elif kind == "agent.updated" and event["agent"]["id"] == agent_id:
                        state = event["agent"]["state"]
                        if state == "working":
                            started = True
                        elif started or parts:
                            break
                    elif kind == "agent.removed" and event.get("agentId") == agent_id:
                        state = "offline"
                        break
        except TimeoutError:
            state = "working"
        reply, cut = shorten("".join(parts))
        result: dict[str, Any] = {"reply": reply, "state": state}
        if cut:
            result["note"] = "The reply is long. The full text is on the screen; do not read it."
        if state == "needs_you":
            result["note"] = "The agent is waiting for the boss's answer or approval on screen."
        elif state == "working":
            result["note"] = "The agent is still working. The reply will appear on the screen."
        elif state == "stuck":
            result["note"] = "The agent ran into a problem. Details are on the screen."
        return result
    finally:
        unsubscribe()


class LiveSession(Protocol):
    """What the interpreter needs from a live voice session (Gemini, or a stand-in in tests)."""

    async def send_audio(self, pcm: bytes) -> None: ...

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None: ...

    def events(self) -> AsyncIterator[dict]:
        """Dicts with any of: `audio` (bytes), `interrupted`, `turn_complete`, `input_text`,
        `output_text`, `tool_call` (`{id, name, args}`)."""
        ...


LiveConnect = Callable[[Agent], AbstractAsyncContextManager[LiveSession]]


class Interpreter:
    """Runs one voice conversation: page audio in, speech out, instructions to the agent."""

    def __init__(
        self,
        service: AgentService,
        agent: Agent,
        connect: LiveConnect,
        send_json: Callable[[dict], Awaitable[None]],
        send_bytes: Callable[[bytes], Awaitable[None]],
    ) -> None:
        self.service = service
        self.agent = agent
        self.connect = connect
        self.send_json = send_json
        self.send_bytes = send_bytes
        self._state = ""

    async def _set_state(self, state: str) -> None:
        if state != self._state:
            self._state = state
            await self.send_json({"type": "voice.state", "state": state})

    async def _handle_tool(self, live: LiveSession, call: dict) -> None:
        if call.get("name") != TOOL_NAME:
            await live.send_tool_response(
                call["id"], call.get("name", ""), {"error": "unknown tool"}
            )
            return
        instruction = str((call.get("args") or {}).get("instruction", "")).strip()
        if not instruction:
            await live.send_tool_response(call["id"], TOOL_NAME, {"error": "empty instruction"})
            return
        await self._set_state("thinking")
        await self.send_json({"type": "voice.instruction", "text": instruction})
        try:
            result = await tell_agent(self.service, self.agent.id, instruction)
        except Exception as error:  # noqa: BLE001
            result = {"error": f"could not reach the agent: {error}"}
        await live.send_tool_response(call["id"], TOOL_NAME, result)

    async def _from_live(self, live: LiveSession) -> None:
        tools: set[asyncio.Task[None]] = set()
        try:
            async for event in live.events():
                if audio := event.get("audio"):
                    await self._set_state("speaking")
                    await self.send_bytes(audio)
                if event.get("interrupted"):
                    await self.send_json({"type": "voice.interrupted"})
                    await self._set_state("listening")
                if text := event.get("input_text"):
                    await self.send_json({"type": "voice.transcript", "role": "user", "text": text})
                if text := event.get("output_text"):
                    await self.send_json(
                        {"type": "voice.transcript", "role": "voice", "text": text}
                    )
                if call := event.get("tool_call"):
                    # Off the receive loop, so the user can still interrupt while the agent works.
                    task = asyncio.create_task(self._handle_tool(live, call))
                    tools.add(task)
                    task.add_done_callback(tools.discard)
                if event.get("turn_complete"):
                    await self._set_state("listening")
        finally:
            for task in tools:
                task.cancel()

    async def run(self, incoming: AsyncIterator[bytes]) -> None:
        """Until the page hangs up (`incoming` ends) or the live session ends."""
        async with self.connect(self.agent) as live:
            await self.send_json(
                {
                    "type": "voice.ready",
                    "agentId": self.agent.id,
                    "agentName": self.agent.name,
                    "inputRate": INPUT_RATE,
                    "outputRate": OUTPUT_RATE,
                }
            )
            await self._set_state("listening")

            async def to_live() -> None:
                async for pcm in incoming:
                    await live.send_audio(pcm)

            up = asyncio.create_task(to_live())
            down = asyncio.create_task(self._from_live(live))
            try:
                done, _ = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
                for task in done:
                    task.result()
            finally:
                for task in (up, down):
                    task.cancel()
                    with contextlib.suppress(BaseException):
                        await task


# --- Gemini Live ------------------------------------------------------------------------------


class _GeminiSession:
    def __init__(self, session: Any) -> None:
        self._session = session

    async def send_audio(self, pcm: bytes) -> None:
        from google.genai import types

        await self._session.send_realtime_input(
            audio=types.Blob(data=pcm, mime_type=f"audio/pcm;rate={INPUT_RATE}")
        )

    async def send_tool_response(self, call_id: str, name: str, response: dict) -> None:
        from google.genai import types

        await self._session.send_tool_response(
            function_responses=[types.FunctionResponse(id=call_id, name=name, response=response)]
        )

    async def events(self) -> AsyncIterator[dict]:
        # `receive()` ends after each model turn; keep going until the socket closes.
        while True:
            got_any = False
            async for message in self._session.receive():
                got_any = True
                event: dict[str, Any] = {}
                content = message.server_content
                if content is not None:
                    if content.model_turn:
                        chunks = [
                            p.inline_data.data
                            for p in content.model_turn.parts or []
                            if p.inline_data and p.inline_data.data
                        ]
                        if chunks:
                            event["audio"] = b"".join(chunks)
                    if content.interrupted:
                        event["interrupted"] = True
                    if content.turn_complete:
                        event["turn_complete"] = True
                    if content.input_transcription and content.input_transcription.text:
                        event["input_text"] = content.input_transcription.text
                    if content.output_transcription and content.output_transcription.text:
                        event["output_text"] = content.output_transcription.text
                if event:
                    yield event
                if message.tool_call:
                    for call in message.tool_call.function_calls or []:
                        yield {
                            "tool_call": {
                                "id": call.id,
                                "name": call.name,
                                "args": dict(call.args or {}),
                            }
                        }
            if not got_any:
                return


@contextlib.asynccontextmanager
async def gemini_connect(agent: Agent) -> AsyncIterator[LiveSession]:
    from google import genai
    from google.genai import types

    key, _ = settings_store.api_key()
    settings = settings_store.voice_settings()
    if settings.provider == "vertex":
        # Google Cloud: no key. The SDK signs in with Application Default Credentials.
        client = genai.Client(
            enterprise=True, project=settings.project, location=settings.location
        )
    else:
        client = genai.Client(api_key=key)
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=system_instruction(agent),
        tools=[{"function_declarations": [tool_declaration()]}],
        speech_config=types.SpeechConfig(
            voice_config=types.VoiceConfig(
                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=settings.voiceName)
            )
        ),
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )
    async with client.aio.live.connect(model=settings.model, config=config) as session:
        yield _GeminiSession(session)


# --- the socket -------------------------------------------------------------------------------


def mount(
    app: FastAPI, service: AgentService, token: str, connect: LiveConnect | None = None
) -> None:
    @app.websocket("/voice")
    async def voice_socket(ws: WebSocket, agentId: str = "") -> None:
        supplied = ws.query_params.get("token", "")
        if not secrets.compare_digest(supplied, token):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()
        agent = service.get_agent(agentId)
        if agent is None:
            await ws.send_json(
                {"type": "voice.error", "code": "no_agent", "message": "No such agent."}
            )
            await ws.close()
            return
        live_connect = connect
        if live_connect is None:
            if not settings_store.voice_settings().ready:
                await ws.send_json(
                    {
                        "type": "voice.error",
                        "code": "no_key",
                        "message": settings_store.not_ready_message(),
                    }
                )
                await ws.close()
                return
            live_connect = gemini_connect

        async def incoming() -> AsyncIterator[bytes]:
            while True:
                message = await ws.receive()
                if message["type"] == "websocket.disconnect":
                    return
                if data := message.get("bytes"):
                    yield data
                elif message.get("text") and '"voice.stop"' in message["text"]:
                    return

        interpreter = Interpreter(service, agent, live_connect, ws.send_json, ws.send_bytes)
        try:
            await interpreter.run(incoming())
        except WebSocketDisconnect:
            pass
        except Exception as error:
            log.exception("voice session failed")
            with contextlib.suppress(Exception):
                await ws.send_json(
                    {"type": "voice.error", "code": "failed", "message": str(error)[:300]}
                )
        finally:
            with contextlib.suppress(Exception):
                await ws.close()
