"""`WS /companion/live?token=`: the page's side of the companion's Live conversation.

Page to backend: binary frames are microphone PCM (16 kHz mono, PCM16, only used while the key is
held); JSON frames are `companion.live.keydown`, `companion.live.keyup`, `companion.live.cancel`
(Esc) and `companion.live.stop`.
Backend to page: binary frames are speech (24 kHz mono PCM16); JSON frames are
`companion.live.state`, `.transcript`, `.interrupted`, `.step`, `.closed` and `.error`
(`{code, message}`, codes `no_key`, `no_network`, `failed`).

Refused with HTTP 403 at the handshake while the companion is off (`require_companion_on`), and
closed with 1008 when it is switched off while open (`service.attach`)."""

import json
import logging
import os
import secrets
from collections.abc import Callable

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect, status

from ..config import load_settings
from . import brain, fake, guide, native, registry
from .deps import require_companion_on
from .live import PREFIX, CompanionLive, gemini_open, live_tools
from .service import CompanionService

log = logging.getLogger("polly.companion.live")


def make_router(svc: CompanionService, require_token: Callable) -> APIRouter:
    settings = load_settings()
    router = APIRouter(dependencies=[Depends(require_companion_on)], tags=["companion"])

    @router.websocket("/companion/live")
    async def live_socket(ws: WebSocket) -> None:
        # A socket carries its token in the query: browsers cannot set headers on one.
        if not secrets.compare_digest(ws.query_params.get("token", ""), settings.token):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()
        use_fake = svc.fake or os.environ.get("POLLY_VOICE_FAKE") == "1"
        open_session = fake.opener() if use_fake else gemini_open
        async with svc.attach(ws):
            # Switched off between the route's check and now: `close_sockets` missed this socket.
            if not svc.is_on:
                await ws.close(code=status.WS_1008_POLICY_VIOLATION)
                return
            from . import local

            if local.is_on():
                # Private Intelligence: no voice session leaves the Mac while the mode is on.
                await ws.close(code=status.WS_1008_POLICY_VIOLATION, reason=local.PRIVATE_MODE)
                return
            live = CompanionLive(
                ws.send_json,
                ws.send_bytes,
                open_session,
                live_tools(registry.tools("live")),
                idle_seconds=settings.companion_idle_seconds,
                transcripts=svc.store.root / "transcripts",
                # Only Gemini refuses a turn with no audio; the scripted stand-in takes any.
                **({"min_turn_bytes": 0} if use_fake else {}),
            )
            brain.bind(live)
            native.mic_sinks.add(live.audio)
            guide.sinks.add(ws.send_json)  # M9: `guide` sends its shapes to this page
            try:
                while True:
                    message = await ws.receive()
                    if message["type"] == "websocket.disconnect":
                        break
                    if data := message.get("bytes"):
                        await live.audio(data)
                    elif (text := message.get("text")) and await _control(live, text):
                        break
            except WebSocketDisconnect:
                pass
            finally:
                brain.unbind(live)
                native.mic_sinks.discard(live.audio)
                guide.sinks.discard(ws.send_json)
                await live.close("page")

    return router


async def _control(live: CompanionLive, text: str) -> bool:
    """Handles one JSON frame. True when the page asked to stop."""
    try:
        frame = json.loads(text)
        kind = frame.get("type")
    except (ValueError, AttributeError):
        return False
    if kind == f"{PREFIX}.keydown":
        await live.key_down()
    elif kind == f"{PREFIX}.keyup":
        await live.key_up(ink=frame.get("ink") is True)
    elif kind == f"{PREFIX}.cancel":
        await live.cancel()
    elif kind == f"{PREFIX}.narrate":
        # The lesson window: say this step's line (`{id, n, text}`).
        n = frame.get("n")
        if isinstance(frame.get("id"), str) and isinstance(n, int) and not isinstance(n, bool) and isinstance(frame.get("text"), str):
            await live.narrate(frame["id"], n, frame["text"])
    elif kind == f"{PREFIX}.guide":
        # The page: how a walkthrough step ended (`done`, `lost`, `scrolled`, `cleared`, `timeout`).
        from .tools_guide import steps

        if isinstance(frame.get("stepId"), str) and frame.get("event") in ("done", "lost", "scrolled", "cleared", "timeout", "app"):
            steps.end(frame["stepId"], frame["event"])
    elif kind == f"{PREFIX}.hush":
        await live.hush()
    elif kind == f"{PREFIX}.lesson":
        # The page's report on a lesson's drawing (did it run, its warnings, a picture).
        from .lesson import lessons

        lessons.report(frame)
    elif kind == f"{PREFIX}.stop":
        return True
    return False
