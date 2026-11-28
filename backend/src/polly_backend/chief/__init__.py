"""The Chief of Staff, its tool server and the voice interpreter.

`mount` is the one call `main.py` makes. The Chief is an ordinary agent of the engine with
`role: chief`: it gets the `polly` tool server in its session, cannot be fired, and its own
staff tools need no approval except letting someone go.
"""

import os
from collections.abc import Callable
from typing import Any

from acp import schema
from fastapi import FastAPI

from .. import harnesses
from ..agents.events import EventHub
from ..agents.manager import AgentManager
from ..agents.models import AgentRecord, Approval, UpdateAgent
from . import fake_live, mcp_server, settings_store, voice
from .chief import CHIEF_INSTRUCTIONS, chief_mcp_server, chief_needs_new_instructions, ensure_chief
from .engine import EngineService
from .starting_staff import ensure_starting_staff

_state: dict = {"base_url": "", "token": ""}

# The Chief's tools that still ask the user first.
_ASK_FIRST = ("remove_agent", "dismiss_team", "remove_team_member")


def set_base_url(url: str) -> None:
    """Called once the backend knows its port, so the tool server can call back in."""
    _state["base_url"] = url
    mcp_server.configure(url, _state["token"])


def _chief_harness() -> str:
    """The harness the Chief runs on: `POLLY_CHIEF_HARNESS`, else the default one."""
    wanted = os.environ.get("POLLY_CHIEF_HARNESS", "")
    return wanted if wanted and harnesses.find(wanted) is not None else harnesses.default_id()


def _tool_servers(record: AgentRecord) -> list[Any]:
    if record.role != "chief":
        return []
    server = chief_mcp_server(_state["base_url"], _state["token"])
    return [
        schema.McpServerStdio(
            name=server["name"],
            command=server["command"],
            args=server["args"],
            env=[schema.EnvVariable(name=k, value=v) for k, v in server["env"].items()],
        )
    ]


def _auto_approve(record: AgentRecord, approval: Approval) -> str | None:
    """The Chief's own staff tools run without asking, except the ones in `_ASK_FIRST`."""
    if record.role != "chief":
        return None
    label = f"{approval.title} {approval.detail}"
    if "polly" not in label.lower() or any(word in label for word in _ASK_FIRST):
        return None
    allow = next((o for o in approval.options if o.kind.startswith("allow")), None)
    return allow.id if allow else None


def _keep_chief(record: AgentRecord) -> str | None:
    return "The Chief of Staff stays." if record.role == "chief" else None


def mount(
    app: FastAPI,
    require_token: Callable[..., None],
    token: str,
    manager: AgentManager,
    hub: EventHub,
) -> EngineService:
    _state["token"] = token
    mcp_server.configure(_state["base_url"], token)
    service = EngineService(manager, hub)
    manager.mcp_providers.append(_tool_servers)
    manager.auto_approvers.append(_auto_approve)
    manager.removal_guards.append(_keep_chief)
    app.include_router(settings_store.build_router(require_token))
    # `POLLY_VOICE_FAKE=1` swaps Gemini for a stand-in, to run the voice path without a key.
    fake_voice = os.environ.get("POLLY_VOICE_FAKE") == "1"
    voice.mount(app, service, token, fake_live.connect if fake_voice else None)
    if not fake_voice:
        # The live SDK is imported in the background now, not on the first Talk (voice-mode).
        from .call import warm

        warm.start()
    chief = ensure_chief(service, _chief_harness())
    ensure_starting_staff(manager, _chief_harness())
    if chief_needs_new_instructions(chief.instructions):
        manager.update(chief.id, UpdateAgent(instructions=CHIEF_INSTRUCTIONS))
    return service
