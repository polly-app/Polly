"""What the computer service needs from whoever runs the sandboxes.

The service and the tests only know this file. `daytona_provider.py` is the real one (the only
place the Daytona SDK is imported) and `fake_provider.py` the in-memory stand-in.

Everything that comes back from a sandbox (command output, file contents, page text, node
names, frames) is untrusted data. Nothing here interprets it."""

from dataclasses import dataclass, field
from typing import Literal, Protocol

# The sandbox states the service acts on. Anything else a provider reports maps onto these.
SandboxState = Literal["starting", "started", "stopping", "stopped", "error"]

LABEL_POLLY = "polly"
LABEL_AGENT = "agent"
# Which Polly install made the sandbox. Two Macs can share one Daytona account: each cleans up
# only what it made, so one never deletes the other's computers.
LABEL_HOME = "polly_home"


def labels_for(agent_id: str, home: str) -> dict[str, str]:
    """The labels every sandbox Polly creates carries, so it can be found again and cleaned up."""
    return {LABEL_POLLY: "1", LABEL_AGENT: agent_id, LABEL_HOME: home}


def home_labels(home: str) -> dict[str, str]:
    """Every sandbox this install made."""
    return {LABEL_POLLY: "1", LABEL_HOME: home}


class ProviderError(Exception):
    """A failure, with a message in plain words that is safe to show (never a key or token)."""


class SandboxNotFound(ProviderError):
    pass


class NoKey(ProviderError):
    def __init__(self) -> None:
        super().__init__("Add your Daytona key in Settings to give agents a computer.")


@dataclass
class SandboxInfo:
    id: str
    state: SandboxState
    labels: dict[str, str] = field(default_factory=dict)
    # Why the sandbox is in `error`, when the provider says.
    error: str = ""


@dataclass
class Network:
    """Outbound network rules for a new sandbox. No domains means the provider's default."""

    allow_domains: list[str] = field(default_factory=list)


@dataclass
class ExecResult:
    exit_code: int
    output: str


@dataclass
class PageNode:
    """One thing on the page the agent can name: a link, a button, a field."""

    ref: str
    role: str
    name: str
    value: str = ""
    password: bool = False


@dataclass
class PageSnapshot:
    title: str
    url: str
    nodes: list[PageNode]
    truncated: bool = False


@dataclass
class Frame:
    """One picture of the screen. `width` and `height` are the screen's own size in pixels, the
    space pointer events are given in (the picture may be scaled down)."""

    data: bytes
    mime: str
    width: int
    height: int


InputKind = Literal["move", "down", "up", "click", "scroll", "key", "text"]


@dataclass
class InputEvent:
    """One thing the user did in the live view, in screen pixels."""

    kind: InputKind
    x: int = 0
    y: int = 0
    button: str = "left"
    double: bool = False
    # Scroll: wheel steps, positive is down.
    steps: int = 0
    # Key: a name such as "enter", "a", "f5"; modifiers from ctrl, alt, shift, cmd.
    key: str = ""
    modifiers: list[str] = field(default_factory=list)
    text: str = ""


class SandboxProvider(Protocol):
    async def create(
        self,
        agent_id: str,
        labels: dict[str, str],
        snapshot: str,
        auto_stop_minutes: int,
        network: Network,
    ) -> SandboxInfo:
        """A new, started sandbox. `snapshot` empty means the provider's default image."""
        ...

    async def get(self, sandbox_id: str) -> SandboxInfo:
        """Raises `SandboxNotFound` when it no longer exists."""
        ...

    async def find_by_label(self, labels: dict[str, str]) -> list[SandboxInfo]: ...

    async def start(self, sandbox_id: str) -> SandboxInfo:
        """Starts a stopped sandbox, or recovers one in `error` when that is possible."""
        ...

    async def stop(self, sandbox_id: str) -> None: ...

    async def delete(self, sandbox_id: str) -> None:
        """Deleting a sandbox that is already gone is not an error."""
        ...

    async def exec(
        self, sandbox_id: str, command: str, cwd: str | None, timeout: int
    ) -> ExecResult: ...

    async def read_file(self, sandbox_id: str, path: str) -> bytes: ...

    async def write_file(self, sandbox_id: str, path: str, data: bytes) -> None: ...

    async def browser_open(self, sandbox_id: str, url: str) -> None: ...

    async def browser_snapshot(self, sandbox_id: str) -> PageSnapshot: ...

    async def node(self, sandbox_id: str, ref: str) -> PageNode | None:
        """The node `ref` named in the latest snapshot, or None when it is not known."""
        ...

    async def click(self, sandbox_id: str, ref: str) -> None: ...

    async def type(self, sandbox_id: str, ref: str, text: str, enter: bool = False) -> None: ...

    async def screen(self, sandbox_id: str, live: bool = True) -> Frame:
        """The screen now. `live` asks for a small, fast picture (the live view polls this);
        otherwise a sharper one (the agent's screenshot tool)."""
        ...

    async def send_input(self, sandbox_id: str, event: InputEvent) -> None: ...

    async def keep_awake(self, sandbox_id: str) -> None:
        """Resets the idle timer: the user is using the computer, so it must not auto-stop."""
        ...

    async def close(self) -> None: ...
