"""`WS /companion/native?token=`: the Mac app's side of the bridge.

App to backend: binary frames are microphone PCM (16 kHz mono PCM16) and go to the open Live
session; JSON frames are answers to an op (`{id, ok, error?, ...}`), `grant {askId}` and
`deny {askId}` (sent after the user pressed Allow or Deny in Polly's own window), and `fact`
events (kept for M8).
Backend to app: `{id, op, args, app, target, askId?}` and `{type: "ask", askId, title, body,
digest, ...}` for a new ask.

Refused with HTTP 403 at the handshake while the companion is off, closed with 1008 when it is
switched off while open. There is no HTTP route that resolves an ask."""

import contextlib
import json
import logging
import os
import secrets
from collections.abc import Callable

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect, status

from ..config import load_settings
from . import native
from .deps import require_companion_on
from .service import CompanionService

log = logging.getLogger("polly.companion.native")

# The app sets this per launch and passes it as `?secret=`. It is read once and removed from the
# environment, so no process the backend starts later (a harness, a tool server) inherits it.
SECRET_ENV = "POLLY_COMPANION_NATIVE_SECRET"


def make_router(svc: CompanionService, require_token: Callable) -> APIRouter:
    settings = load_settings()
    secret = os.environ.pop(SECRET_ENV, "")
    # One native connection at a time: the one that holds the bridge.
    open_sockets: set[int] = set()
    router = APIRouter(dependencies=[Depends(require_companion_on)], tags=["companion"])

    @router.websocket("/companion/native")
    async def native_socket(ws: WebSocket) -> None:
        if not secrets.compare_digest(ws.query_params.get("token", ""), settings.token):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        if secret and not secrets.compare_digest(ws.query_params.get("secret", ""), secret):
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        # A second connection never takes the bridge from the first (review-2, finding 5).
        if open_sockets:
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()
        open_sockets.add(id(ws))
        async with svc.attach(ws):
            if not svc.is_on:
                open_sockets.discard(id(ws))
                await ws.close(code=status.WS_1008_POLICY_VIOLATION)
                return
            bridge = native.SocketBridge(ws.send_json)
            native.bridge = bridge
            native.ledger.publish = lambda ask: ws.send_json(ask.wire())
            native.ledger.publish_end = lambda ask_id: ws.send_json({"type": "ask-ended", "askId": ask_id})
            try:
                while True:
                    message = await ws.receive()
                    if message["type"] == "websocket.disconnect":
                        break
                    if data := message.get("bytes"):
                        for sink in list(native.mic_sinks):
                            await sink(data)
                    elif text := message.get("text"):
                        _frame(bridge, text)
            except WebSocketDisconnect:
                pass
            finally:
                open_sockets.discard(id(ws))
                bridge.close()
                native.ledger.cancel_all()
                if native.bridge is bridge:
                    native.bridge = None
                    native.ledger.publish = None
                    native.ledger.publish_end = None
                with contextlib.suppress(Exception):
                    await ws.close()

    return router


def _frame(bridge: native.SocketBridge, text: str) -> None:
    try:
        message = json.loads(text)
    except ValueError:
        return
    if not isinstance(message, dict):
        return
    kind = message.get("type")
    ask_id = message.get("askId")
    if kind in ("grant", "deny") and isinstance(ask_id, str):
        native.ledger.resolve(ask_id, kind == "grant")
    elif kind in native.frame_handlers:
        native.frame_handlers[kind](message)
    elif "id" in message and kind is None:
        bridge.answer(message)
