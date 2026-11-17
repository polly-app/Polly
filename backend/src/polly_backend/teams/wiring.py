"""Puts the team feature into the FastAPI app. `main.py` calls `install` once and
`forward_events` from its `/ws` handler; nothing else in the app knows about teams.

Until the agent engine merges, the fake engine (`fake_agents.py`) stands in for it. At merge:
pass the real gateway to `TeamService`, drop the fake router, and publish to the engine's bus."""

import asyncio
import os
import sys
from collections.abc import Callable

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from . import fake_agents, router, tools
from .hub import EventHub
from .service import TeamService

hub = EventHub()
service: TeamService | None = None

# The page is served from Vite in development (any local port) and from polly://app in the app.
PAGE_ORIGINS = ["polly://app"]
LOCAL_ORIGIN = r"http://(localhost|127\.0\.0\.1)(:\d+)?"


def install(app: FastAPI, require_token: Callable) -> TeamService:
    global service
    gateway = fake_agents.FakeAgentGateway(hub)
    service = TeamService(gateway, hub)
    svc = service
    gateway.tools = lambda agent_id, name, args: tools.call_tool(svc, agent_id, name, args)
    app.include_router(router.make_router(service, require_token))
    app.include_router(fake_agents.make_router(gateway, service, require_token))
    app.add_middleware(
        CORSMiddleware,
        allow_origins=PAGE_ORIGINS,
        allow_origin_regex=LOCAL_ORIGIN,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    return service


async def forward_events(ws: WebSocket) -> None:
    """Sends every hub event to one `/ws` client until cancelled."""
    queue = hub.subscribe()
    try:
        while True:
            await ws.send_json(await queue.get())
    except asyncio.CancelledError:
        raise
    except (WebSocketDisconnect, RuntimeError):
        return  # the socket closed; the receive loop notices and ends the handler
    finally:
        hub.unsubscribe(queue)


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    """The MCP server entry for one agent, in the shape ACP `session/new` takes in
    `mcpServers` (a stdio server: name, command, args, env)."""
    url = base_url or os.environ.get("POLLY_BACKEND_URL", "")
    return {
        "name": "polly-team",
        "command": sys.executable,
        "args": ["-m", "polly_backend.teams.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": url},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_AGENT_ID", "value": agent_id},
        ],
    }
