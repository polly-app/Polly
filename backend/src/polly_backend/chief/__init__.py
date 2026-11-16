"""Stage 2: the Chief of Staff, its tool server and the voice interpreter.

`mount` is the one call `main.py` makes. Until Stage 1's agent engine merges it also mounts
the fake agent store (`chief.fake`) with the contract's routes.
"""

import os
from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI, WebSocket

from .. import harnesses
from . import mcp_server, settings_store, voice
from .chief import CHIEF_INSTRUCTIONS, chief_mcp_server, ensure_chief
from .fake import live as fake_live
from .fake import scripted
from .fake.acp_session import AcpChiefSession
from .fake.store import FakeAgentStore, build_router

store = FakeAgentStore()
_state: dict = {"base_url": "", "token": "", "session": None}


def set_base_url(url: str) -> None:
    """Called once the backend knows its port, so the tool server can call back in."""
    _state["base_url"] = url
    mcp_server.configure(url, _state["token"])


def attach_socket(ws: WebSocket) -> Callable[[], None]:
    return store.attach_socket(ws)


def _chief_harness() -> harnesses.Harness | None:
    """The harness the Chief runs on: `POLLY_CHIEF_HARNESS`, else the first one installed."""
    wanted = os.environ.get("POLLY_CHIEF_HARNESS", "")
    if wanted == "none":
        return None
    installed = {h.id for h in harnesses.detect() if h.installed}
    for h in harnesses.HARNESSES:
        if h.id in installed and (not wanted or h.id == wanted):
            return h
    return None


def mount(app: FastAPI, require_token: Callable[..., None], token: str) -> None:
    _state["token"] = token
    mcp_server.configure(_state["base_url"], token)
    app.include_router(build_router(store, require_token))
    app.include_router(settings_store.build_router(require_token))
    # `POLLY_VOICE_FAKE=1` swaps Gemini for a stand-in, to run the voice path without a key.
    fake_voice = os.environ.get("POLLY_VOICE_FAKE") == "1"
    voice.mount(app, store, token, fake_live.connect if fake_voice else None)

    @app.on_event("startup")
    async def start_chief() -> None:
        store.default_responder = scripted.member
        harness = _chief_harness()
        chief = ensure_chief(store, harness.id if harness else "")
        if harness is None:
            store.set_responder(chief.id, scripted.chief)
        else:
            session = AcpChiefSession(
                harness.command,
                # The base URL is only known once the socket is bound, so build this at first use.
                lambda: chief_mcp_server(_state["base_url"], token),
                Path(settings_store.data_dir()) / "agents" / "chief",
                CHIEF_INSTRUCTIONS,
            )
            _state["session"] = session
            store.set_responder(chief.id, session.respond)
        if os.environ.get("POLLY_FAKE_SEED", "1") != "0":
            scripted.seed_demo(store)

    @app.on_event("shutdown")
    async def stop_chief() -> None:
        if _state["session"] is not None:
            await _state["session"].close()
