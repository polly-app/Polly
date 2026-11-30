"""Catalog of agent harnesses Polly can drive over the Agent Client Protocol (ACP).

Each harness is a local CLI that speaks ACP (JSON-RPC over stdio) either natively or through
an adapter. Polly spawns the command as a child process per agent session.
"""

import os
import shutil
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field

from pydantic import BaseModel


@dataclass(frozen=True)
class Provider:
    """A model provider a harness can use with an API key instead of an account."""

    id: str
    name: str
    # The variables the harness reads the key from; Polly sets all of them.
    env: tuple[str, ...]
    # Where the user makes a key, and how one starts ("sk-ant-"), for the field's hint.
    keys_url: str = ""
    prefix: str = ""
    # Fixed variables that come with this provider (an Anthropic-compatible address), and ones to
    # remove so the harness does not use another sign-in instead.
    extra: tuple[tuple[str, str], ...] = ()
    clear: tuple[str, ...] = ()


@dataclass(frozen=True)
class Model:
    """A model Polly lists for a harness itself, by its exact id, with its full name."""

    id: str
    name: str
    description: str = ""


@dataclass(frozen=True)
class Effort:
    """How hard the harness thinks. `env` names the variable Polly sets for a harness that takes
    it that way; a harness that offers a reasoning setting over ACP needs none (its own choices
    then replace `levels`)."""

    levels: tuple[str, ...]
    env: str = ""


@dataclass(frozen=True)
class Harness:
    id: str
    name: str
    # Binary the user must have installed for this harness to be usable.
    requires: str
    # Command + args that start an ACP agent on stdio.
    command: list[str] = field(default_factory=list)
    docs: str = ""
    # Signing in with an account: what the account is ("Claude subscription") and the command
    # the user runs once in a terminal. "" when the harness has no account sign-in.
    account: str = ""
    sign_in: str = ""
    # API-key providers, in the order they are offered.
    providers: tuple[Provider, ...] = ()
    effort: Effort | None = None
    # The variable a model choice goes in when the harness does not offer it over ACP.
    model_env: str = ""
    # Polly's own list of the harness's current models, used instead of the one it reports over
    # ACP (adapters lag behind and list old aliases). Set through `model_env`.
    models: tuple[Model, ...] = ()
    # The command that installs the harness, for the "not installed" row.
    install: str = ""
    # A command that prints the account sign-in as JSON (`{"loggedIn": true, ...}`), when the
    # harness has one; otherwise Polly finds out when the harness starts.
    account_status: tuple[str, ...] = ()


def _compat(id: str, name: str, base_url: str, keys_url: str) -> Provider:
    """A provider with an Anthropic-compatible address that Claude Code can think with."""
    return Provider(
        id=id,
        name=name,
        env=("ANTHROPIC_AUTH_TOKEN",),
        keys_url=keys_url,
        extra=(("ANTHROPIC_BASE_URL", base_url),),
        clear=("ANTHROPIC_API_KEY",),
    )


ANTHROPIC = Provider(
    id="anthropic",
    name="Anthropic",
    env=("ANTHROPIC_API_KEY",),
    keys_url="https://console.anthropic.com/settings/keys",
    prefix="sk-ant-",
    clear=("ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"),
)
OPENAI = Provider(
    id="openai",
    name="OpenAI",
    env=("OPENAI_API_KEY",),
    keys_url="https://platform.openai.com/api-keys",
    prefix="sk-",
)
OPENROUTER = Provider(
    id="openrouter",
    name="OpenRouter",
    env=("OPENROUTER_API_KEY",),
    keys_url="https://openrouter.ai/settings/keys",
    prefix="sk-or-",
)
GEMINI = Provider(
    id="gemini",
    name="Google Gemini",
    env=("GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_API_KEY"),
    keys_url="https://aistudio.google.com/apikey",
    prefix="AIza",
)


HARNESSES: list[Harness] = [
    # Kiro CLI comes first everywhere harnesses are listed (Settings, the office setup).
    Harness(
        id="kiro",
        name="Kiro CLI",
        requires="kiro-cli",
        command=["kiro-cli", "acp"],
        docs="https://kiro.dev/docs/cli/acp/",
        account="Kiro account: Builder ID, Google or GitHub",
        sign_in="kiro-cli login",
        install="curl -fsSL https://cli.kiro.dev/install | bash",
    ),
    Harness(
        id="claude-code",
        name="Claude Code",
        requires="claude",
        # The adapter's maintained home (the old @zed-industries package stopped at 0.23 and
        # reports a years-old model list).
        command=["npx", "-y", "@agentclientprotocol/claude-agent-acp@latest"],
        docs="https://github.com/agentclientprotocol/claude-agent-acp",
        account="Claude plan: Pro, Max, Team or Enterprise",
        sign_in="claude auth login",
        providers=(
            ANTHROPIC,
            _compat("openrouter", "OpenRouter", "https://openrouter.ai/api", "https://openrouter.ai/settings/keys"),
            _compat("zai", "Z.ai", "https://api.z.ai/api/anthropic", "https://z.ai/manage-apikey/apikey-list"),
            _compat("moonshot", "Kimi", "https://api.moonshot.ai/anthropic", "https://platform.moonshot.ai/console/api-keys"),
            _compat("minimax", "MiniMax", "https://api.minimax.io/anthropic", "https://platform.minimax.io/user-center/basic-information/interface-key"),
            _compat("deepseek", "DeepSeek", "https://api.deepseek.com/anthropic", "https://platform.deepseek.com/api_keys"),
        ),
        # Claude Code reads both from its environment, through the ACP adapter.
        effort=Effort(levels=("low", "medium", "high", "xhigh", "max"), env="CLAUDE_CODE_EFFORT_LEVEL"),
        model_env="ANTHROPIC_MODEL",
        models=(
            Model("claude-fable-5-2", "Fable 5.2", "The most capable, for the hardest work"),
            Model("claude-opus-5-5", "Opus 5.5", "Deep work: large changes, research, planning"),
            Model("claude-sonnet-5-5", "Sonnet 5.5", "Fast and strong for everyday work"),
        ),
        install="curl -fsSL https://claude.ai/install.sh | bash",
        account_status=("claude", "auth", "status", "--json"),
    ),
    Harness(
        id="codex",
        name="Codex CLI",
        requires="codex",
        command=["npx", "-y", "@agentclientprotocol/codex-acp@latest"],
        docs="https://github.com/agentclientprotocol/codex-acp",
        account="ChatGPT plan: Plus, Pro, Business or Enterprise",
        sign_in="codex login",
        providers=(
            Provider(
                id="openai",
                name="OpenAI",
                env=("OPENAI_API_KEY", "CODEX_API_KEY"),
                keys_url="https://platform.openai.com/api-keys",
                prefix="sk-",
            ),
        ),
        # Codex offers its reasoning levels over ACP; these stand in until it has been started.
        effort=Effort(levels=("low", "medium", "high", "xhigh")),
        install="npm install -g @openai/codex",
    ),
    Harness(
        id="cursor",
        name="Cursor CLI",
        # The Cursor CLI's command is `agent`; its ACP mode is `agent acp` (not the Cursor editor).
        requires="agent",
        command=["agent", "acp"],
        docs="https://cursor.com/docs/cli/acp",
        account="Cursor account",
        sign_in="agent login",
        providers=(
            Provider(id="cursor", name="Cursor", env=("CURSOR_API_KEY",), keys_url="https://cursor.com/dashboard?tab=integrations"),
        ),
        install="curl https://cursor.com/install -fsS | bash",
    ),
    Harness(
        id="gemini",
        name="Gemini CLI",
        requires="gemini",
        command=["gemini", "--acp"],
        docs="https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/acp-mode.md",
        account="Google account",
        sign_in="gemini",
        providers=(GEMINI,),
        model_env="GEMINI_MODEL",
        install="npm install -g @google/gemini-cli",
    ),
    Harness(
        id="opencode",
        name="OpenCode",
        requires="opencode",
        command=["opencode", "acp"],
        docs="https://github.com/sst/opencode",
        account="OpenCode Zen, or a provider signed in to OpenCode",
        sign_in="opencode auth login",
        providers=(
            Provider(id="anthropic", name="Anthropic", env=("ANTHROPIC_API_KEY",), keys_url=ANTHROPIC.keys_url, prefix="sk-ant-"),
            OPENAI,
            OPENROUTER,
            GEMINI,
        ),
        install="curl -fsSL https://opencode.ai/install | bash",
    ),
    Harness(
        id="goose",
        name="Goose",
        requires="goose",
        command=["goose", "acp"],
        docs="https://block.github.io/goose/docs/guides/acp-clients",
        account="The provider set up in Goose",
        sign_in="goose configure",
        providers=(
            Provider(id="anthropic", name="Anthropic", env=("ANTHROPIC_API_KEY",), keys_url=ANTHROPIC.keys_url, prefix="sk-ant-", extra=(("GOOSE_PROVIDER", "anthropic"),)),
            Provider(id="openai", name="OpenAI", env=("OPENAI_API_KEY",), keys_url=OPENAI.keys_url, prefix="sk-", extra=(("GOOSE_PROVIDER", "openai"),)),
            Provider(id="openrouter", name="OpenRouter", env=("OPENROUTER_API_KEY",), keys_url=OPENROUTER.keys_url, prefix="sk-or-", extra=(("GOOSE_PROVIDER", "openrouter"),)),
        ),
        model_env="GOOSE_MODEL",
        install="brew install block-goose-cli",
    ),
    # Nous Research's personal agent. In ACP mode it keeps its own memory and skills but leaves
    # out its messaging and cron tools; Polly's schedules and approvals cover those.
    Harness(
        id="hermes",
        name="Hermes Agent",
        requires="hermes",
        command=["hermes", "acp"],
        docs="https://hermes-agent.nousresearch.com/docs/user-guide/features/acp",
        account="The provider set up in Hermes",
        sign_in="hermes setup",
        providers=(OPENROUTER, Provider(id="anthropic", name="Anthropic", env=("ANTHROPIC_API_KEY",), keys_url=ANTHROPIC.keys_url, prefix="sk-ant-"), OPENAI),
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
    installed (in `_default_order`), else the first in that order (the agent then shows as
    offline and says why)."""
    wanted = os.environ.get("POLLY_DEFAULT_HARNESS", "")
    if wanted and find(wanted) is not None:
        return wanted
    path = search_path()
    order = _default_order()
    for h in order:
        if shutil.which(h.requires, path=path) is not None:
            return h.id
    return order[0].id


# The catalog lists Kiro CLI first for show; the harness picked when none is set still prefers
# Claude Code, then Codex, then the catalog's order.
_DEFAULT_FIRST = ("claude-code", "codex")


def _default_order() -> list[Harness]:
    rank = {id: i for i, id in enumerate(_DEFAULT_FIRST)}
    return sorted(HARNESSES, key=lambda h: rank.get(h.id, len(rank)))


class ProviderInfo(BaseModel):
    id: str
    name: str
    keysUrl: str
    prefix: str


class HarnessStatus(BaseModel):
    id: str
    name: str
    installed: bool
    path: str | None
    command: list[str]
    docs: str
    # How it signs in: its account (and the command for it), and the API-key providers it takes.
    account: str = ""
    signIn: str = ""
    providers: list[ProviderInfo] = []
    install: str = ""


def never_offered(value: str, name: str = "") -> bool:
    """Models Polly never lists or uses: Haiku (too weak for agents' work)."""
    return "haiku" in f"{value} {name}".lower()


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


# Polly's own secrets, which no harness process inherits whatever Polly's environment holds: the
# per-launch token that unlocks every backend route, the companion's native socket secret, and the
# keys of the services Polly calls itself. Tool servers get the token through their own MCP entry.
# A variable one of the harness's providers signs in with (a Gemini key for Gemini CLI) is left to
# `harness_setup`, which sets or removes it.
SECRET_ENV = (
    "POLLY_TOKEN",
    "POLLY_COMPANION_NATIVE_SECRET",
    "POLLY_GEMINI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "DAYTONA_API_KEY",
    "COMPOSIO_API_KEY",
    "POLLY_FIGMA_TOKEN",
)


def harness_env(h: Harness, extra: Mapping[str, str | None] | None = None) -> dict[str, str]:
    """The environment a harness process starts with: Polly's own without its secrets, on the full
    search path, then `extra` (a value of None removes that variable)."""
    own = {name for p in h.providers for name in p.env}
    env = {k: v for k, v in os.environ.items() if k in own or k not in SECRET_ENV}
    env["PATH"] = search_path()
    for name, value in (extra or {}).items():
        if value is None:
            env.pop(name, None)
        else:
            env[name] = value
    return env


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
                account=h.account,
                signIn=h.sign_in,
                providers=[
                    ProviderInfo(id=p.id, name=p.name, keysUrl=p.keys_url, prefix=p.prefix)
                    for p in h.providers
                ],
                install=h.install,
            )
        )
    return out
