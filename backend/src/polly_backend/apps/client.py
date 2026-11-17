"""The one door to Composio. Everything else in this package talks to an `AppsClient`:
`ComposioClient` in the real app, `FakeClient` in tests and with `POLLY_APPS_FAKE=1`.

Every method acts for this install's own Composio user. Errors are `AppsError`s whose message
is a plain sentence that is safe to show (it never contains a key or a token)."""

from dataclasses import dataclass, field
from typing import Any, Literal, Protocol


class AppsError(Exception):
    """A failure with a line the user (or the agent) can read."""


class NoKey(AppsError):
    """There is no Composio key yet."""

    def __init__(self) -> None:
        super().__init__(
            "Connected apps are not set up yet: there is no Composio key. "
            "The user can add one in the tablet, under Settings, Connected apps."
        )


class UnknownAction(AppsError):
    pass


@dataclass(frozen=True)
class LinkedAccount:
    app: str
    # The account's name when Composio gives one ("sam@example.com"), else "".
    account: str = ""


@dataclass(frozen=True)
class LinkStart:
    # The hosted sign-in page.
    url: str
    link_id: str


@dataclass(frozen=True)
class LinkStatus:
    state: Literal["pending", "active", "failed"]
    account: str = ""
    error: str = ""


@dataclass(frozen=True)
class ActionInfo:
    app: str
    # The action's id, as agents name it ("GMAIL_SEND_EMAIL").
    slug: str
    # Its display name ("Send email").
    name: str
    description: str = ""
    # Composio's hints (`readOnlyHint`, `destructiveHint`, ...), when it gives any.
    tags: tuple[str, ...] = ()
    # JSON schema of the arguments.
    params: dict[str, Any] = field(default_factory=dict)
    version: str = ""


class AppsClient(Protocol):
    async def list_apps(self) -> dict[str, LinkedAccount]:
        """The apps that are linked right now, by slug."""
        ...

    async def start_link(self, app: str) -> LinkStart:
        """Starts a sign-in for `app` and returns the page to open."""
        ...

    async def link_status(self, link_id: str) -> LinkStatus: ...

    async def list_actions(self, app: str, query: str = "", limit: int = 15) -> list[ActionInfo]: ...

    async def describe(self, app: str, action: str) -> ActionInfo:
        """One action of `app`. Raises `UnknownAction` when the app has no such action."""
        ...

    async def execute(self, app: str, action: str, args: dict[str, Any]) -> Any:
        """Runs the action with the linked account and returns its result (JSON-ready)."""
        ...

    async def unlink(self, app: str) -> None: ...
