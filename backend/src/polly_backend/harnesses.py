"""Catalog of agent harnesses Polly can drive over the Agent Client Protocol (ACP).

Each harness is a local CLI that speaks ACP (JSON-RPC over stdio) either natively or through
an adapter. Polly spawns the command as a child process per agent session.
"""

import os
import shutil
import sys
from dataclasses import dataclass, field

from pydantic import BaseModel


@dataclass(frozen=True)
class Harness:
    id: str
    name: str
    # Binary the user must have installed for this harness to be usable.
    requires: str
    # Command + args that start an ACP agent on stdio.
    command: list[str] = field(default_factory=list)
    docs: str = ""


HARNESSES: list[Harness] = [
    Harness(
        id="kiro",
        name="Kiro CLI",
        requires="kiro-cli",
        command=["kiro-cli", "acp"],
        docs="https://kiro.dev/docs/cli/acp/",
    ),
    Harness(
        id="claude-code",
        name="Claude Code",
        requires="claude",
        command=["npx", "-y", "@zed-industries/claude-agent-acp"],
        docs="https://github.com/zed-industries/claude-agent-acp",
    ),
    Harness(
        id="codex",
        name="Codex CLI",
        requires="codex",
        command=["npx", "-y", "@zed-industries/codex-acp"],
        docs="https://github.com/zed-industries/codex-acp",
    ),
    Harness(
        id="gemini",
        name="Gemini CLI",
        requires="gemini",
        command=["gemini", "--acp"],
        docs="https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/acp-mode.md",
    ),
    Harness(
        id="opencode",
        name="OpenCode",
        requires="opencode",
        command=["opencode", "acp"],
        docs="https://github.com/sst/opencode",
    ),
    Harness(
        id="goose",
        name="Goose",
        requires="goose",
        command=["goose", "acp"],
        docs="https://block.github.io/goose/docs/guides/acp-clients",
    ),
    # Nous Research's personal agent. In ACP mode it keeps its own memory and skills but leaves
    # out its messaging and cron tools; Polly's routines and approvals cover those.
    Harness(
        id="hermes",
        name="Hermes Agent",
        requires="hermes",
        command=["hermes", "acp"],
        docs="https://hermes-agent.nousresearch.com/docs/user-guide/features/acp",
    ),
]

# A stand-in agent for checking Polly on a machine where no harness is signed in. It is a real
# ACP agent over stdio (see agents/practice_agent.py) and is listed only when asked for.
if os.environ.get("POLLY_PRACTICE_HARNESS") == "1":
    HARNESSES.append(
        Harness(
            id="practice",
            name="Practice agent",
            requires=sys.executable,
            command=[sys.executable, "-m", "polly_backend.agents.practice_agent"],
        )
    )


def find(harness_id: str) -> Harness | None:
    return next((h for h in HARNESSES if h.id == harness_id), None)


def default_id() -> str:
    """The harness for an agent hired without one: `POLLY_DEFAULT_HARNESS`, else the first one
    installed, else the first in the catalog (the agent then shows as offline and says why)."""
    wanted = os.environ.get("POLLY_DEFAULT_HARNESS", "")
    if wanted and find(wanted) is not None:
        return wanted
    path = search_path()
    for h in HARNESSES:
        if shutil.which(h.requires, path=path) is not None:
            return h.id
    return HARNESSES[0].id


class HarnessStatus(BaseModel):
    id: str
    name: str
    installed: bool
    path: str | None
    command: list[str]
    docs: str


# GUI apps on macOS start with a minimal PATH, so also look where CLIs usually live.
_EXTRA_PATHS = [
    os.path.expanduser("~/.local/bin"),
    os.path.expanduser("~/.bun/bin"),
    os.path.expanduser("~/.cargo/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
]


def search_path() -> str:
    parts = os.environ.get("PATH", "").split(os.pathsep)
    return os.pathsep.join(dict.fromkeys(parts + _EXTRA_PATHS))


def detect() -> list[HarnessStatus]:
    path = search_path()
    out = []
    for h in HARNESSES:
        found = shutil.which(h.requires, path=path)
        out.append(
            HarnessStatus(
                id=h.id,
                name=h.name,
                installed=found is not None,
                path=found,
                command=h.command,
                docs=h.docs,
            )
        )
    return out
