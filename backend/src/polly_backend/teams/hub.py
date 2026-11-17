"""Where team events go. `/ws` forwards everything published here to the app.

Merge point: when the agent engine has its own event bus, `publish` should hand events to it
(or the engine's bus should replace this class) so there is one stream."""

import asyncio
from collections.abc import Callable


class EventHub:
    def __init__(self) -> None:
        self._queues: set[asyncio.Queue[dict]] = set()
        self._listeners: list[Callable[[dict], None]] = []

    def publish(self, event: dict) -> None:
        """Sends one event (a JSON-ready dict with a `type`) to every subscriber."""
        for listener in self._listeners:
            listener(event)
        for q in self._queues:
            q.put_nowait(event)

    def listen(self, listener: Callable[[dict], None]) -> None:
        """An in-process listener, called for every event (tests, logging)."""
        self._listeners.append(listener)

    def subscribe(self) -> asyncio.Queue[dict]:
        q: asyncio.Queue[dict] = asyncio.Queue()
        self._queues.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[dict]) -> None:
        self._queues.discard(q)
