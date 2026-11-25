"""Puts phone calls into the app: the `polly-calls` tool server for every agent, its calls let
through without the harness's own ask (the call card is the real ask), what each session is told,
and call asks listed and answered with the others."""

import os
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from acp import schema
from fastapi import FastAPI

from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval
from . import mcp_server, routes, tools
from .client import ElevenLabsPhone, PhoneClient
from .fake import FakePhone
from .service import CallService
from .setup import KeychainSecrets, MemorySecrets, Secrets, Setup, fake_mode

service: CallService | None = None


def mcp_config(agent_id: str, token: str, base_url: str | None = None) -> dict:
    return {
        "name": mcp_server.SERVER_NAME,
        "command": sys.executable,
        "args": ["-m", "polly_backend.calls.mcp_server"],
        "env": [
            {
                "name": "POLLY_BACKEND_URL",
                "value": base_url or os.environ.get("POLLY_BACKEND_URL", ""),
            },
            {"name": "POLLY_TOKEN", "value": token},
            {"name": "POLLY_AGENT_ID", "value": agent_id},
        ],
    }


def _tool_servers(record: AgentRecord, token: str) -> list[Any]:
    config = mcp_config(record.id, token)
    return [
        schema.McpServerStdio(
            name=config["name"],
            command=config["command"],
            args=config["args"],
            env=[schema.EnvVariable(name=e["name"], value=e["value"]) for e in config["env"]],
        )
    ]


def _auto_approve(record: AgentRecord, approval: Approval) -> str | None:
    """Placing a call only shows a card the user must approve, so the harness need not ask too."""
    if mcp_server.SERVER_NAME not in f"{approval.title} {approval.detail}":
        return None
    allow = next((o for o in approval.options if o.kind == "allow_once"), None) or next(
        (o for o in approval.options if o.kind.startswith("allow")), None
    )
    return allow.id if allow else None


def install(
    app: FastAPI,
    require_token: Callable[..., None],
    manager: AgentManager,
    token: str = "",
    client: PhoneClient | None = None,
    secrets: Secrets | None = None,
) -> CallService:
    """Tests pass their own `client` and `secrets`."""
    global service
    fake = fake_mode()
    setup = Setup(
        Path(manager.store.root),
        secrets or (MemorySecrets() if fake else KeychainSecrets()),
        fake=fake or isinstance(client, FakePhone),
    )
    phone: PhoneClient = client or (FakePhone() if fake else ElevenLabsPhone())
    svc = service = CallService(manager, setup, phone, Path(manager.store.root))

    def record_of(agent_id: str) -> AgentRecord | None:
        rt = manager.agents.get(agent_id)
        return rt.record if rt is not None and rt.record.kind == "staff" else None

    app.include_router(routes.make_router(svc, require_token, record_of))
    manager.mcp_providers.append(lambda record: _tool_servers(record, token))
    manager.auto_approvers.append(_auto_approve)
    manager.preamble_parts.append(lambda _record: tools.PREAMBLE)
    manager.approval_sources.append(svc.pending)
    manager.approval_resolvers.append(svc.resolve)
    manager.removal_listeners.append(svc.forget)
    return svc
