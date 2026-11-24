"""Games (game-room-play part A): chess against an agent. SAN to UCI, the re-ask and the fallback,
away, the 60 s limit, idle cleanup, the routes (404 unknown or hidden, 409 busy) and the
`polly-games` tool server. A fake session stands in for the harness: no key, harness or socket."""

import asyncio
import random
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI, Header, HTTPException

from polly_backend import harness_setup, harnesses
from polly_backend.agents.models import AgentRecord, Desk
from polly_backend.games import mcp_server, routes, wiring
from polly_backend.games.models import MoveBody, TurnBody
from polly_backend.games.service import AWAY_TEXT, IDLE_SECONDS, GameService, Hooks, to_uci
from polly_backend.games.session import allowed

# The start position, with a few of its legal moves.
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
LEGAL_UCI = ["e2e4", "d2d4", "g1f3", "b1c3"]
LEGAL_SAN = ["e4", "d4", "Nf3", "Nc3"]

Script = Callable[["FakeSession", str], Awaitable[None]]


class FakeSession:
    """A game session whose agent follows a script, one step per prompt."""

    def __init__(self, svc: GameService, game_id: str, script: list[Script]) -> None:
        self.svc = svc
        self.game_id = game_id
        self.script = list(script)
        self.prompts: list[str] = []
        self.started = self.stopped = False
        self.cancels = 0

    @property
    def fresh(self) -> bool:
        return not self.prompts

    async def start(self) -> None:
        self.started = True

    async def prompt(self, text: str) -> None:
        self.prompts.append(text)
        step = self.script.pop(0) if self.script else None
        if step is not None:
            await step(self, text)

    async def cancel(self) -> None:
        self.cancels += 1

    async def stop(self) -> None:
        self.stopped = True

    def call(self, move: str, remark: str | None = None) -> str:
        return self.svc.move(self.game_id, MoveBody(move=move, remark=remark))


def plays(move: str, remark: str | None = None) -> Script:
    async def step(s: FakeSession, _text: str) -> None:
        s.call(move, remark)

    return step


def plays_wrong_then(wrong: str, then: str | None) -> Script:
    async def step(s: FakeSession, _text: str) -> None:
        from polly_backend.games.service import GameError

        with pytest.raises(GameError, match="Legal moves: e4, d4, Nf3, Nc3"):
            s.call(wrong)
        if then is not None:
            s.call(then)

    return step


async def says_nothing(_s: FakeSession, _text: str) -> None:
    pass


async def thinks_forever(_s: FakeSession, _text: str) -> None:
    await asyncio.sleep(3600)


def _agent(agent_id: str = "agent-mira", **kw) -> AgentRecord:
    return AgentRecord(id=agent_id, name=kw.pop("name", "Mira"), harness="test-agent", desk=Desk(level=1, index=0), **kw)


class World:
    def __init__(self, tmp_path: Path, scripts: list[Script] | None = None, **svc_kw) -> None:
        self.records = {
            "agent-mira": _agent(),
            "agent-bo": _agent("agent-bo", name="Bo", state="working"),
            "agent-hidden": _agent("agent-hidden", name="Brain", kind="companion"),
        }
        self.scripts = scripts or []
        self.sessions: list[FakeSession] = []
        self.now = 1000.0
        hooks = Hooks(
            agent=self.records.get,
            staff=lambda: [r for r in self.records.values() if r.kind == "staff"],
            who=lambda r: f"You are {r.name}.",
            session=self._session,
            data_root=tmp_path,
        )
        self.svc = GameService(hooks, clock=lambda: self.now, rng=random.Random(7), **svc_kw)

    def _session(self, game_id: str, _agent: AgentRecord, cwd: Path) -> FakeSession:
        assert cwd.is_dir() and not any(cwd.iterdir())
        s = FakeSession(self.svc, game_id, self.scripts)
        self.sessions.append(s)
        return s


def _turn(**kw) -> TurnBody:
    return TurnBody.model_validate(
        {"fen": START, "san": kw.get("san", []), "legalUci": LEGAL_UCI, "legalSan": LEGAL_SAN, "side": kw.get("side", "b")}
    )


# --- Pure parts --------------------------------------------------------------------------------


def test_san_and_uci_map_to_the_legal_uci_move() -> None:
    uci = ["e1g1", "e1c1", "e7e8q", "e7e8n", "g1f3", "b2c3", "c1b2"]
    san = ["O-O", "O-O-O", "e8=Q+", "e8=N", "Nf3", "bxc3", "Bb2"]
    assert to_uci("Nf3", uci, san) == "g1f3"
    assert to_uci("g1f3", uci, san) == "g1f3"
    assert to_uci("G1-F3", uci, san) == "g1f3"
    assert to_uci("0-0", uci, san) == "e1g1"
    assert to_uci("O-O-O", uci, san) == "e1c1"
    assert to_uci("e8=Q", uci, san) == "e7e8q"
    assert to_uci("e8Q", uci, san) == "e7e8q"
    assert to_uci("e8=Q+", uci, san) == "e7e8q"
    assert to_uci("nf3", uci, san) == "g1f3"
    assert to_uci("bxc3", uci, san) == "b2c3"
    assert to_uci("Bb2", uci, san) == "c1b2"
    assert to_uci("Ke2", uci, san) is None
    assert to_uci("", uci, san) is None


def test_the_turn_body_needs_aligned_lists_and_uci_moves() -> None:
    with pytest.raises(ValueError, match="same moves"):
        TurnBody.model_validate({"fen": START, "legalUci": ["e2e4"], "legalSan": ["e4", "d4"], "side": "w"})
    with pytest.raises(ValueError, match="not a UCI move"):
        TurnBody.model_validate({"fen": START, "legalUci": ["e4"], "legalSan": ["e4"], "side": "w"})
    with pytest.raises(ValueError):
        TurnBody.model_validate({"fen": START, "legalUci": [], "legalSan": [], "side": "w"})


def test_only_the_games_tool_server_is_allowed() -> None:
    assert allowed("mcp__polly-games__chess_move", "")
    assert allowed("chess_move", '{"server": "polly-games"}')
    for title in ("Read file", "Run ls", "mcp__polly-meeting__put_board", ""):
        assert not allowed(title, ""), title


def test_auto_env_keeps_the_sign_in_and_drops_model_and_effort() -> None:
    h = harnesses.Harness(
        id="x", name="X", requires="x", command=["x"], docs="", account="", sign_in="",
        model_env="X_MODEL", effort=harnesses.Effort(levels=("low", "high"), env="X_EFFORT"),
    )  # fmt: skip
    plan = harness_setup.Run(harness=h, env={"X_KEY": "k", "X_MODEL": "big", "X_EFFORT": "high", "OTHER": None}, choices={"model": "big"}, stamp="s")
    assert wiring.auto_env(plan) == {"X_KEY": "k", "OTHER": None}


def test_the_tool_server_lists_one_tool_and_forwards_the_call() -> None:
    class Fake(mcp_server.Backend):
        def __init__(self) -> None:
            super().__init__("http://127.0.0.1:1", "t", "0123456789abcdef")
            self.calls: list[dict] = []

        def move(self, args: dict) -> tuple[bool, str]:
            self.calls.append(args)
            return True, "Played e5."

    b = Fake()
    tools = mcp_server.handle(b, {"id": 1, "method": "tools/list"})["result"]["tools"]
    assert [t["name"] for t in tools] == ["chess_move"]
    assert tools[0]["inputSchema"]["required"] == ["move"]
    reply = mcp_server.handle(b, {"id": 2, "method": "tools/call", "params": {"name": "chess_move", "arguments": {"move": "e5", "remark": "Hi"}}})
    assert reply["result"] == {"content": [{"type": "text", "text": "Played e5."}], "isError": False}
    assert b.calls == [{"move": "e5", "remark": "Hi"}]
    other = mcp_server.handle(b, {"id": 3, "method": "tools/call", "params": {"name": "put_board", "arguments": {}}})
    assert other["result"]["isError"] and b.calls == [{"move": "e5", "remark": "Hi"}]
    assert mcp_server.handle(b, {"method": "notifications/initialized"}) is None
    cfg = wiring.mcp_config("0123456789abcdef", "tok", "http://127.0.0.1:9")
    assert cfg["name"] == "polly-games" and {"name": "POLLY_GAME_ID", "value": "0123456789abcdef"} in cfg["env"]


# --- The service with a fake session ------------------------------------------------------------


def test_a_legal_san_answer_is_played_as_uci_with_its_remark(tmp_path: Path) -> None:
    w = World(tmp_path, [plays("Nf3", "  Let's   see\nhow you handle this. " + "x" * 200), plays("e4+")])

    async def go() -> None:
        gid = await w.svc.open("agent-mira")
        first = await w.svc.turn(gid, _turn(side="b", san=["e4"]))
        assert first["move"] == "g1f3" and first["fallback"] is False
        assert first["remark"].startswith("Let's see how you handle this.") and len(first["remark"]) == 140
        second = await w.svc.turn(gid, _turn(san=["e4", "Nf6"]))
        assert second == {"move": "e2e4", "remark": None, "fallback": False}
        s = w.sessions[0]
        assert s.started
        assert s.prompts[0].startswith("You are Mira.") and "friendly game of chess" in s.prompts[0] and "you play Black" in s.prompts[0]
        assert "Legal moves: e4, d4, Nf3, Nc3" in s.prompts[0] and "Call chess_move with one of these." in s.prompts[0]
        assert START in s.prompts[0] and "Moves so far: 1. e4" in s.prompts[0]
        # The intro only once per session.
        assert "You are Mira." not in s.prompts[1] and "Moves so far: 1. e4 Nf6" in s.prompts[1]
        await w.svc.shutdown()

    asyncio.run(go())


def test_one_illegal_answer_is_asked_again_and_a_second_plays_a_random_move(tmp_path: Path) -> None:
    w = World(tmp_path, [plays_wrong_then("Ke2", "d4"), plays_wrong_then("Ke2", "Qh5")])

    async def go() -> None:
        gid = await w.svc.open("agent-mira")
        assert await w.svc.turn(gid, _turn()) == {"move": "d2d4", "remark": None, "fallback": False}
        second = await w.svc.turn(gid, _turn())
        assert second["fallback"] is True and second["move"] in LEGAL_UCI and second["remark"] is None
        await w.svc.shutdown()

    asyncio.run(go())


def test_a_turn_without_a_call_is_asked_again_then_falls_back(tmp_path: Path) -> None:
    w = World(tmp_path, [says_nothing, plays("Nc3"), says_nothing, says_nothing])

    async def go() -> None:
        gid = await w.svc.open("agent-mira")
        assert (await w.svc.turn(gid, _turn()))["move"] == "b1c3"
        s = w.sessions[0]
        assert len(s.prompts) == 2 and s.prompts[1].startswith("You did not call chess_move.")
        assert "Legal moves: e4, d4, Nf3, Nc3" in s.prompts[1]
        out = await w.svc.turn(gid, _turn())
        assert out["fallback"] is True and out["move"] in LEGAL_UCI
        assert len(s.prompts) == 4
        await w.svc.shutdown()

    asyncio.run(go())


def test_no_answer_in_time_plays_a_random_move_and_stops_the_thinking(tmp_path: Path) -> None:
    w = World(tmp_path, [thinks_forever, plays("d4")], turn_seconds=0.2)

    async def go() -> None:
        gid = await w.svc.open("agent-mira")
        out = await w.svc.turn(gid, _turn())
        assert out["fallback"] is True and out["move"] in LEGAL_UCI
        s = w.sessions[0]
        assert s.cancels == 1
        # Too late: the move no longer counts.
        from polly_backend.games.service import Busy

        with pytest.raises(Busy, match="not your turn"):
            s.call("e4")
        # The next turn stops the leftover prompt and plays on.
        assert (await w.svc.turn(gid, _turn()))["move"] == "d2d4"
        await w.svc.shutdown()

    asyncio.run(go())


def test_away_while_the_agent_works_and_busy_agents_cannot_start(tmp_path: Path) -> None:
    from polly_backend.games.service import Busy

    w = World(tmp_path, [plays("e4")])

    async def go() -> None:
        with pytest.raises(Busy, match="busy"):
            await w.svc.open("agent-bo")
        gid = await w.svc.open("agent-mira")
        w.records["agent-mira"].state = "working"
        assert await w.svc.turn(gid, _turn()) == {"away": True, "text": AWAY_TEXT}
        assert w.sessions[0].prompts == []
        w.records["agent-mira"].state = "idle"
        assert (await w.svc.turn(gid, _turn()))["move"] == "e2e4"
        await w.svc.shutdown()

    asyncio.run(go())


def test_idle_games_end_after_15_minutes_and_all_end_on_shutdown(tmp_path: Path) -> None:
    w = World(tmp_path, [plays("e4")])

    async def go() -> None:
        old = await w.svc.open("agent-mira")
        folder = tmp_path / "games" / old
        assert folder.is_dir()
        w.now += IDLE_SECONDS - 1
        assert await w.svc.sweep() == []
        await w.svc.turn(old, _turn())
        w.now += IDLE_SECONDS - 1
        assert await w.svc.sweep() == []
        w.now += 2
        assert await w.svc.sweep() == [old]
        assert w.sessions[0].stopped and not folder.exists() and old not in w.svc.games
        # A new game for the same agent ends its last one.
        a = await w.svc.open("agent-mira")
        b = await w.svc.open("agent-mira")
        assert w.sessions[1].stopped and list(w.svc.games) == [b] and a != b
        await w.svc.shutdown()
        assert w.sessions[2].stopped and w.svc.games == {}

    asyncio.run(go())


# --- Routes ------------------------------------------------------------------------------------


def _app(w: World) -> FastAPI:
    def require_token(authorization: str = Header(default="")) -> None:
        if authorization != "Bearer t":
            raise HTTPException(401, "invalid token")

    app = FastAPI()
    app.include_router(routes.make_router(w.svc, require_token))
    return app


def test_routes_end_to_end(tmp_path: Path) -> None:
    w = World(tmp_path, [plays_wrong_then("Ke2", "Nf3")])

    async def go() -> None:
        transport = httpx.ASGITransport(app=_app(w))
        async with httpx.AsyncClient(transport=transport, base_url="http://test", headers={"Authorization": "Bearer t"}) as c:
            assert (await c.get("/games/agents", headers={"Authorization": "Bearer x"})).status_code == 401
            assert (await c.get("/games/agents")).json() == [
                {"id": "agent-mira", "name": "Mira", "idle": True},
                {"id": "agent-bo", "name": "Bo", "idle": False},
            ]
            assert (await c.post("/games/chess", json={"agentId": "agent-nobody"})).status_code == 404
            assert (await c.post("/games/chess", json={"agentId": "agent-hidden"})).status_code == 404
            busy = await c.post("/games/chess", json={"agentId": "agent-bo"})
            assert busy.status_code == 409 and busy.json() == {"detail": "busy"}
            res = await c.post("/games/chess", json={"agentId": "agent-mira"})
            gid = res.json()["gameId"]
            assert res.status_code == 200 and len(gid) == 16
            body = {"fen": START, "san": ["e4"], "legalUci": LEGAL_UCI, "legalSan": LEGAL_SAN, "side": "b"}
            # The tool server's callback with no turn running.
            no_turn = await c.post(f"/games/chess/{gid}/move", json={"move": "e4"})
            assert no_turn.status_code == 409
            turn = await c.post(f"/games/chess/{gid}/turn", json=body)
            assert turn.status_code == 200 and turn.json() == {"move": "g1f3", "remark": None, "fallback": False}
            bad = await c.post(f"/games/chess/{gid}/turn", json={**body, "legalSan": ["e4"]})
            assert bad.status_code == 422
            assert (await c.post("/games/chess/0123456789abcdef/turn", json=body)).status_code == 404
            assert (await c.post("/games/chess/0123456789abcdef/move", json={"move": "e4"})).status_code == 404
            assert (await c.delete(f"/games/chess/{gid}")).status_code == 204
            assert (await c.post(f"/games/chess/{gid}/turn", json=body)).status_code == 404
            assert (await c.delete(f"/games/chess/{gid}")).status_code == 204

    asyncio.run(go())


def test_a_move_callback_that_is_not_legal_reads_as_the_re_ask(tmp_path: Path) -> None:
    async def via_http(s: FakeSession, _text: str) -> None:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test", headers={"Authorization": "Bearer t"}) as c:
            wrong = await c.post(f"/games/chess/{s.game_id}/move", json={"move": "Ke2"})
            assert wrong.status_code == 400 and "Legal moves: e4, d4, Nf3, Nc3" in wrong.json()["detail"]
            right = await c.post(f"/games/chess/{s.game_id}/move", json={"move": "d4", "remark": "Solid."})
            assert right.status_code == 200 and right.json()["result"].startswith("Played d4.")

    w = World(tmp_path, [via_http])
    app = _app(w)

    async def go() -> None:
        gid = await w.svc.open("agent-mira")
        assert await w.svc.turn(gid, _turn()) == {"move": "d2d4", "remark": "Solid.", "fallback": False}
        await w.svc.shutdown()

    asyncio.run(go())


def test_the_app_installs_the_games_routes() -> None:
    from polly_backend import main

    paths = main.app.openapi()["paths"]
    for path in ("/games/agents", "/games/chess", "/games/chess/{game_id}/turn", "/games/chess/{game_id}", "/games/chess/{game_id}/move"):
        assert path in paths, path
    assert wiring.service is not None


def test_install_ends_the_games_when_the_app_stops(tmp_path: Path) -> None:
    from types import SimpleNamespace

    stopped: list[str] = []

    @asynccontextmanager
    async def inner(_app: FastAPI):
        yield
        stopped.append("app")

    app = FastAPI(lifespan=inner)
    mira = _agent()
    manager = SimpleNamespace(agents={mira.id: SimpleNamespace(record=mira)}, all=lambda: [mira], store=SimpleNamespace(root=tmp_path))
    svc = wiring.install(app, lambda: None, manager, token="t")  # type: ignore[arg-type]
    sessions: list[FakeSession] = []

    def fake(game_id: str, _agent: AgentRecord, _cwd: Path) -> FakeSession:
        sessions.append(FakeSession(svc, game_id, []))
        return sessions[-1]

    svc.hooks.session = fake
    svc.hooks.problem = lambda: ""

    async def go() -> None:
        async with app.router.lifespan_context(app):
            await svc.open("agent-mira")
            assert svc.games
        assert stopped == ["app"] and sessions[0].stopped and svc.games == {}

    asyncio.run(go())
