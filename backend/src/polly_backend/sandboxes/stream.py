"""The live view: the computer's screen to the page, the user's mouse and keyboard back.

    WS /computer/stream?token=&agentId=

The backend polls the provider for a picture of the screen and sends each changed one as a
binary message, so the page never holds a Daytona link or token. Before the first picture, and
whenever the size changes, a `{"type": "screen", width, height, mime}` message says what follows.

The page sends `{"type": "input", ...}` (pointer, key, text, scroll), `{"type": "stay"}` (the
user pressed Keep control), `{"type": "resume"}`, and from the address bar `{"type": "nav",
"to": "back"|"forward"|"reload"}` and `{"type": "open", "url": ...}`. Input is passed on only while the user
holds control; otherwise it is dropped here. Rates are capped: about 4 pictures a second while
the user drives, fewer while watching, and none after a few quiet minutes (`paused`) so an open
pane cannot keep a sandbox awake.

Closing the page ends the bridge. Nothing else is needed for the two-minute hand-back: that
timer runs on input, so it runs out on its own once input stops."""

import asyncio
import contextlib
import secrets
import time
import zlib
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable
from urllib.parse import urlparse

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, status

from .provider import InputEvent
from .service import ComputerError, ComputerService

DRIVE_INTERVAL = 0.15
WATCH_INTERVAL = 0.5
# While the user drives, the address bar is read again this often (seconds).
PAGE_EVERY = 2.5
# Seconds with no change on the screen, no input and no agent action before polling pauses.
PAUSE_AFTER = 300.0
MAX_FRAME_BYTES = 3_000_000
MAX_QUEUED_INPUT = 64
_BUTTONS = ("left", "right", "middle")
_MODIFIERS = ("ctrl", "alt", "shift", "cmd")
_KINDS = ("move", "down", "up", "click", "scroll", "key", "text")


def _int(value: object, low: int, high: int) -> int:
    return (
        max(low, min(high, int(value)))
        if isinstance(value, int | float) and not isinstance(value, bool)
        else low
    )


def _web_address(text: str) -> str:
    """What the user typed in the address bar as a full web address, or "" when it is not one."""
    text = text.strip()[:2000]
    if not text or any(c.isspace() for c in text):
        return ""
    if "://" not in text:
        text = "https://" + text
    parsed = urlparse(text)
    return text if parsed.scheme in ("http", "https") and parsed.hostname else ""


def parse_input(msg: dict) -> InputEvent | None:
    """One input message from the page, checked and clamped. None when it is not one."""
    kind = msg.get("kind")
    if kind not in _KINDS:
        return None
    button = msg.get("button") if msg.get("button") in _BUTTONS else "left"
    key = msg.get("key") if isinstance(msg.get("key"), str) else ""
    text = msg.get("text") if isinstance(msg.get("text"), str) else ""
    modifiers = msg.get("modifiers") if isinstance(msg.get("modifiers"), list) else []
    if (kind == "key" and not 0 < len(key) <= 32) or (kind == "text" and not 0 < len(text) <= 2000):
        return None
    return InputEvent(
        kind=kind,
        x=_int(msg.get("x"), 0, 10000),
        y=_int(msg.get("y"), 0, 10000),
        button=button,
        double=msg.get("double") is True,
        steps=_int(msg.get("steps"), -10, 10) if kind == "scroll" else 0,
        key=key,
        modifiers=[m for m in modifiers if m in _MODIFIERS],
        text=text,
    )


async def bridge(
    service: ComputerService,
    agent_id: str,
    send_json: Callable[[dict], Awaitable[None]],
    send_bytes: Callable[[bytes], Awaitable[None]],
    incoming: AsyncIterator[dict],
    *,
    drive_interval: float = DRIVE_INTERVAL,
    watch_interval: float = WATCH_INTERVAL,
    pause_after: float = PAUSE_AFTER,
) -> None:
    """Runs until the page goes away or the computer stops running."""
    queue: deque[InputEvent] = deque()
    queued = asyncio.Event()
    jobs: set[asyncio.Task] = set()

    def later(coro: Awaitable[object]) -> None:
        task = asyncio.ensure_future(coro)
        jobs.add(task)
        task.add_done_callback(jobs.discard)

    resume = asyncio.Event()
    resume.set()
    seen = {"at": time.monotonic()}

    async def read() -> None:
        async for msg in incoming:
            kind = msg.get("type")
            if kind == "resume":
                seen["at"] = time.monotonic()
                resume.set()
            elif kind == "stay":
                if service.control_of(agent_id) == "user":
                    service.touch(agent_id)
            elif kind in ("nav", "open"):
                if service.control_of(agent_id) != "user":
                    continue
                to = msg.get("to")
                url = msg.get("url") if isinstance(msg.get("url"), str) else ""
                if kind == "nav" and to in ("back", "forward", "reload"):
                    later(service.user_navigate(agent_id, to=to))
                elif kind == "open" and _web_address(url):
                    later(service.user_navigate(agent_id, url=_web_address(url)))
            elif kind == "input":
                event = parse_input(msg)
                # Dropped unless the user holds control (the service checks again when it sends).
                if event is None or service.control_of(agent_id) != "user":
                    continue
                if event.kind == "move" and queue and queue[-1].kind == "move":
                    queue[-1] = event  # only the latest position matters
                elif len(queue) < MAX_QUEUED_INPUT:
                    queue.append(event)
                queued.set()

    async def pass_input() -> None:
        while True:
            await queued.wait()
            while queue:
                await service.send_input(agent_id, queue.popleft())
            queued.clear()

    async def frames() -> None:
        last: int | None = None
        shape: tuple[int, int, str] | None = None
        failures = 0
        page_at = 0.0
        while True:
            if service.state_of(agent_id) != "running":
                await send_json({"type": "ended", "state": service.state_of(agent_id)})
                return
            began = time.monotonic()
            try:
                frame = await service.frame(agent_id)
            except ComputerError:
                failures += 1
                # The computer may have stopped by itself: read its state, so the loop above
                # ends the view with that state instead of retrying a screen that is gone.
                await service.refresh(agent_id)
                if failures in (1, 5):
                    await send_json(
                        {"type": "error", "message": "Could not read the screen. Trying again."}
                    )
                await asyncio.sleep(min(failures, 5))
                continue
            if failures:
                failures = 0
                await send_json({"type": "ok"})
            mark = zlib.crc32(frame.data)
            if mark != last and len(frame.data) <= MAX_FRAME_BYTES:
                if shape != (frame.width, frame.height, frame.mime):
                    shape = (frame.width, frame.height, frame.mime)
                    await send_json(
                        {
                            "type": "screen",
                            "width": frame.width,
                            "height": frame.height,
                            "mime": frame.mime,
                        }
                    )
                await send_bytes(frame.data)
                last, seen["at"] = mark, time.monotonic()
            driving = service.control_of(agent_id) == "user"
            if driving and time.monotonic() - page_at > PAGE_EVERY:
                # The user may have moved to another page: keep the address bar right.
                page_at = time.monotonic()
                later(service.read_page(agent_id))
            quiet = time.monotonic() - max(seen["at"], service.last_activity(agent_id))
            if quiet > pause_after and not driving:
                resume.clear()
                await send_json({"type": "paused"})
                await resume.wait()
                last = None
                continue
            await asyncio.sleep(
                max(
                    0.02,
                    (drive_interval if driving else watch_interval) - (time.monotonic() - began),
                )
            )

    tasks = [asyncio.create_task(job()) for job in (read, pass_input, frames)]
    try:
        # The page leaving ends `read`; the computer stopping ends `frames`.
        await asyncio.wait({tasks[0], tasks[2]}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in [*tasks, *jobs]:
            task.cancel()
        for task in tasks:
            with contextlib.suppress(asyncio.CancelledError, WebSocketDisconnect, RuntimeError):
                await task


def mount(app: FastAPI, service: ComputerService, token: str) -> None:
    @app.websocket("/computer/stream")
    async def stream(ws: WebSocket, agentId: str = "") -> None:
        given = ws.query_params.get("token", "")
        if not secrets.compare_digest(given, token) or agentId not in service.agent_ids():
            await ws.close(code=status.WS_1008_POLICY_VIOLATION)
            return
        await ws.accept()

        async def incoming() -> AsyncIterator[dict]:
            while True:
                try:
                    msg = await ws.receive_json()
                except (WebSocketDisconnect, RuntimeError, ValueError):
                    return
                if isinstance(msg, dict):
                    yield msg

        with contextlib.suppress(WebSocketDisconnect, RuntimeError):
            await bridge(service, agentId, ws.send_json, ws.send_bytes, incoming())
            await ws.close()
