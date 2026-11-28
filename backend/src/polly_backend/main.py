import asyncio
import contextlib
import logging
import os
import secrets
import socket
import sys
from pathlib import Path

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware

from . import __version__, answers, chief, harness_setup, harnesses, profile
from .agents.events import EventHub
from .agents.manager import AgentManager
from .agents.routes import build_router as build_agent_router
from .agents.store import StaffStore, default_data_dir
from .apps import wiring as apps
from .calls import wiring as calls
from .companion import wiring as companion
from .config import Settings, load_settings
from .departments import wiring as departments
from .games import wiring as games
from .marketplace import wiring as marketplace
from .meetings import wiring as meetings
from .memory import wiring as memory
from .sandboxes import wiring as computers
from .schedules import wiring as schedules
from .sharing import wiring as sharing
from .skills import wiring as skills
from .spaces import wiring as spaces
from .teams import wiring as teams
from .ui import wiring as ui

log = logging.getLogger(__name__)
settings: Settings = load_settings()

hub = EventHub()
agents = AgentManager(hub, StaffStore(Path(settings.data_dir).expanduser() if settings.data_dir else default_data_dir()))


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    # The buildings every office has (the Media Studio, the UI Studio) are there from the start.
    try:
        await department_service.ensure_built_in()
    except Exception:
        log.exception("could not place the built-in departments")
    yield
    # Leave no agent process behind (meeting sessions first).
    await meeting_service.shutdown()
    await agents.shutdown()


app = FastAPI(title="Polly Backend", version=__version__, lifespan=lifespan)

# The web surfaces call the backend straight from the page: from `polly://app` in the app, and
# from a local dev server in development. Every route still needs the token.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^(polly://app|https?://(localhost|127\.0\.0\.1)(:\d+)?)$",
    allow_methods=["*"],
    allow_headers=["Authorization", "Content-Type"],
)


def require_token(authorization: str = Header(default="")) -> None:
    expected = f"Bearer {settings.token}"
    if not secrets.compare_digest(authorization, expected):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "invalid token")


@app.get("/health")
def health() -> dict:
    return {"ok": True, "version": __version__}


@app.get("/harnesses", dependencies=[Depends(require_token)])
def list_harnesses() -> list[harnesses.HarnessStatus]:
    return harnesses.detect()


app.include_router(build_agent_router(agents), dependencies=[Depends(require_token)])
# The office's one harness: how it signs in, and its model and effort. A change moves every agent.
app.include_router(harness_setup.build_router(require_token, agents.setup_changed))
# How agents answer: simple or technical, short or detailed, and what the chat shows.
app.include_router(answers.build_router(require_token))
# The owner's profile: their name, what they do and their rules, told to every agent.
app.include_router(profile.build_router(require_token))

# The Chief of Staff and voice, then teams. Both run on the agent engine above and send their
# events on its hub, so `/ws` carries one stream.
chief.mount(app, require_token, settings.token, agents, hub)
teams.install(app, require_token, agents, token=settings.token)
computers.install(app, require_token, agents, settings, token=settings.token)
# Connected apps: outside apps through Composio, used by agents by permission.
apps.install(app, require_token, agents, token=settings.token)
# Departments: buildings on the island with resident agents (after teams and apps, which it uses).
department_service = departments.install(app, require_token, agents, token=settings.token)
# Schedules: timed messages to agents, like a standing task.
schedule_service = schedules.install(app, require_token, agents, token=settings.token)
# Memory: each agent's own and the office's, read at the start of every session.
memory.install(app, require_token, agents, token=settings.token)
# Skills: the office's how-tos, their tools and what each session is told.
skills.install(app, require_token, agents, token=settings.token)
# Spaces: an interactive page per agent and per team or department, kept by the agents.
spaces.install(app, require_token, agents, token=settings.token, departments=department_service)
# Meetings: the host's agent in a meeting, its brief and context, and its boards (polly-meeting).
meeting_service = meetings.install(app, require_token, agents, token=settings.token)
# Games: an agent's side of a chess game in the Game Room, in a session of its own (polly-games).
games.install(app, require_token, agents, token=settings.token)
# The notch companion: settings, consent and the off switch every companion route obeys.
companion.install(app, require_token, agents, fake=settings.companion_fake)
# The marketplace: ready-made agents, hired with their apps, schedules and studio seat.
marketplace.install(app, require_token, agents)
# Share links: an agent packaged behind a link, and a link added to this office.
sharing.install(app, require_token, agents)
# Cards in the chat: tables, charts, choices and forms an agent shows the user (polly-ui).
ui.install(app, require_token, agents, token=settings.token)
# Phone calls: a voice assistant calls a business for the user, once they approve (polly-calls).
calls.install(app, require_token, agents, token=settings.token)


@app.websocket("/ws")
async def events(ws: WebSocket, token: str = "") -> None:
    """Bidirectional event channel with the app. Messages are JSON objects with a `type`
    field. The server sends a `hello` snapshot, then every agent event as it happens; the
    client may send `ping`."""
    if not secrets.compare_digest(token, settings.token):
        await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await ws.accept()
    queue = hub.subscribe()

    async def push() -> None:
        await ws.send_json(agents.snapshot())
        while True:
            await ws.send_json(await queue.get())

    pusher = asyncio.create_task(push())
    try:
        while True:
            msg = await ws.receive_json()
            if msg.get("type") == "ping":
                await ws.send_json({"type": "pong", "id": msg.get("id")})
            else:
                await ws.send_json({"type": "error", "message": f"unknown type {msg.get('type')!r}"})
    except WebSocketDisconnect:
        pass
    finally:
        hub.unsubscribe(queue)
        pusher.cancel()


def _exit_when_orphaned() -> None:
    """If the app dies without stopping us, we get reparented to launchd (pid 1). Exit then,
    so no stray backend keeps agent processes alive."""
    import threading
    import time

    def watch() -> None:
        while os.getppid() != 1:
            time.sleep(2)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def run() -> None:
    _exit_when_orphaned()

    # Bind the socket ourselves so port 0 resolves to a real port we can announce
    # before uvicorn starts serving.
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind((settings.host, settings.port))
    port = sock.getsockname()[1]
    # The agents' tool servers (the Chief's, a team's) call back to this address.
    chief.set_base_url(f"http://{settings.host}:{port}")
    os.environ["POLLY_BACKEND_URL"] = f"http://{settings.host}:{port}"

    # The macOS app reads this line from stdout to learn where to connect.
    print(f"POLLY_BACKEND_READY port={port}", flush=True)

    config = uvicorn.Config(app, log_level=settings.log_level)
    server = uvicorn.Server(config)
    try:
        asyncio.run(server.serve(sockets=[sock]))
    except KeyboardInterrupt:
        sys.exit(0)
