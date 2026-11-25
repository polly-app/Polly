"""Puts meetings into the app: routes, and the meeting sessions' tool servers and sources.

Unlike the other areas this adds nothing to every agent's session (`manager.mcp_providers`): the
`polly-meeting` tools and a limited `polly-apps` go only to a meeting session, which gets no other
area's tools. Attachments are read from spaces and memory here, and only when attached."""

import contextlib
import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager, preamble_of
from ..agents.models import AgentRecord, Approval
from ..apps import catalog
from ..apps import wiring as apps_wiring
from ..apps.tools import Limit
from ..memory import wiring as memory_wiring
from ..memory.models import OFFICE, sections_of
from ..spaces import wiring as spaces_wiring
from . import mcp_server, preamble, routes
from .service import Hooks, MeetingService
from .store import MeetingStore

service: MeetingService | None = None


def mcp_config(meeting_id: str, agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.meetings.mcp_server"],
        "env": [
            {"name": "POLLY_BACKEND_URL", "value": base_url or os.environ.get("POLLY_BACKEND_URL", "")},
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_MEETING_ID", "value": meeting_id},
            {"name": "POLLY_AGENT_ID", "value": agent_id},
        ],
    }


def _stdio(config: dict) -> Any:
    return schema.McpServerStdio(
        name=config["name"],
        command=config["command"],
        args=config["args"],
        env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
    )


# --- Attachments, read only when attached ---------------------------------------------------------


def _space(space_id: str) -> tuple[str, str] | None:
    svc = spaces_wiring.service
    space = svc.get(space_id) if svc else None
    return (space.title, space.html) if space else None


def _memory(scope: str) -> list[str] | None:
    svc = memory_wiring.service
    if svc is None:
        return None
    data = svc.store.all(scope)
    lines: list[str] = []
    for key, spec in sections_of(scope).items():
        entries = data.get(key, [])
        if entries:
            lines.append(f"{spec.title}:")
            lines += [f"- {e.text}" for e in entries]
    return lines


def _app(slug: str) -> str | None:
    spec = catalog.find(slug)
    return spec.name if spec else None


def install(app: FastAPI, require_token: Callable[..., None], manager: AgentManager, token: str = "") -> MeetingService:
    global service
    data_root = Path(manager.store.root)
    # Each meeting session's limited apps secret, by meeting.
    app_tokens: dict[str, str] = {}

    def record_of(agent_id: str) -> AgentRecord | None:
        rt = manager.agents.get(agent_id)
        return rt.record if rt is not None else None

    async def approve(agent_id: str, approval: Approval) -> str | None:
        rt = manager.agents.get(agent_id)
        if rt is None:
            return None
        return await rt.approve(approval)

    def servers(meeting_id: str, agent: AgentRecord, apps: list[str], read_only: bool) -> tuple[list[Any], Callable[[], None]]:
        out = [_stdio(mcp_config(meeting_id, agent.id, token))]
        extra, secret = apps_wiring.limited_servers(agent.id, apps, read_only)
        out += extra
        if secret:
            app_tokens[meeting_id] = secret

        def release() -> None:
            dropped = app_tokens.pop(meeting_id, None)
            if dropped and apps_wiring.installed is not None:
                apps_wiring.installed.sessions.drop(dropped)

        return out, release

    def relimit(meeting_id: str, apps: list[str], read_only: bool) -> None:
        secret = app_tokens.get(meeting_id)
        if secret and apps_wiring.installed is not None:
            apps_wiring.installed.sessions.set_limit(secret, Limit(frozenset(apps), read_only))

    async def options() -> dict:
        names = {r.id: r.name for r in manager.all()}
        spaces = []
        svc = spaces_wiring.service
        for meta in svc.list() if svc else []:
            owner = names.get(meta.owner_id)
            detail = f"{owner}'s space" if meta.kind == "agent" and owner else "Shared space"
            spaces.append({"ref": meta.id, "label": meta.title or "Untitled space", "detail": detail})
        memory = [{"ref": OFFICE, "label": "Office memory", "detail": "What every agent in the office shares"}]
        memory += [{"ref": r.id, "label": f"{r.name}'s memory", "detail": r.title or "Agent memory"} for r in manager.all()]
        apps: list[dict] = []
        installed = apps_wiring.installed
        if installed is not None:
            with contextlib.suppress(Exception):
                for a in await installed.connections.apps():
                    apps.append({"ref": a.slug, "label": a.name, "detail": a.account or "", "linked": a.state == "linked"})
        settings = manager.folder_settings()
        folders = [f for f in [settings.default_folder, *settings.recent_folders] if f]
        return {
            "spaces": spaces,
            "memory": memory,
            "apps": apps,
            "folders": [{"ref": f, "label": Path(f).name} for f in dict.fromkeys(folders)],
        }

    def save_space(space_id: str, title: str, html: str, by: str) -> str | None:
        svc = spaces_wiring.service
        if svc is None:
            return None
        # The meeting keeps its notes as its own space, under a fixed id.
        return svc.write(space_id, "group", html, by=by, space_id=space_id, title=title, note="Notes written at the end of the meeting").id

    hooks = Hooks(
        agent=record_of,
        who=preamble_of,
        approve=approve,
        servers=servers,
        relimit=relimit,
        sources=preamble.Sources(space=_space, memory=_memory, app=_app),
        options=options,
        data_root=data_root,
        send=manager.send,
        save_space=save_space,
    )
    svc = service = MeetingService(MeetingStore(data_root), manager.hub.publish, hooks)
    app.include_router(routes.make_router(svc, require_token))
    return svc
