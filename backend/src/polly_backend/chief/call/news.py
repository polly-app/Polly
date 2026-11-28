"""News for the voice, and when it may be told (voice-mode design, "Watcher and news").

`NewsQueue` keeps news in order. Two items for one agent that are both waiting merge into one
(a finished reply or a stuck agent drops an ask of that agent that is still waiting, since the ask
was answered on screen). An item may carry `valid`, checked when it is due (an ask answered by a
click meanwhile is not told).

`Turns` is the idle gate: news is told only when the boss has not been heard for `quiet` seconds,
the voice is not speaking, no tool call is running, and the voice has answered the last news (or
`reply_wait` passed).
"""

import time
from collections.abc import Callable
from dataclasses import dataclass, field

# Kinds of news.
FINISHED = "finished"
NEEDS_YOU = "needs_you"
STUCK = "stuck"
HANDED_OFF = "handed_off"
FILES = "files"

ENDINGS = (FINISHED, STUCK)


@dataclass
class News:
    kind: str
    agent_id: str
    text: str
    valid: Callable[[], bool] | None = field(default=None, compare=False)

    def wrapped(self) -> str:
        return f"<news>{self.text}</news>"


class NewsQueue:
    def __init__(self) -> None:
        self.items: list[News] = []

    def __len__(self) -> int:
        return len(self.items)

    def put(self, item: News) -> None:
        if item.kind in ENDINGS:
            # The agent's turn ended: an ask of it still waiting was answered on screen.
            self.items = [
                i for i in self.items if not (i.agent_id == item.agent_id and i.kind == NEEDS_YOU)
            ]
        same = next(
            (
                i
                for i in self.items
                if i.agent_id == item.agent_id and i.kind not in (HANDED_OFF, FILES)
            ),
            None,
        )
        if same is not None and item.kind not in (HANDED_OFF, FILES):
            # One item per agent: the later one, after what was still waiting.
            self.items.remove(same)
            item = News(item.kind, item.agent_id, f"{same.text} Then: {item.text}", item.valid)
        self.items.append(item)

    def pop(self) -> News | None:
        """The next item still worth telling, or None."""
        while self.items:
            item = self.items.pop(0)
            if item.valid is None or item.valid():
                return item
        return None


class Turns:
    """Who is talking, for the idle gate. Times come from `clock` (monotonic seconds)."""

    def __init__(
        self,
        clock: Callable[[], float] = time.monotonic,
        quiet: float = 1.2,
        reply_wait: float = 10.0,
    ) -> None:
        self.clock = clock
        self.quiet = quiet
        self.reply_wait = reply_wait
        self.boss_at = float("-inf")
        self.voice_speaking = False
        self.tools = 0
        self.news_at: float | None = None

    def heard(self) -> None:
        """The boss is speaking (input transcription, or the page saw the start of speech)."""
        self.boss_at = self.clock()

    def voice_audio(self) -> None:
        self.voice_speaking = True
        self.news_at = None

    def turn_complete(self) -> None:
        self.voice_speaking = False
        self.news_at = None

    def interrupted(self) -> None:
        self.voice_speaking = False

    def news_sent(self) -> None:
        self.news_at = self.clock()

    def idle(self) -> bool:
        now = self.clock()
        if now - self.boss_at < self.quiet or self.voice_speaking or self.tools:
            return False
        return self.news_at is None or now - self.news_at >= self.reply_wait
