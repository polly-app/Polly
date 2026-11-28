"""What one call has been about, kept in memory only, for the voice after a reconnect.

It holds each instruction passed on (time, text cut to 200), the work under way, the open asks,
the Chief's hand-offs and the last news told. `text()` is what the backend gives the live model
once after a renewed session, inside <call-memory> tags. It is dropped when the call ends.
"""

import time
from collections.abc import Callable

ASK_LIMIT = 200
KEEP_ASKS = 12


class CallMemory:
    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self.clock = clock
        self.asks: list[tuple[float, str]] = []
        # Agent id -> name, in the order the Chief handed work out.
        self.handoffs: dict[str, str] = {}
        # Agent name -> when its work started (epoch seconds).
        self.pending: dict[str, float] = {}
        self.open_asks: dict[str, str] = {}
        self.answers: list[str] = []
        self.last_news = ""

    def asked(self, instruction: str) -> None:
        text = " ".join(instruction.split())[:ASK_LIMIT]
        self.asks = [*self.asks, (self.clock(), text)][-KEEP_ASKS:]

    def handed_to(self, agent_id: str, name: str) -> None:
        self.handoffs[agent_id] = name

    def working(self, name: str, since: float | None) -> None:
        if since is None:
            self.pending.pop(name, None)
        else:
            self.pending.setdefault(name, since)

    def ask_opened(self, ask_id: str, text: str) -> None:
        self.open_asks[ask_id] = text[:ASK_LIMIT]

    def ask_closed(self, ask_id: str) -> None:
        self.open_asks.pop(ask_id, None)

    def answered(self, question: str, choice: str) -> None:
        self.answers = [*self.answers, f"{question[:120]}: {choice[:80]}"][-KEEP_ASKS:]

    def stopped(self) -> None:
        self.asks = [*self.asks, (self.clock(), "(the boss stopped the work)")][-KEEP_ASKS:]

    def told(self, news: str) -> None:
        self.last_news = news[:400]

    def text(self) -> str:
        now = self.clock()
        lines = ["This call so far (a reminder for you; do not speak about it):"]
        for at, ask in self.asks:
            lines.append(f"- {_ago(now - at)} the boss asked: {ask}")
        for name, since in self.pending.items():
            lines.append(f"- {name} is working, for {_ago(now - since, suffix='')}.")
        for ask in self.open_asks.values():
            lines.append(f"- Waiting for the boss's answer: {ask}")
        for answer in self.answers:
            lines.append(f"- Answered: {answer}")
        if self.handoffs:
            lines.append("- The Chief handed work to: " + ", ".join(self.handoffs.values()) + ".")
        if self.last_news:
            lines.append(f"- Last news told: {self.last_news}")
        return f"<call-memory>{chr(10).join(lines)}</call-memory>"


def _ago(seconds: float, suffix: str = " ago") -> str:
    seconds = max(0, int(seconds))
    if seconds < 60:
        return f"{seconds} s{suffix}"
    return f"{seconds // 60} min{suffix}"
