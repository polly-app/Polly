"""The real provider: Daytona, through `AsyncDaytona`. The only file that imports the SDK.

Names checked against SDK 0.232 (see the design's "Confirmed in implementation"). The key is
handed to `DaytonaConfig` and stays inside the client: it is never logged, never put in an
error message and never sent into a sandbox."""

import asyncio
import base64
import contextlib
import shlex
import time
from collections.abc import Awaitable, Callable
from functools import wraps
from pathlib import Path
from typing import Any

from daytona import (
    AsyncDaytona,
    CreateSandboxFromSnapshotParams,
    DaytonaAuthenticationError,
    DaytonaConfig,
    DaytonaConnectionError,
    DaytonaError,
    DaytonaForbiddenError,
    DaytonaNotFoundError,
    DaytonaRateLimitError,
    DaytonaTimeoutError,
    ListSandboxesQuery,
    ScreenshotOptions,
)

from .provider import (
    ExecResult,
    Frame,
    InputEvent,
    Network,
    PageNode,
    PageSnapshot,
    ProviderError,
    SandboxInfo,
    SandboxNotFound,
    SandboxState,
)

# Seconds allowed for the slow calls.
CREATE_TIMEOUT = 120
START_TIMEOUT = 120
STOP_TIMEOUT = 60
# The live view's picture: small and quick. The agent's screenshot: sharper.
LIVE_QUALITY, SHOT_QUALITY = 55, 80
MAX_FRAME_WIDTH = 1280
MAX_NODES = 250
# Seconds `browser_open` waits for the page to load.
PAGE_WAIT = 15
BROWSERS = ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "firefox")
# Roles worth showing the agent. Everything else in the tree is layout.
_ROLES = {
    "link", "push button", "button", "toggle button", "entry", "text", "password text",
    "check box", "radio button", "combo box", "menu item", "heading", "list item", "page tab",
    "document web", "paragraph", "label", "static",
}  # fmt: skip
_FIELD_ROLES = {"entry", "text", "password text", "combo box"}
# How the browser names itself on the accessibility bus.
_BROWSER_APPS = ("chromium", "chrome", "firefox")
# The window's own title-bar buttons, not part of the page.
_WINDOW_BUTTONS = {"Minimize", "Maximize", "Restore", "Close"}

_STATES: dict[str, SandboxState] = {
    "started": "started",
    "stopped": "stopped",
    "archived": "stopped",
    "paused": "stopped",
    "stopping": "stopping",
    "archiving": "stopping",
    "pausing": "stopping",
    "error": "error",
    "build_failed": "error",
    "destroyed": "error",
    "destroying": "error",
}


def _plain(error: Exception, secret: str) -> ProviderError:
    """A Daytona failure in words the user can act on, with the key scrubbed out."""
    if isinstance(error, DaytonaNotFoundError):
        return SandboxNotFound("That computer no longer exists.")
    if isinstance(error, DaytonaAuthenticationError | DaytonaForbiddenError):
        return ProviderError("Daytona did not accept the key. Check it in Settings.")
    if isinstance(error, DaytonaRateLimitError):
        return ProviderError("Daytona is limiting requests right now. Try again in a minute.")
    if isinstance(error, DaytonaConnectionError):
        return ProviderError("Could not reach Daytona. Check your connection and try again.")
    if isinstance(error, DaytonaTimeoutError):
        return ProviderError("Daytona took too long to answer. Try again.")
    text = " ".join(str(getattr(error, "message", "") or error).split())
    if secret:
        text = text.replace(secret, "***")
    return ProviderError(f"Daytona said: {text[:240]}" if text else "Daytona reported a problem.")


def _guard[**P, T](call: Callable[P, Awaitable[T]]) -> Callable[P, Awaitable[T]]:
    """Turns every SDK failure into a `ProviderError`."""

    @wraps(call)
    async def run(*args: P.args, **kwargs: P.kwargs) -> T:
        self: DaytonaProvider = args[0]  # type: ignore[assignment]
        try:
            return await call(*args, **kwargs)
        except ProviderError:
            raise
        except DaytonaError as e:
            raise _plain(e, self._key) from None
        except (OSError, TimeoutError) as e:
            raise ProviderError(
                "Could not reach Daytona. Check your connection and try again."
            ) from e

    return run


class DaytonaProvider:
    def __init__(
        self, api_key: str, *, api_url: str = "", target: str = "", browser: str = ""
    ) -> None:
        self._key = api_key
        self._config = DaytonaConfig(
            api_key=api_key, api_url=api_url or None, target=target or None
        )
        self._client: AsyncDaytona | None = None
        self._boxes: dict[str, Any] = {}
        # Sandboxes whose desktop (Xvfb, window manager) this process has started.
        self._desktop: set[str] = set()
        self._size: dict[str, tuple[int, int]] = {}
        self._nodes: dict[str, dict[str, PageNode]] = {}
        self._bounds: dict[str, dict[str, tuple[int, int]]] = {}
        self._browser = browser

    def _daytona(self) -> AsyncDaytona:
        if self._client is None:
            self._client = AsyncDaytona(self._config)
        return self._client

    async def _sb(self, sandbox_id: str, fresh: bool = False) -> Any:
        sb = self._boxes.get(sandbox_id)
        if sb is None:
            sb = await self._daytona().get(sandbox_id)
            self._boxes[sandbox_id] = sb
        elif fresh:
            await sb.refresh_data()
        return sb

    def _forget(self, sandbox_id: str) -> None:
        for cache in (self._boxes, self._size, self._nodes, self._bounds):
            cache.pop(sandbox_id, None)
        self._desktop.discard(sandbox_id)

    @staticmethod
    def _info(sb: Any) -> SandboxInfo:
        raw = getattr(sb.state, "value", sb.state) or "unknown"
        return SandboxInfo(
            id=sb.id,
            state=_STATES.get(str(raw), "starting"),
            labels=dict(sb.labels or {}),
            error=" ".join(str(getattr(sb, "error_reason", "") or "").split())[:240],
        )

    # --- Lifecycle -------------------------------------------------------------------------------

    @_guard
    async def create(
        self,
        agent_id: str,
        labels: dict[str, str],
        snapshot: str,
        auto_stop_minutes: int,
        network: Network,
    ) -> SandboxInfo:
        params = CreateSandboxFromSnapshotParams(
            snapshot=snapshot or None,
            labels=labels,
            # Minutes. Never 0: that would mean "run forever".
            auto_stop_interval=max(1, auto_stop_minutes),
            public=False,
            domain_allow_list=",".join(network.allow_domains) or None,
        )
        sb = await self._daytona().create(params, timeout=CREATE_TIMEOUT)
        self._boxes[sb.id] = sb
        return self._info(sb)

    @_guard
    async def get(self, sandbox_id: str) -> SandboxInfo:
        try:
            return self._info(await self._sb(sandbox_id, fresh=True))
        except DaytonaNotFoundError:
            self._forget(sandbox_id)
            raise

    @_guard
    async def find_by_label(self, labels: dict[str, str]) -> list[SandboxInfo]:
        found = []
        async for sb in self._daytona().list(ListSandboxesQuery(labels=labels)):
            self._boxes[sb.id] = sb
            found.append(self._info(sb))
        return found

    @_guard
    async def start(self, sandbox_id: str) -> SandboxInfo:
        sb = await self._sb(sandbox_id, fresh=True)
        # The desktop does not survive a stop: it is started again on the next screen call.
        self._desktop.discard(sandbox_id)
        state = self._info(sb).state
        if state == "error" and getattr(sb, "recoverable", False):
            await sb.recover(timeout=START_TIMEOUT)
        elif state != "started":
            await sb.start(timeout=START_TIMEOUT)
        await sb.refresh_data()
        return self._info(sb)

    @_guard
    async def stop(self, sandbox_id: str) -> None:
        sb = await self._sb(sandbox_id)
        self._desktop.discard(sandbox_id)
        await sb.stop(timeout=STOP_TIMEOUT)

    @_guard
    async def delete(self, sandbox_id: str) -> None:
        try:
            sb = await self._sb(sandbox_id)
            # Wait until Daytona has removed it, so "deleted" never means "still billing".
            await sb.delete(timeout=STOP_TIMEOUT, wait=True)
        except DaytonaNotFoundError:
            pass
        finally:
            self._forget(sandbox_id)

    # --- Shell and files -------------------------------------------------------------------------

    @_guard
    async def exec(
        self, sandbox_id: str, command: str, cwd: str | None, timeout: int
    ) -> ExecResult:
        sb = await self._sb(sandbox_id)
        res = await sb.process.exec(command, cwd=cwd or None, timeout=timeout)
        return ExecResult(exit_code=int(res.exit_code), output=str(res.result or ""))

    @_guard
    async def read_file(self, sandbox_id: str, path: str) -> bytes:
        sb = await self._sb(sandbox_id)
        data = await sb.fs.download_file(path)
        return data or b""

    @_guard
    async def write_file(self, sandbox_id: str, path: str, data: bytes) -> None:
        sb = await self._sb(sandbox_id)
        await sb.fs.upload_file(data, path)

    # --- Desktop and browser ---------------------------------------------------------------------

    async def _ready(self, sandbox_id: str) -> Any:
        """The sandbox with its desktop running."""
        sb = await self._sb(sandbox_id)
        if sandbox_id not in self._desktop:
            await sb.computer_use.start()
            self._desktop.add(sandbox_id)
        return sb

    @_guard
    async def browser_open(self, sandbox_id: str, url: str) -> None:
        sb = await self._ready(sandbox_id)
        names = " ".join(shlex.quote(b) for b in ((self._browser,) if self._browser else BROWSERS))
        found = await sb.process.exec(f"command -v {names} | head -n 1", timeout=20)
        binary = str(found.result or "").strip().splitlines()[0:1]
        if not binary:
            raise ProviderError(
                "There is no browser on this computer. Use a snapshot that has Chromium "
                "(POLLY_SANDBOX_SNAPSHOT), or name the browser command in POLLY_SANDBOX_BROWSER."
            )
        # The same profile folder every time, so sign-ins stay on the sandbox disk. A second
        # launch hands the address to the browser that is already open.
        # --no-sandbox: Chromium's own sandbox cannot start inside the container (the container is
        # the boundary); --test-type hides the warning bar that flag brings. --disable-quic: the
        # sandbox firewall drops QUIC, so pages would fail to load. Accessibility is forced on so
        # `browser_snapshot` can read the page.
        launch = (
            'd=$(ls /tmp/.X11-unix 2>/dev/null | head -n 1); export DISPLAY=":${d#X}"; '
            "export ACCESSIBILITY_ENABLED=1; "
            f"nohup {shlex.quote(binary[0])} --no-first-run --no-default-browser-check "
            "--force-renderer-accessibility --password-store=basic --no-sandbox --test-type "
            "--disable-quic --start-maximized "
            '--user-data-dir="$HOME/.polly-browser" '
            f"{shlex.quote(url)} >/dev/null 2>&1 &"
        )
        await sb.process.exec(launch, timeout=30)
        await self._wait_for_page(sb)

    async def _wait_for_page(self, sb: Any) -> None:
        """Returns once the browser shows a page that has finished loading, or after
        `PAGE_WAIT` seconds (a slow page is then read as far as it got)."""
        end = time.monotonic() + PAGE_WAIT
        while time.monotonic() < end:
            await asyncio.sleep(0.8)
            try:
                found = await sb.computer_use.accessibility.find_nodes(
                    scope="all", role="document web", limit=20
                )
            except DaytonaError:
                continue
            for node in found.matches or []:
                states = {str(s).lower() for s in node.states or []}
                box = node.bounds
                if (
                    node.name
                    and "showing" in states
                    and "busy" not in states
                    and box is not None
                    and (box.width or 0) > 0
                ):
                    return

    @_guard
    async def browser_snapshot(self, sandbox_id: str) -> PageSnapshot:
        sb = await self._ready(sandbox_id)
        # "focused" is whatever window has the focus, often the window manager: read the whole
        # desktop and keep the browser's own part.
        tree = await sb.computer_use.accessibility.get_tree(scope="all", max_depth=80)
        wanted = (Path(self._browser).name.lower(),) if self._browser else _BROWSER_APPS
        apps = [
            child
            for child in (tree.root.children if tree.root is not None else None) or []
            if str(child.role or "").lower() == "application"
            and any(w in str(child.name or "").lower() for w in wanted)
        ]
        nodes: dict[str, PageNode] = {}
        bounds: dict[str, tuple[int, int]] = {}
        title = ""

        def walk(node: Any) -> None:
            nonlocal title
            if node is None or len(nodes) >= MAX_NODES:
                return
            role = str(node.role or "").lower()
            name = " ".join(str(node.name or "").split())[:160]
            states = {str(s).lower() for s in node.states or []}
            box = node.bounds
            seen = box is not None and (box.width or 0) > 0 and (box.height or 0) > 0
            if role == "frame" and name and not title:
                title = name
            # A text leaf that repeats its link's or heading's name adds nothing.
            repeat = role == "static" and nodes and name == next(reversed(nodes.values())).name
            if (
                node.id
                and seen
                and "showing" in states
                and role in _ROLES
                and (name or role in _FIELD_ROLES)
                and not repeat
                and name not in _WINDOW_BUTTONS
            ):
                password = role == "password text" or "protected" in states
                nodes[node.id] = PageNode(ref=node.id, role=role, name=name, password=password)
                bounds[node.id] = (int(box.x + box.width / 2), int(box.y + box.height / 2))
            for child in node.children or []:
                walk(child)

        for app in apps:
            walk(app)
        self._nodes[sandbox_id], self._bounds[sandbox_id] = nodes, bounds
        if not apps:
            title = "No browser window is open. Call browser_open first."
        truncated = bool(tree.truncated) or len(nodes) >= MAX_NODES
        return PageSnapshot(
            title=title[:200], url="", nodes=list(nodes.values()), truncated=truncated
        )

    async def node(self, sandbox_id: str, ref: str) -> PageNode | None:
        return self._nodes.get(sandbox_id, {}).get(ref)

    @_guard
    async def click(self, sandbox_id: str, ref: str) -> None:
        sb = await self._ready(sandbox_id)
        try:
            await sb.computer_use.accessibility.invoke_node(ref)
        except DaytonaError:
            # Not every node has an action of its own: click the middle of it instead.
            at = self._bounds.get(sandbox_id, {}).get(ref)
            if at is None:
                raise
            await sb.computer_use.mouse.click(at[0], at[1])

    @_guard
    async def type(self, sandbox_id: str, ref: str, text: str, enter: bool = False) -> None:
        sb = await self._ready(sandbox_id)
        await sb.computer_use.accessibility.focus_node(ref)
        await sb.computer_use.keyboard.type(text)
        if enter:
            await sb.computer_use.keyboard.press("enter")

    # --- Screen and input ------------------------------------------------------------------------

    async def _screen_size(self, sb: Any) -> tuple[int, int]:
        size = self._size.get(sb.id)
        if size is None:
            info = await sb.computer_use.display.get_info()
            first = (info.displays or [None])[0]
            size = (
                int(getattr(first, "width", 0) or 1024),
                int(getattr(first, "height", 0) or 768),
            )
            self._size[sb.id] = size
        return size

    @_guard
    async def screen(self, sandbox_id: str, live: bool = True) -> Frame:
        sb = await self._ready(sandbox_id)
        width, height = await self._screen_size(sb)
        options = ScreenshotOptions(
            fmt="jpeg",
            quality=LIVE_QUALITY if live else SHOT_QUALITY,
            show_cursor=True,
            scale=min(1.0, MAX_FRAME_WIDTH / width),
        )
        shot = await sb.computer_use.screenshot.take_compressed(options)
        data = base64.b64decode(shot.screenshot or "")
        # The picture comes from inside the sandbox: accept a JPEG and nothing else.
        if not data.startswith(b"\xff\xd8"):
            raise ProviderError("The computer sent a picture Polly could not read.")
        return Frame(data=data, mime="image/jpeg", width=width, height=height)

    @_guard
    async def send_input(self, sandbox_id: str, event: InputEvent) -> None:
        sb = await self._ready(sandbox_id)
        mouse, keyboard = sb.computer_use.mouse, sb.computer_use.keyboard
        if event.kind == "move":
            await mouse.move(event.x, event.y)
        elif event.kind == "down":
            await mouse.down(event.x, event.y, event.button)
        elif event.kind == "up":
            await mouse.up(event.x, event.y, event.button)
        elif event.kind == "click":
            await mouse.click(event.x, event.y, event.button, event.double)
        elif event.kind == "scroll" and event.steps:
            await mouse.scroll(
                event.x, event.y, "down" if event.steps > 0 else "up", min(abs(event.steps), 10)
            )
        elif event.kind == "text" and event.text:
            await keyboard.type(event.text)
        elif event.kind == "key" and event.key:
            await keyboard.press(event.key, event.modifiers or None)

    @_guard
    async def keep_awake(self, sandbox_id: str) -> None:
        sb = await self._sb(sandbox_id)
        await sb.refresh_activity()

    async def close(self) -> None:
        client, self._client = self._client, None
        self._boxes.clear()
        if client is not None:
            # Closing must not raise on the way out.
            with contextlib.suppress(Exception):
                await client.close()
