"""An in-memory stand-in for Daytona, chosen with `POLLY_SANDBOX_FAKE=1` and used by every test.

It keeps sandboxes, their files and a pretend browser, and draws the screen as an SVG picture,
so the whole feature (start, watch, take over, type, hand back) can be tried with no key and
no network. The pretend browser has three pages: a start page, a sign-in form for any address
that looks like one, and a "signed in" page. A sign-in is remembered across stop and start,
like a real browser profile on the sandbox disk."""

import asyncio
from dataclasses import dataclass, field
from html import escape
from urllib.parse import urlparse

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
    Tab,
)

WIDTH, HEIGHT = 1024, 640
_FIELD_X, _FIELD_W, _FIELD_H, _FIELD_Y0, _FIELD_GAP = 312, 400, 40, 262, 58
_FIELDS = ("textbox", "password")


@dataclass
class _Box:
    info: SandboxInfo
    snapshot: str = ""
    auto_stop_minutes: int = 0
    network: Network = field(default_factory=Network)
    files: dict[str, bytes] = field(default_factory=dict)
    commands: list[str] = field(default_factory=list)
    inputs: list[InputEvent] = field(default_factory=list)
    signed_in: set[str] = field(default_factory=set)
    url: str = ""
    title: str = "New tab"
    note: str = ""
    nodes: list[PageNode] = field(default_factory=list)
    focus: str = ""
    cursor: tuple[int, int] = (WIDTH // 2, HEIGHT // 2)
    history: list[str] = field(default_factory=list)
    ahead: list[str] = field(default_factory=list)
    # Environment variable -> secret name, as `mount_secrets` left it.
    secrets: dict[str, str] = field(default_factory=dict)
    # Values put into fields by `fill`, by ref (the page shows dots for a password).
    filled: dict[str, str] = field(default_factory=dict)


def _host(url: str) -> str:
    return urlparse(url).hostname or url


def _looks_like_sign_in(url: str) -> bool:
    lowered = url.lower()
    return any(word in lowered for word in ("login", "signin", "sign-in", "sign_in", "auth"))


class FakeProvider:
    def __init__(self, delay: float = 0.0) -> None:
        self.delay = delay
        self.boxes: dict[str, _Box] = {}
        self.created = 0
        # Tests: `fail["start"] = ["message"]` makes the next start raise with that message.
        self.fail: dict[str, list[str]] = {}
        self.calls: list[tuple[str, str]] = []
        # Stored secrets: name -> (value, hosts). A sandbox only ever sees a placeholder.
        self.secrets: dict[str, tuple[str, list[str]]] = {}

    # --- Test helpers ----------------------------------------------------------------------------

    def set_state(self, sandbox_id: str, state: str, error: str = "") -> None:
        """What Daytona does on its own: an auto-stop, a sandbox going into error."""
        box = self.boxes[sandbox_id]
        box.info.state = state  # type: ignore[assignment]
        box.info.error = error

    def _trip(self, op: str, sandbox_id: str = "") -> None:
        self.calls.append((op, sandbox_id))
        queued = self.fail.get(op)
        if queued:
            raise ProviderError(queued.pop(0))

    def _box(self, sandbox_id: str) -> _Box:
        box = self.boxes.get(sandbox_id)
        if box is None:
            raise SandboxNotFound("That computer no longer exists.")
        return box

    def _running(self, sandbox_id: str) -> _Box:
        box = self._box(sandbox_id)
        if box.info.state != "started":
            raise ProviderError("The computer is not running.")
        return box

    # --- Lifecycle -------------------------------------------------------------------------------

    async def create(
        self,
        agent_id: str,
        labels: dict[str, str],
        snapshot: str,
        auto_stop_minutes: int,
        network: Network,
        secrets: dict[str, str] | None = None,
    ) -> SandboxInfo:
        await asyncio.sleep(self.delay)
        self._trip("create")
        self.created += 1
        info = SandboxInfo(id=f"fake-{self.created}", state="started", labels=dict(labels))
        box = _Box(
            info=info,
            snapshot=snapshot,
            auto_stop_minutes=auto_stop_minutes,
            network=network,
            secrets=dict(secrets or {}),
        )
        self.boxes[info.id] = box
        self._show_start_page(box)
        return _copy(info)

    async def get(self, sandbox_id: str) -> SandboxInfo:
        self._trip("get", sandbox_id)
        return _copy(self._box(sandbox_id).info)

    async def find_by_label(self, labels: dict[str, str]) -> list[SandboxInfo]:
        self._trip("find")
        return [
            _copy(box.info)
            for box in self.boxes.values()
            if all(box.info.labels.get(k) == v for k, v in labels.items())
        ]

    async def start(self, sandbox_id: str) -> SandboxInfo:
        box = self._box(sandbox_id)
        await asyncio.sleep(self.delay)
        self._trip("start", sandbox_id)
        box.info.state, box.info.error = "started", ""
        return _copy(box.info)

    async def stop(self, sandbox_id: str) -> None:
        self._trip("stop", sandbox_id)
        self._box(sandbox_id).info.state = "stopped"

    async def delete(self, sandbox_id: str) -> None:
        self._trip("delete", sandbox_id)
        self.boxes.pop(sandbox_id, None)

    # --- Shell and files -------------------------------------------------------------------------

    async def exec(
        self, sandbox_id: str, command: str, cwd: str | None, timeout: int
    ) -> ExecResult:
        box = self._running(sandbox_id)
        self._trip("exec", sandbox_id)
        box.commands.append(command)
        if command.startswith("echo "):
            text = command[5:]
            # A mounted secret reads as its placeholder, never its value (like Daytona).
            for env in box.secrets:
                text = text.replace(f"${env}", placeholder(box.secrets[env]))
            return ExecResult(0, text + "\n")
        if command == "pwd":
            return ExecResult(0, (cwd or "/home/daytona") + "\n")
        if command.startswith("exit "):
            return ExecResult(int(command[5:] or 1), "")
        return ExecResult(0, f"(pretend computer) ran: {command}\n")

    async def read_file(self, sandbox_id: str, path: str) -> bytes:
        box = self._running(sandbox_id)
        self._trip("read_file", sandbox_id)
        if path not in box.files:
            raise ProviderError(f"There is no file at {path}.")
        return box.files[path]

    async def write_file(self, sandbox_id: str, path: str, data: bytes) -> None:
        box = self._running(sandbox_id)
        self._trip("write_file", sandbox_id)
        box.files[path] = data

    # --- The pretend browser ---------------------------------------------------------------------

    def _show_start_page(self, box: _Box) -> None:
        box.url, box.title, box.note, box.focus = "", "New tab", "", ""
        box.nodes = [PageNode("e1", "textbox", "Search or type a web address")]

    def _show(self, box: _Box, url: str, *, remember: bool = True) -> None:
        host = _host(url)
        if remember and box.url and box.url != url:
            box.history.append(box.url)
            box.ahead.clear()
        box.url, box.note, box.focus = url, "", ""
        box.filled.clear()
        if host in box.signed_in:
            box.title = f"Welcome to {host}"
            box.note = "You are signed in."
            box.nodes = [PageNode("e1", "link", "Home"), PageNode("e2", "button", "Sign out")]
        elif _looks_like_sign_in(url):
            box.title = f"Sign in to {host}"
            box.nodes = [
                PageNode("e1", "textbox", "Email"),
                PageNode("e2", "password", "Password", password=True),
                PageNode("e3", "button", "Sign in"),
            ]
        else:
            box.title = host
            box.nodes = [
                PageNode("e1", "link", "Home"),
                PageNode("e2", "textbox", "Search"),
                PageNode("e3", "button", "Search"),
                PageNode("e4", "link", "Sign in"),
            ]

    def _press(self, box: _Box, node: PageNode) -> None:
        host = _host(box.url)
        if node.role in _FIELDS:
            box.focus = node.ref
        elif node.name == "Sign in" and node.role == "link":
            self._show(box, f"https://{host}/login")
        elif node.name == "Sign in":
            if all(n.value for n in box.nodes if n.role in _FIELDS):
                box.signed_in.add(host)
                self._show(box, f"https://{host}/")
            else:
                box.note = "Fill in both fields first."
        elif node.name == "Sign out":
            box.signed_in.discard(host)
            self._show(box, f"https://{host}/login")
        elif node.name == "Home":
            self._show(box, f"https://{host}/")
        elif node.name == "Search":
            query = next((n.value for n in box.nodes if n.role == "textbox"), "")
            box.note = f"Results for: {query}" if query else "Type something to search for."

    def _find(self, box: _Box, ref: str) -> PageNode:
        node = next((n for n in box.nodes if n.ref == ref), None)
        if node is None:
            raise ProviderError(f"There is nothing called {ref} on the page. Take a new snapshot.")
        return node

    async def browser_open(self, sandbox_id: str, url: str, new_tab: bool = False) -> None:
        box = self._running(sandbox_id)
        self._trip("browser_open", sandbox_id)
        self._show(box, url)

    async def browser_snapshot(self, sandbox_id: str) -> PageSnapshot:
        box = self._running(sandbox_id)
        self._trip("browser_snapshot", sandbox_id)
        nodes = [
            PageNode(n.ref, n.role, n.name, "" if n.password else n.value, n.password)
            for n in box.nodes
        ]
        lines = [f'- heading "{box.title}" [level=1]']
        for n in nodes:
            role = "textbox" if n.role in _FIELDS else n.role
            shown = f": {n.value}" if n.value else ""
            lines.append(f'- {role} "{n.name}" [ref={n.ref}]{shown}')
        return PageSnapshot(
            title=box.title,
            url=box.url,
            nodes=nodes,
            text="\n".join(lines),
            tabs=[Tab(id="t1", title=box.title, url=box.url, active=True)],
        )

    async def node(self, sandbox_id: str, ref: str) -> PageNode | None:
        return next((n for n in self._box(sandbox_id).nodes if n.ref == ref), None)

    async def click(self, sandbox_id: str, ref: str) -> None:
        box = self._running(sandbox_id)
        self._trip("click", sandbox_id)
        self._press(box, self._find(box, ref))

    async def type(self, sandbox_id: str, ref: str, text: str, enter: bool = False) -> None:
        box = self._running(sandbox_id)
        self._trip("type", sandbox_id)
        node = self._find(box, ref)
        if node.role not in _FIELDS:
            raise ProviderError(f"{ref} is not a text field.")
        node.value += text
        box.focus = ref
        if enter:
            self._enter(box)

    async def field_kind(self, sandbox_id: str, ref: str) -> FieldKind:
        node = next((n for n in self._running(sandbox_id).nodes if n.ref == ref), None)
        if node is None or node.role not in _FIELDS:
            return "none"
        return "password" if node.role == "password" else "text"

    async def fill(self, sandbox_id: str, ref: str, value: str) -> None:
        box = self._running(sandbox_id)
        self._trip("fill", sandbox_id)
        node = self._find(box, ref)
        if node.role not in _FIELDS:
            raise ProviderError(f"{ref} is not a text field.")
        node.value = value
        box.filled[ref] = value
        box.focus = ref

    async def go(self, sandbox_id: str, to: NavTarget) -> None:
        box = self._running(sandbox_id)
        self._trip("go", sandbox_id)
        if to == "back" and box.history:
            box.ahead.append(box.url)
            self._show(box, box.history.pop(), remember=False)
        elif to == "forward" and box.ahead:
            box.history.append(box.url)
            self._show(box, box.ahead.pop(), remember=False)
        elif to == "reload" and box.url:
            self._show(box, box.url, remember=False)

    async def press(self, sandbox_id: str, key: str) -> None:
        box = self._running(sandbox_id)
        self._trip("press", sandbox_id)
        if key.lower() == "enter":
            self._enter(box)

    async def scroll(self, sandbox_id: str, direction: str, amount: int) -> None:
        self._running(sandbox_id)
        self._trip("scroll", sandbox_id)

    async def tabs(self, sandbox_id: str) -> list[Tab]:
        box = self._running(sandbox_id)
        return [Tab(id="t1", title=box.title, url=box.url, active=True)]

    async def switch_tab(self, sandbox_id: str, tab_id: str) -> None:
        self._running(sandbox_id)
        if tab_id != "t1":
            raise ProviderError("There is no such tab.")

    async def location(self, sandbox_id: str) -> Location | None:
        box = self._box(sandbox_id)
        if box.info.state != "started":
            return None
        return Location(url=box.url, title=box.title, can_go_back=bool(box.history))

    async def point_of(self, sandbox_id: str, ref: str) -> tuple[int, int] | None:
        box = self._running(sandbox_id)
        for index, node in enumerate(box.nodes):
            if node.ref == ref:
                x, y, w, h = self._bounds(index)
                return x + w // 2, y + h // 2
        return None

    # --- Secrets ---------------------------------------------------------------------------------

    async def put_secret(self, name: str, value: str, hosts: list[str]) -> None:
        self._trip("put_secret")
        self.secrets[name] = (value, list(hosts))

    async def remove_secret(self, name: str) -> None:
        self._trip("remove_secret")
        self.secrets.pop(name, None)

    async def mount_secrets(self, sandbox_id: str, secrets: dict[str, str]) -> None:
        box = self._box(sandbox_id)
        self._trip("mount_secrets", sandbox_id)
        missing = [name for name in secrets.values() if name not in self.secrets]
        if missing:
            raise ProviderError(f"There is no stored secret called {missing[0]}.")
        box.secrets = dict(secrets)

    def _enter(self, box: _Box) -> None:
        button = next((n for n in box.nodes if n.role == "button"), None)
        if button is not None:
            self._press(box, button)

    # --- Screen and input ------------------------------------------------------------------------

    def _bounds(self, index: int) -> tuple[int, int, int, int]:
        return _FIELD_X, _FIELD_Y0 + index * _FIELD_GAP, _FIELD_W, _FIELD_H

    async def send_input(self, sandbox_id: str, event: InputEvent) -> None:
        box = self._running(sandbox_id)
        self._trip("input", sandbox_id)
        box.inputs.append(event)
        if event.kind in ("move", "down", "up", "click"):
            box.cursor = (max(0, min(WIDTH, event.x)), max(0, min(HEIGHT, event.y)))
        # The page sends a press as "down" then "up": the release is what clicks.
        if event.kind in ("click", "up"):
            for index, node in enumerate(box.nodes):
                x, y, w, h = self._bounds(index)
                if x <= event.x <= x + w and y <= event.y <= y + h:
                    self._press(box, node)
                    break
            else:
                box.focus = ""
            return
        focused = next((n for n in box.nodes if n.ref == box.focus), None)
        if event.kind == "text" and focused is not None:
            focused.value += event.text
        elif event.kind == "key":
            key = event.key.lower()
            if key == "enter":
                self._enter(box)
            elif key == "tab":
                fields = [n for n in box.nodes if n.role in _FIELDS]
                if fields:
                    at = fields.index(focused) if focused in fields else -1
                    box.focus = fields[(at + 1) % len(fields)].ref
            elif focused is None:
                return
            elif key == "backspace":
                focused.value = focused.value[:-1]
            elif len(event.key) == 1 and not set(event.modifiers) & {"ctrl", "alt", "cmd"}:
                focused.value += event.key

    async def screen(self, sandbox_id: str, live: bool = True) -> Frame:
        box = self._running(sandbox_id)
        return Frame(
            data=_draw(self, box).encode(), mime="image/svg+xml", width=WIDTH, height=HEIGHT
        )

    async def keep_awake(self, sandbox_id: str) -> None:
        self._trip("keep_awake", sandbox_id)

    async def close(self) -> None:
        return None


def placeholder(secret_name: str) -> str:
    """What a sandbox sees instead of a secret's value."""
    return f"fake_secret_{abs(hash(secret_name)) % 10**10:010d}"


def _copy(info: SandboxInfo) -> SandboxInfo:
    return SandboxInfo(id=info.id, state=info.state, labels=dict(info.labels), error=info.error)


def _draw(provider: FakeProvider, box: _Box) -> str:
    """The screen as an SVG: a desktop, one browser window, the page, the pointer."""
    font = "font-family='-apple-system, Helvetica, Arial, sans-serif'"
    out = [
        (
            f"<svg xmlns='http://www.w3.org/2000/svg' width='{WIDTH}' height='{HEIGHT}' "
            f"viewBox='0 0 {WIDTH} {HEIGHT}'>"
        ),
        (
            "<defs><linearGradient id='d' x1='0' y1='0' x2='0' y2='1'>"
            "<stop offset='0' stop-color='#3b4a8f'/><stop offset='1' stop-color='#1d2247'/>"
            "</linearGradient></defs>"
        ),
        f"<rect width='{WIDTH}' height='{HEIGHT}' fill='url(#d)'/>",
        (
            f"<text x='20' y='24' {font} font-size='13' fill='#c9cff5'>Pretend computer "
            f"({escape(box.info.id)}). Nothing here is real.</text>"
        ),
        "<rect x='40' y='40' width='944' height='568' rx='14' fill='#ffffff'/>",
        "<rect x='40' y='40' width='944' height='56' rx='14' fill='#e9ebf5'/>",
        "<rect x='40' y='76' width='944' height='20' fill='#e9ebf5'/>",
        (
            "<circle cx='66' cy='68' r='6' fill='#ff6b6b'/><circle cx='86' cy='68' r='6' fill='#ffc145'/>"
            "<circle cx='106' cy='68' r='6' fill='#3ecf7a'/>"
        ),
        "<rect x='134' y='52' width='820' height='32' rx='16' fill='#ffffff'/>",
        (
            f"<text x='152' y='73' {font} font-size='14' fill='#4a4f6b'>"
            f"{escape(box.url or 'Search or type a web address')}</text>"
        ),
        (
            f"<text x='512' y='176' text-anchor='middle' {font} font-size='30' font-weight='700' "
            f"fill='#1c1f3a'>{escape(box.title)}</text>"
        ),
    ]
    if box.note:
        out.append(
            f"<text x='512' y='214' text-anchor='middle' {font} font-size='15' fill='#5b6187'>"
            f"{escape(box.note)}</text>"
        )
    for index, node in enumerate(box.nodes):
        x, y, w, h = provider._bounds(index)
        mid = y + h / 2 + 5
        if node.role in _FIELDS:
            edge = "#6c5ce7" if node.ref == box.focus else "#c5c9de"
            shown = "•" * len(node.value) if node.password else node.value
            label = escape(shown) if shown else escape(node.name)
            ink = "#1c1f3a" if shown else "#9aa0bd"
            out.append(
                f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='10' fill='#ffffff' "
                f"stroke='{edge}' stroke-width='2'/>"
                f"<text x='{x + 14}' y='{mid}' {font} font-size='15' fill='{ink}'>{label}</text>"
            )
        elif node.role == "button":
            out.append(
                f"<rect x='{x}' y='{y}' width='{w}' height='{h}' rx='20' fill='#6c5ce7'/>"
                f"<text x='{x + w / 2}' y='{mid}' text-anchor='middle' {font} font-size='15' "
                f"font-weight='700' fill='#ffffff'>{escape(node.name)}</text>"
            )
        else:
            out.append(
                f"<text x='{x + w / 2}' y='{mid}' text-anchor='middle' {font} font-size='15' "
                f"fill='#4b5bd6' text-decoration='underline'>{escape(node.name)}</text>"
            )
    cx, cy = box.cursor
    out.append(
        f"<path d='M{cx} {cy} l0 18 l5 -4 l4 9 l3 -1 l-4 -9 l7 0 z' fill='#ffffff' stroke='#1c1f3a' "
        "stroke-width='1.2'/>"
    )
    out.append("</svg>")
    return "".join(out)
