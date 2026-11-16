import asyncio
import secrets
import socket
import sys

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware

from . import __version__, chief, harnesses
from .config import Settings, load_settings

settings: Settings = load_settings()

app = FastAPI(title="Polly Backend", version=__version__)

# The web surfaces (the app's polly:// pages, the Vite dev server) call the API directly. Every
# route still needs the token, so the origin list is only about letting the browser ask.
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


@app.websocket("/ws")
async def events(ws: WebSocket, token: str = "") -> None:
    """Bidirectional event channel with the app. Messages are JSON objects with a `type`
    field. For now it only answers pings; agent session events will flow through here."""
    if not secrets.compare_digest(token, settings.token):
        await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        return
    await ws.accept()
    detach = chief.attach_socket(ws)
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
        detach()


# Stage 2: the Chief of Staff, voice, and (until Stage 1 merges) the fake agent store.
chief.mount(app, require_token, settings.token)


def _exit_when_orphaned() -> None:
    """If the app dies without stopping us, we get reparented to launchd (pid 1). Exit then,
    so no stray backend keeps agent processes alive."""
    import os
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
    chief.set_base_url(f"http://{settings.host}:{port}")

    # The macOS app reads this line from stdout to learn where to connect.
    print(f"POLLY_BACKEND_READY port={port}", flush=True)

    config = uvicorn.Config(app, log_level=settings.log_level)
    server = uvicorn.Server(config)
    try:
        asyncio.run(server.serve(sockets=[sock]))
    except KeyboardInterrupt:
        sys.exit(0)
