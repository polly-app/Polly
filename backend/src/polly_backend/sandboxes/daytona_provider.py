"""The real provider: Daytona, through `AsyncDaytona`. The only file that imports the SDK.

Names checked against SDK 0.232 (see the design's "Confirmed in implementation"). The key is
handed to `DaytonaConfig` and stays inside the client: it is never logged, never put in an
error message and never sent into a sandbox."""

import base64
import contextlib
import json
import re
import secrets as random_names
import shlex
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
from daytona.common.secret import CreateSecretParams, UpdateSecretParams

from .provider import (
    ExecResult,
    FieldKind,
    Frame,
    InputEvent,
    Location,
    NavTarget,
    Network,
    PageNode,
    PageSnapshot,
    ProviderError,
    SandboxInfo,
    SandboxNotFound,
    SandboxState,
    Tab,
)

# Seconds allowed for the slow calls.
CREATE_TIMEOUT = 120
START_TIMEOUT = 120
STOP_TIMEOUT = 60
# The live view's picture: small and quick. The agent's screenshot: sharper.
LIVE_QUALITY, SHOT_QUALITY = 55, 80
MAX_FRAME_WIDTH = 1280
MAX_NODES = 250
# Polly's browser helper (Chromium with a debugging port, driven by agent-browser).
_HELPER = (Path(__file__).parent / "browser_helper.sh").read_bytes()
HELPER_PATH = "/home/daytona/.polly/bin/pb"
_FIELD_ROLES = {"textbox", "searchbox", "combobox", "spinbutton"}
# A field whose label says it holds a secret is marked for the agent; the real check reads the
# field's own type before anything is typed.
_SECRET_NAME = re.compile(
    r"pass(word|code|phrase)|\bpin\b|one.?time|verification code|cvc|cvv", re.IGNORECASE
)
_REF = re.compile(r"\[(?:[^\]]*?, )?ref=(e\d+)[^\]]*\](?::\s*(.*))?$")
# Where the page sits on the screen: window position, outer and inner size, pixel ratio.
_WINDOW_JS = (
    "JSON.stringify([screenX,screenY,outerWidth,outerHeight,innerWidth,innerHeight,"
    "devicePixelRatio])"
)


def _json_line(out: str) -> dict | None:
    """agent-browser's JSON reply: the last line that parses (warnings may come first)."""
    for line in reversed(out.splitlines()):
        line = line.strip()
        if line.startswith("{"):
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if isinstance(value, dict):
                return value
    return None


def _helper_error(out: str) -> str:
    said = next((ln.split("polly:", 1)[1].strip() for ln in out.splitlines() if "polly:" in ln), "")
    return f"The browser could not start: {said}." if said else "The browser could not start."


def _browser_error(text: str) -> str:
    text = " ".join(text.split())[:240]
    if text.lower().startswith("unknown ref"):
        return "That ref is not on the page any more. Take a new browser_snapshot and use a ref from it."
    return f"The browser said: {text}" if text else "The browser could not do that."


def _ordered_refs(text: str, refs: dict) -> list[str]:
    """Refs in the order the page shows them (the outline), then any the outline left out."""
    seen: list[str] = []
    for line in text.splitlines():
        match = _REF.search(line)
        if match and match.group(1) in refs and match.group(1) not in seen:
            seen.append(match.group(1))
    rest = sorted(
        (r for r in refs if r not in seen), key=lambda r: int(r[1:]) if r[1:].isdigit() else 0
    )
    return (seen + rest)[:MAX_NODES]


def _values(text: str) -> dict[str, str]:
    """What is typed in each field, from the outline ("textbox "Email" [ref=e4]: ada@...")."""
    found = {}
    for line in text.splitlines():
        match = _REF.search(line)
        if match and match.group(2):
            found[match.group(1)] = match.group(2).strip()[:200]
    return found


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
        # Sandboxes where this process has put the browser helper and started the browser.
        self._helper: set[str] = set()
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
        for cache in (self._boxes, self._size, self._nodes):
            cache.pop(sandbox_id, None)
        self._desktop.discard(sandbox_id)
        self._helper.discard(sandbox_id)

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
        secrets: dict[str, str] | None = None,
    ) -> SandboxInfo:
        params = CreateSandboxFromSnapshotParams(
            snapshot=snapshot or None,
            labels=labels,
            # Minutes. Never 0: that would mean "run forever".
            auto_stop_interval=max(1, auto_stop_minutes),
            public=False,
            domain_allow_list=",".join(network.allow_domains) or None,
            secrets=dict(secrets) if secrets else None,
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
        # The desktop and the browser do not survive a stop: both start again when needed.
        self._desktop.discard(sandbox_id)
        self._helper.discard(sandbox_id)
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
        self._helper.discard(sandbox_id)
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

    async def _with_browser(self, sandbox_id: str) -> Any:
        """The sandbox with its desktop and Polly's browser helper in place. The helper starts
        Chromium (with its debugging port on the sandbox's own 127.0.0.1) when it is not running,
        so a browser that was closed comes back on the next call."""
        sb = await self._ready(sandbox_id)
        if sandbox_id not in self._helper:
            await sb.fs.upload_file(_HELPER, HELPER_PATH)
            env = f"POLLY_BROWSER={shlex.quote(self._browser)} " if self._browser else ""
            done = await sb.process.exec(f"{env}sh {HELPER_PATH} up 2>&1", timeout=180)
            if int(done.exit_code) != 0:
                raise ProviderError(_helper_error(str(done.result or "")))
            self._helper.add(sandbox_id)
        return sb

    async def _ab(
        self,
        sandbox_id: str,
        *args: str,
        timeout: int = 40,
        fill_file: str = "",
    ) -> Any:
        """One agent-browser command through the helper; its `data`. Raises `ProviderError`
        with agent-browser's own words when the command failed."""
        sb = await self._with_browser(sandbox_id)
        env = f"POLLY_FILL_FILE={shlex.quote(fill_file)} " if fill_file else ""
        if self._browser:
            env += f"POLLY_BROWSER={shlex.quote(self._browser)} "
        # `--json` goes before a `--`: whatever follows `--` is typed literally.
        parts = list(args)
        cut = parts.index("--") if "--" in parts else len(parts)
        line = shlex.join([*parts[:cut], "--json", *parts[cut:]])
        done = await sb.process.exec(f"{env}sh {HELPER_PATH} {line} 2>&1", timeout=timeout)
        out = str(done.result or "").strip()
        reply = _json_line(out)
        if reply is None:
            if "polly:" in out:
                # The helper's own failure (no browser, download blocked): start over next time.
                self._helper.discard(sandbox_id)
                raise ProviderError(_helper_error(out))
            raise ProviderError("The browser did not answer. Try again.")
        if not reply.get("success"):
            raise ProviderError(_browser_error(str(reply.get("error") or "")))
        return reply.get("data")

    @_guard
    async def browser_open(self, sandbox_id: str, url: str, new_tab: bool = False) -> None:
        if new_tab:
            await self._ab(sandbox_id, "tab", "new", url, timeout=60)
        else:
            await self._ab(sandbox_id, "open", url, timeout=60)
        self._nodes.pop(sandbox_id, None)

    @_guard
    async def browser_snapshot(self, sandbox_id: str) -> PageSnapshot:
        data = await self._ab(sandbox_id, "snapshot", "-i")
        data = data if isinstance(data, dict) else {}
        text = str(data.get("snapshot") or "")
        refs = data.get("refs") if isinstance(data.get("refs"), dict) else {}
        values = _values(text)
        nodes: dict[str, PageNode] = {}
        for ref in _ordered_refs(text, refs):
            item = refs.get(ref) or {}
            role = str(item.get("role") or "")
            name = " ".join(str(item.get("name") or "").split())[:160]
            nodes[ref] = PageNode(
                ref=ref,
                role=role,
                name=name,
                value=values.get(ref, ""),
                password=role in _FIELD_ROLES and bool(_SECRET_NAME.search(name)),
            )
        self._nodes[sandbox_id] = nodes
        where = await self.location(sandbox_id)
        tabs = await self.tabs(sandbox_id)
        return PageSnapshot(
            title=where.title if where else "",
            url=where.url if where else str(data.get("origin") or ""),
            nodes=list(nodes.values()),
            truncated=len(nodes) >= MAX_NODES,
            text=text,
            tabs=tabs,
        )

    async def node(self, sandbox_id: str, ref: str) -> PageNode | None:
        return self._nodes.get(sandbox_id, {}).get(ref.lstrip("@"))

    @_guard
    async def click(self, sandbox_id: str, ref: str) -> None:
        await self._ab(sandbox_id, "click", "@" + ref.lstrip("@"))

    @_guard
    async def type(self, sandbox_id: str, ref: str, text: str, enter: bool = False) -> None:
        await self._ab(sandbox_id, "fill", "@" + ref.lstrip("@"), "--", text)
        if enter:
            await self._ab(sandbox_id, "press", "Enter")

    @_guard
    async def field_kind(self, sandbox_id: str, ref: str) -> FieldKind:
        target = "@" + ref.lstrip("@")
        node = await self.node(sandbox_id, ref)
        if node is not None and node.role not in _FIELD_ROLES:
            return "none"
        kind = str(await self._attr(sandbox_id, target, "type") or "").lower()
        auto = str(await self._attr(sandbox_id, target, "autocomplete") or "").lower()
        if kind == "password" or "password" in auto:
            return "password"
        if "one-time-code" in auto:
            return "code"
        if auto.startswith("cc-") or " cc-" in auto:
            return "card"
        return "text"

    async def _attr(self, sandbox_id: str, target: str, name: str) -> str | None:
        data = await self._ab(sandbox_id, "get", "attr", target, name)
        value = data.get("value") if isinstance(data, dict) else None
        return value if isinstance(value, str) else None

    @_guard
    async def fill(self, sandbox_id: str, ref: str, value: str) -> None:
        # The value goes into a file only this command reads (and deletes before it runs), not
        # onto a command line.
        path = f"/tmp/.polly-fill-{random_names.token_hex(8)}"
        sb = await self._with_browser(sandbox_id)
        await sb.fs.upload_file(value.encode(), path)
        try:
            await self._ab(sandbox_id, "fill", "@" + ref.lstrip("@"), fill_file=path)
        finally:
            with contextlib.suppress(Exception):
                await sb.process.exec(f"rm -f {shlex.quote(path)}", timeout=10)

    @_guard
    async def go(self, sandbox_id: str, to: NavTarget) -> None:
        try:
            await self._ab(sandbox_id, to, timeout=45)
        except ProviderError as e:
            # The page moved on while agent-browser was still reading it: that is the point.
            if "navigated" not in str(e).lower():
                raise
        self._nodes.pop(sandbox_id, None)

    @_guard
    async def press(self, sandbox_id: str, key: str) -> None:
        await self._ab(sandbox_id, "press", key)

    @_guard
    async def scroll(self, sandbox_id: str, direction: str, amount: int) -> None:
        await self._ab(sandbox_id, "scroll", direction, str(amount))

    @_guard
    async def tabs(self, sandbox_id: str) -> list[Tab]:
        data = await self._ab(sandbox_id, "tab")
        rows = data.get("tabs") if isinstance(data, dict) else None
        return [
            Tab(
                id=str(t.get("tabId") or ""),
                title=str(t.get("title") or "")[:200],
                url=str(t.get("url") or "")[:500],
                active=t.get("active") is True,
            )
            for t in rows or []
            if isinstance(t, dict) and t.get("type", "page") == "page"
        ]

    @_guard
    async def switch_tab(self, sandbox_id: str, tab_id: str) -> None:
        await self._ab(sandbox_id, "tab", tab_id)
        self._nodes.pop(sandbox_id, None)

    @_guard
    async def location(self, sandbox_id: str) -> Location | None:
        if sandbox_id not in self._helper:
            return None
        url = await self._ab(sandbox_id, "get", "url")
        title = await self._ab(sandbox_id, "get", "title")
        return Location(
            url=str((url or {}).get("url") or "")[:500],
            title=str((title or {}).get("title") or "")[:200],
        )

    @_guard
    async def point_of(self, sandbox_id: str, ref: str) -> tuple[int, int] | None:
        try:
            box = await self._ab(sandbox_id, "get", "box", "@" + ref.lstrip("@"))
            frame = await self._ab(sandbox_id, "eval", _WINDOW_JS)
        except ProviderError:
            return None
        try:
            sx, sy, ow, oh, iw, ih, dpr = json.loads(str((frame or {}).get("result") or "[]"))
            x = sx + (ow - iw) / 2 + (box["x"] + box["width"] / 2) * dpr
            y = sy + (oh - ih) + (box["y"] + box["height"] / 2) * dpr
        except (ValueError, TypeError, KeyError):
            return None
        return int(x), int(y)

    # --- Secrets ---------------------------------------------------------------------------------

    @_guard
    async def put_secret(self, name: str, value: str, hosts: list[str]) -> None:
        service = self._daytona().secret
        found = await self._secret_id(name)
        if found:
            await service.update(found, UpdateSecretParams(value=value, hosts=hosts))
        else:
            await service.create(CreateSecretParams(name=name, value=value, hosts=hosts))

    async def _secret_id(self, name: str) -> str | None:
        page = await self._daytona().secret.list(name=name, limit=50)
        return next((x.id for x in page.items if x.name == name), None)

    @_guard
    async def remove_secret(self, name: str) -> None:
        found = await self._secret_id(name)
        if found:
            with contextlib.suppress(DaytonaNotFoundError):
                await self._daytona().secret.delete(found)

    @_guard
    async def mount_secrets(self, sandbox_id: str, secrets_map: dict[str, str]) -> None:
        sb = await self._sb(sandbox_id)
        await sb.update_secrets(dict(secrets_map))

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
