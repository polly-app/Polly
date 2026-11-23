"""The backend's side of the Mac app's native bridge (`WS /companion/native`) and the grants.

Ops (`snapshot`, `click`, `type`, ...) go to the app as `{id, op, args, app, target, askId?}` and
come back as `{id, ok, error?, ...}`; the id matches them and a call that gets no answer in 5 s
ends with `{ok: false, error: "timeout"}`.

An op in the `ask` class does not run on a token alone (design D18). The tool call opens an ask
in the `AskLedger` (it blocks, like the Composio gate) and the app shows Allow and Deny. The press
reaches only `messageHandlers.polly`; Swift mints a `Grant` in its own `GrantStore` and tells this
side with a `grant` (or `deny`) frame on the native socket. This side then sends the op with the
`askId`; Swift runs it only when a matching unused grant exists. Nothing on the HTTP side (the
`/approvals` routes included) can resolve an ask: `AskLedger.resolve` is called from the native
socket's frames only.

shortcut: the native socket is authenticated by the same token as every route, so a process that
holds the token could open it and send a `grant` frame. That only unblocks the waiting tool call;
the op still goes to the real app, whose `GrantStore` refuses it without a real press. Upgrade
when a second client of the socket exists (one connection, a per-launch secret from the app)."""

import asyncio
import hashlib
import itertools
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Literal

log = logging.getLogger("polly.companion.native")

TIMEOUT_SECONDS = 5.0
GRANT_TTL_MS = 60_000

RiskClass = Literal["allow", "ask", "deny"]

# The class lookup only. shortcut: a skeleton, so every op that does something is `ask`; M10 puts
# the real table (labels, apps, secure fields) in `risk.py` and `RiskGuard`.
OP_CLASSES: dict[str, RiskClass] = {
    "snapshot": "allow",
    "click": "ask",
    "type": "ask",
    "press": "ask",
    "scroll": "ask",
    "select": "ask",
    "open_app": "ask",
}


def risk_class(op: str) -> RiskClass:
    """An op the table does not know is asked about."""
    return OP_CLASSES.get(op, "ask")


def action_digest(op: str, app: str, target: str) -> str:
    """The same string Swift computes from the op it receives (SHA-256, lower-case hex)."""
    return hashlib.sha256(f"{op}|{app}|{target}".encode()).hexdigest()


# --- Grants (the mirror of PollyCompanionCore's GrantStore) ------------------------------------


@dataclass
class Grant:
    ask_id: str
    digest: str
    app: str
    minted_ms: float
    used: bool = False


class GrantStore:
    """One use, 60 s, tied to the action digest and the app. Times are milliseconds."""

    def __init__(self, ttl_ms: float = GRANT_TTL_MS) -> None:
        self.ttl_ms = ttl_ms
        self._grants: dict[str, Grant] = {}

    def mint(self, ask_id: str, digest: str, app: str, now_ms: float) -> None:
        self._grants[ask_id] = Grant(ask_id, digest, app, now_ms)

    def use(self, ask_id: str, digest: str, app: str, now_ms: float) -> str:
        """`ok`, or why not: `no-grant`, `used`, `expired`, `wrong-digest`, `wrong-app`. Only `ok`
        spends the grant; a wrong digest or app leaves it for the right action."""
        grant = self._grants.get(ask_id)
        if grant is None:
            return "no-grant"
        if grant.used:
            return "used"
        if now_ms - grant.minted_ms >= self.ttl_ms:
            return "expired"
        if grant.digest != digest:
            return "wrong-digest"
        if grant.app != app:
            return "wrong-app"
        grant.used = True
        return "ok"


# --- The ask ledger ----------------------------------------------------------------------------


@dataclass
class Ask:
    id: str
    op: str
    app: str
    target: str
    title: str
    digest: str
    future: "asyncio.Future[bool]" = field(repr=False, default=None)  # type: ignore[assignment]

    def wire(self) -> dict[str, Any]:
        return {
            "type": "ask",
            "askId": self.id,
            "title": self.title,
            "body": f"{self.app}: {self.target}"[:200],
            "op": self.op,
            "app": self.app,
            "digest": self.digest,
        }


class AskLedger:
    """Pending asks. `ask` blocks until the app answers, the wait ends, or the companion goes off."""

    def __init__(self) -> None:
        self._ids = itertools.count(1)
        self._pending: dict[str, Ask] = {}
        # Called with each new ask (the native socket sends it to the app).
        self.publish: Callable[[Ask], Awaitable[None] | None] | None = None

    def pending(self) -> list[Ask]:
        return list(self._pending.values())

    async def ask(self, op: str, app: str, target: str, title: str, wait_seconds: float = 120.0) -> tuple[Ask, bool]:
        ask = Ask(
            id=f"cask_{next(self._ids)}_{int(time.time() * 1000)}",
            op=op,
            app=app,
            target=target,
            title=title,
            digest=action_digest(op, app, target),
            future=asyncio.get_running_loop().create_future(),
        )
        self._pending[ask.id] = ask
        try:
            if self.publish is not None:
                result = self.publish(ask)
                if asyncio.iscoroutine(result):
                    await result
            return ask, await asyncio.wait_for(ask.future, wait_seconds)
        except TimeoutError:
            return ask, False
        finally:
            self._pending.pop(ask.id, None)

    def resolve(self, ask_id: str, granted: bool) -> bool:
        """Only the native socket's `grant` and `deny` frames call this."""
        ask = self._pending.get(ask_id)
        if ask is None or ask.future.done():
            return False
        ask.future.set_result(granted)
        return True

    def cancel_all(self) -> None:
        for ask in list(self._pending.values()):
            if not ask.future.done():
                ask.future.set_result(False)


# --- The bridge --------------------------------------------------------------------------------


class NativeBridge:
    """What a tool calls. `call` returns `{ok, error?, ...}` and never raises on a slow app."""

    async def call(self, op: str, args: dict[str, Any], app: str = "", target: str = "", ask_id: str | None = None) -> dict[str, Any]:
        raise NotImplementedError


def _op_message(call_id: int, op: str, args: dict[str, Any], app: str, target: str, ask_id: str | None) -> dict[str, Any]:
    message: dict[str, Any] = {"id": call_id, "op": op, "args": args, "app": app, "target": target}
    if ask_id:
        message["askId"] = ask_id
    return message


class SocketBridge(NativeBridge):
    """The real one: ops out on the native socket, answers matched by id."""

    def __init__(self, send: Callable[[dict[str, Any]], Awaitable[None]], timeout: float = TIMEOUT_SECONDS) -> None:
        self._send = send
        self.timeout = timeout
        self._ids = itertools.count(1)
        self._waiting: dict[int, asyncio.Future] = {}

    async def call(self, op: str, args: dict[str, Any], app: str = "", target: str = "", ask_id: str | None = None) -> dict[str, Any]:
        call_id = next(self._ids)
        future = asyncio.get_running_loop().create_future()
        self._waiting[call_id] = future
        try:
            await self._send(_op_message(call_id, op, args, app, target, ask_id))
            return await asyncio.wait_for(future, self.timeout)
        except TimeoutError:
            return {"ok": False, "error": "timeout"}
        except Exception:
            log.exception("a native op could not be sent")
            return {"ok": False, "error": "not-connected"}
        finally:
            self._waiting.pop(call_id, None)

    async def emit(self, message: dict[str, Any]) -> None:
        """An event for the app and its page (M10: `{type: "act", ...}`), not an op."""
        await self._send(message)

    def answer(self, message: dict[str, Any]) -> bool:
        """An answer from the app. False when no call waits for that id (late or unknown)."""
        future = self._waiting.get(message.get("id"))  # type: ignore[arg-type]
        if future is None or future.done():
            return False
        future.set_result({k: v for k, v in message.items() if k != "id"})
        return True

    def close(self) -> None:
        for future in self._waiting.values():
            if not future.done():
                future.set_result({"ok": False, "error": "not-connected"})


class FakeNativeBridge(NativeBridge):
    """A stand-in for tests: runs `handler` for an op, and enforces grants as Swift does."""

    def __init__(self, handler: Callable[[str, dict[str, Any]], dict[str, Any]] | None = None, clock: Callable[[], float] = time.monotonic) -> None:
        self.handler = handler or (lambda op, args: {"ok": True})
        self.grants = GrantStore()
        self.clock = clock
        self.ran: list[tuple[str, dict[str, Any]]] = []

    def now_ms(self) -> float:
        return self.clock() * 1000

    def press_allow(self, ask: Ask) -> None:
        """What the app does when the user presses Allow in Polly's own window."""
        self.grants.mint(ask.id, ask.digest, ask.app, self.now_ms())

    async def call(self, op: str, args: dict[str, Any], app: str = "", target: str = "", ask_id: str | None = None) -> dict[str, Any]:
        cls = risk_class(op)
        if cls == "deny":
            return {"ok": False, "error": "denied"}
        if cls == "ask":
            if not ask_id:
                return {"ok": False, "error": "no-grant"}
            why = self.grants.use(ask_id, action_digest(op, app, target), app, self.now_ms())
            if why != "ok":
                return {"ok": False, "error": why}
        self.ran.append((op, args))
        return self.handler(op, args)


# --- One place the tools reach ----------------------------------------------------------------

ledger = AskLedger()
bridge: NativeBridge | None = None
# Frames from the app that are not answers, grants or denials, by `type` (M10 adds `stop`).
frame_handlers: dict[str, Callable[[dict[str, Any]], None]] = {}
# Each open Live session's `audio`, so mic frames from the app reach the session (set by live_routes).
mic_sinks: set[Callable[[bytes], Awaitable[None]]] = set()


async def run_op(op: str, args: dict[str, Any], app: str = "", target: str = "", title: str = "") -> dict[str, Any]:
    """What a tool calls: asks first when the op's class says so, then sends the op.
    A refused ask is `{ok: false, error: "refused"}`; no bridge is `not-connected`."""
    if bridge is None:
        return {"ok": False, "error": "not-connected"}
    ask_id = None
    if risk_class(op) == "ask":
        ask, granted = await ledger.ask(op, app, target, title or f"{op} in {app}")
        if not granted:
            return {"ok": False, "error": "refused"}
        ask_id = ask.id
    return await bridge.call(op, args, app, target, ask_id)
