"""Chess against an agent: one game session per game, the turns, and the `chess_move` callback.

The owner's page is the only caller. A turn sends the agent the position and the legal moves and
waits for `chess_move` (at most `TURN_SECONDS`). The move may be SAN or UCI; SAN is mapped to UCI
with the page's two aligned lists. A wrong answer (a move not in the list, or a turn that ends
without one) is asked again once with the legal moves; a second wrong answer, or no answer in
time, plays a random legal move with `fallback: true`. While the agent's main runtime is working,
a turn answers `{away: true, text}` at once and the page asks again later.

A game ends on `end`, after `IDLE_SECONDS` without a turn, and on shutdown."""

import asyncio
import contextlib
import logging
import random
import secrets
import shutil
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from ..agents.models import AgentRecord
from .models import GAME_ID, REMARK_LIMIT, MoveBody, TurnBody
from .session import Session

log = logging.getLogger("polly.games")

TURN_SECONDS = 60.0
IDLE_SECONDS = 15 * 60.0
SWEEP_SECONDS = 60.0
# How long a new turn waits for the last one's leftover prompt to stop.
SETTLE_SECONDS = 5.0
AWAY_TEXT = "I've got a task, back in a bit"
# Agent states that mean its main runtime has a real turn running.
BUSY_STATES = ("working", "needs_you")


class GameError(Exception):
    """A request that is understood but refused, with a sentence for the page or the agent."""


class NotFoundError(GameError):
    pass


class Busy(GameError):
    pass


class StartError(GameError):
    pass


@dataclass
class Hooks:
    """What the service needs from the rest of the backend (the wiring fills it; tests fake it)."""

    # Any agent's record (hidden ones included), or None.
    agent: Callable[[str], AgentRecord | None]
    # The staff (no hidden agents).
    staff: Callable[[], list[AgentRecord]]
    # Who the agent is, in the words a session starts with.
    who: Callable[[AgentRecord], str]
    # A new, unstarted game session: (game id, agent, its empty folder).
    session: Callable[[str, AgentRecord, Path], Session]
    # Polly's data folder; games live in `<data>/games/<id>/`.
    data_root: Path
    # Why the office harness cannot run now, or "".
    problem: Callable[[], str] = lambda: ""


def normalize(move: str) -> str:
    """A SAN move without check marks or annotations, castling with letter O. Pure."""
    m = move.strip().replace("0-0-0", "O-O-O").replace("0-0", "O-O")
    return m.rstrip("+#!?")


def to_uci(move: str, legal_uci: list[str], legal_san: list[str]) -> str | None:
    """The legal UCI move `move` names (UCI or SAN), or None. Pure."""
    raw = move.strip()
    uci = raw.lower().replace("-", "").replace("=", "")
    if uci in legal_uci:
        return uci
    want = normalize(raw)
    for u, s in zip(legal_uci, legal_san, strict=True):
        if normalize(s) == want:
            return u
    # A pawn promotion written without "=" (e8Q), or a piece letter in lower case (nf3).
    for u, s in zip(legal_uci, legal_san, strict=True):
        plain = normalize(s).replace("=", "")
        if plain == want.replace("=", "") or (plain[:1] in "NBRQK" and plain.lower() == want.lower()):
            return u
    return None


def clean_remark(remark: str | None) -> str | None:
    if not remark:
        return None
    one = " ".join(str(remark).split())
    if not one:
        return None
    return one if len(one) <= REMARK_LIMIT else one[: REMARK_LIMIT - 1].rstrip() + "…"


def history(san: list[str]) -> str:
    if not san:
        return "none yet, the game starts"
    pairs = [f"{n}. {' '.join(san[i : i + 2])}" for n, i in enumerate(range(0, len(san), 2), 1)]
    return " ".join(pairs)


def intro(who: str, side: str) -> str:
    colour = "White" if side == "w" else "Black"
    return "\n".join(
        [
            who,
            "",
            (
                "This is not work. The user asked you to a friendly game of chess at a table in "
                f"the office's Game Room, and you play {colour}."
            ),
            (
                "Each turn you get the position and the legal moves. Answer by calling the "
                "chess_move tool once with one of the legal moves (SAN like Nf3, or UCI like "
                "g1f3). You may add a remark of at most 140 characters in your own voice, as you "
                "would say it across the board. Use no other tool and write no long answer."
            ),
        ]
    )


def turn_text(body: TurnBody) -> str:
    colour = "White" if body.side == "w" else "Black"
    return "\n".join(
        [
            f"Your move, you play {colour}.",
            f"Position (FEN): {body.fen}",
            f"Moves so far: {history(body.san)}",
            f"Legal moves: {', '.join(body.legal_san)}",
            "Call chess_move with one of these.",
        ]
    )


def reask_text(legal_san: list[str], wrong: str | None) -> str:
    first = f"{wrong!r} is not a legal move here." if wrong else "You did not call chess_move."
    return f"{first} Legal moves: {', '.join(legal_san)}. Call chess_move with one of these."


@dataclass
class _Pending:
    """The turn the agent is answering."""

    legal_uci: list[str]
    legal_san: list[str]
    answer: asyncio.Future[tuple[str, str | None] | None]
    wrong: int = 0


@dataclass
class _Game:
    id: str
    agent_id: str
    session: Session
    folder: Path
    last: float
    starting: asyncio.Task[None] | None = None
    running: asyncio.Task[None] | None = None
    pending: _Pending | None = None
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class GameService:
    def __init__(
        self,
        hooks: Hooks,
        *,
        clock: Callable[[], float] = time.monotonic,
        rng: random.Random | None = None,
        turn_seconds: float = TURN_SECONDS,
    ) -> None:
        self.hooks = hooks
        self.clock = clock
        self.rng = rng or random.Random()
        self.turn_seconds = turn_seconds
        self.games: dict[str, _Game] = {}
        self._sweeper: asyncio.Task[None] | None = None

    # --- Agents ------------------------------------------------------------------------------

    @staticmethod
    def busy(agent: AgentRecord) -> bool:
        return agent.state in BUSY_STATES

    def _staff(self, agent_id: str) -> AgentRecord:
        agent = self.hooks.agent(agent_id)
        if agent is None or agent.kind != "staff":
            raise NotFoundError("There is no such agent.")
        return agent

    def agents(self) -> list[dict]:
        return [
            {"id": a.id, "name": a.name, "idle": not self.busy(a)}
            for a in self.hooks.staff()
            if a.kind == "staff"
        ]

    # --- Life of a game ----------------------------------------------------------------------

    async def open(self, agent_id: str) -> str:
        agent = self._staff(agent_id)
        if self.busy(agent):
            raise Busy("busy")
        problem = self.hooks.problem()
        if problem:
            raise GameError(f"{problem} Open Settings, Agent harness.")
        # One game per agent: a new one ends the last (a page that was reloaded).
        for game in [g for g in self.games.values() if g.agent_id == agent.id]:
            await self.end(game.id)
        game_id = secrets.token_hex(8)
        folder = self.hooks.data_root / "games" / game_id
        folder.mkdir(parents=True, exist_ok=False)
        session = self.hooks.session(game_id, agent, folder)
        game = _Game(game_id, agent.id, session, folder, self.clock())
        game.starting = asyncio.create_task(session.start())
        game.starting.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
        self.games[game_id] = game
        self._sweep_soon()
        return game_id

    def _game(self, game_id: str) -> _Game:
        game = self.games.get(game_id) if GAME_ID.match(game_id) else None
        if game is None:
            raise NotFoundError("There is no such game.")
        return game

    async def end(self, game_id: str) -> None:
        game = self.games.pop(game_id, None)
        if game is None:
            return
        if game.pending is not None and not game.pending.answer.done():
            game.pending.answer.set_result(None)
        for task in (game.starting, game.running):
            if task is not None and not task.done():
                task.cancel()
        with contextlib.suppress(Exception):
            await game.session.stop()
        shutil.rmtree(game.folder, ignore_errors=True)

    async def shutdown(self) -> None:
        if self._sweeper is not None:
            self._sweeper.cancel()
            self._sweeper = None
        for game_id in list(self.games):
            await self.end(game_id)

    async def sweep(self) -> list[str]:
        """Ends the games with no turn for `IDLE_SECONDS`; returns their ids."""
        now = self.clock()
        idle = [
            g.id for g in self.games.values()
            if now - g.last >= IDLE_SECONDS and not g.lock.locked()
        ]  # fmt: skip
        for game_id in idle:
            log.info("game %s: ended after %d idle minutes", game_id, IDLE_SECONDS // 60)
            await self.end(game_id)
        return idle

    def _sweep_soon(self) -> None:
        if self._sweeper is not None and not self._sweeper.done():
            return

        async def loop() -> None:
            while self.games:
                await asyncio.sleep(SWEEP_SECONDS)
                with contextlib.suppress(Exception):
                    await self.sweep()

        self._sweeper = asyncio.create_task(loop())

    # --- Turns -------------------------------------------------------------------------------

    async def turn(self, game_id: str, body: TurnBody) -> dict:
        game = self._game(game_id)
        agent = self._staff(game.agent_id)
        game.last = self.clock()
        if self.busy(agent):
            return {"away": True, "text": AWAY_TEXT}
        if game.lock.locked():
            raise Busy("busy")
        async with game.lock:
            try:
                return await self._play(game, agent, body)
            finally:
                game.pending = None
                game.last = self.clock()

    async def _play(self, game: _Game, agent: AgentRecord, body: TurnBody) -> dict:
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.turn_seconds

        def left() -> float:
            return max(0.0, deadline - loop.time())

        await self._settle(game)
        starting = game.starting
        if starting is not None:
            await asyncio.wait({starting}, timeout=left())
            if not starting.done() or starting.cancelled():
                return self._fallback(body)
            if starting.exception() is not None:
                # The next turn's prompt starts a new process (`ChessSession.prompt`).
                game.starting = None
                raise StartError(f"{agent.name} could not sit down to play: {starting.exception()}")
        pending = _Pending(body.legal_uci, body.legal_san, loop.create_future())
        game.pending = pending
        text = turn_text(body)
        if game.session.fresh:
            text = intro(self.hooks.who(agent), body.side) + "\n\n" + text
        while True:
            prompt = asyncio.create_task(game.session.prompt(text))
            game.running = prompt
            await asyncio.wait({pending.answer, prompt}, timeout=left(), return_when=asyncio.FIRST_COMPLETED)
            if pending.answer.done():
                break
            if not prompt.done():
                # Out of time: stop thinking; the move is picked for the agent.
                await game.session.cancel()
                break
            if not prompt.cancelled() and prompt.exception() is not None:
                log.warning("game %s: a turn failed: %s", game.id, prompt.exception())
            # The turn ended without a legal move.
            pending.wrong += 1
            if pending.wrong >= 2 or left() <= 0:
                break
            text = reask_text(body.legal_san, None)
        answer = pending.answer.result() if pending.answer.done() else None
        if not pending.answer.done():
            pending.answer.set_result(None)
        if answer is None:
            return self._fallback(body)
        move, remark = answer
        return {"move": move, "remark": remark, "fallback": False}

    def _fallback(self, body: TurnBody) -> dict:
        return {"move": self.rng.choice(body.legal_uci), "remark": None, "fallback": True}

    async def _settle(self, game: _Game) -> None:
        """Stops what is left of the last turn's prompt before a new one."""
        running, game.running = game.running, None
        if running is None or running.done():
            return
        await game.session.cancel()
        await asyncio.wait({running}, timeout=SETTLE_SECONDS)
        if not running.done():
            running.cancel()

    # --- The tool --------------------------------------------------------------------------------

    def move(self, game_id: str, body: MoveBody) -> str:
        """Carries out `chess_move`. Returns the text the agent reads; raises with the text of a
        refusal (a move that is not legal: the re-ask)."""
        game = self._game(game_id)
        pending = game.pending
        if pending is None or pending.answer.done():
            raise Busy("It is not your turn. Wait for the next one.")
        uci = to_uci(body.move, pending.legal_uci, pending.legal_san)
        if uci is not None:
            pending.answer.set_result((uci, clean_remark(body.remark)))
            return f"Played {body.move.strip()}. End your turn now."
        pending.wrong += 1
        if pending.wrong >= 2:
            pending.answer.set_result(None)
            return f"{body.move.strip()!r} is not legal either; a random legal move was played for you."
        raise GameError(reask_text(pending.legal_san, body.move.strip()))
