// Chess on the Game Room's tables (spec game-room-play, C1): picking math for both sides, the
// pieces a FEN places and the captured rows, the move list, the end in words, the built-in pick,
// the glides, the seated camera, the callouts and the agent bridge's turn.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChessView, StationView } from "../../../../shared/net";

const fake = vi.hoisted(() => ({
  presenceState: { selfId: "ada", status: "live", people: [] as { id: string; name: string; avatar: string }[] },
  sent: [] as Record<string, unknown>[],
  requests: [] as { method: string; path: string; body?: unknown }[],
  answers: new Map<string, unknown>(),
}));

vi.mock("../../../multiplayer/session", () => ({
  presence: { get: () => fake.presenceState, subscribe: () => () => {} },
  usePresence: () => fake.presenceState,
  peers: new Map(),
  savedName: () => "Ada",
  extraHandlers: new Set(),
  sendExtra: (msg: Record<string, unknown>) => (fake.sent.push(msg), true),
}));
vi.mock("../../../hub/hubStore", () => ({
  hubStore: {
    get: () => ({ data: { agents: [{ id: "a1", name: "Rook", role: "member", state: "idle", appearance: "" }] } }),
    request: async (method: string, path: string, body?: unknown) => {
      fake.requests.push({ method, path, body });
      const a = fake.answers.get(`${method} ${path.replace(/\/[0-9a-f]{16}/, "/:id")}`);
      if (a instanceof Error) throw a;
      if (a === undefined) throw new Error("404 not found");
      return a;
    },
  },
  useHub: () => ({ data: { agents: [] } }),
}));

import { chess } from "../../../../shared/net/games";
import { gameStore, receive } from "../../gameStore";
import { check, myAgentSeat, playAgent, resetBridge } from "../agentBridge";
import { axes, captured, demoPick, endWords, legalMoves, moveRows, placements, pointSquare, squarePoint, targetsFrom } from "../boardMath";
import { calloutFor } from "../ChessHud";
import { chessLocal } from "../chessStore";
import { boardOf, glidesFor, seatShot } from "../tableMath";

const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  gameStore.reset();
  chessLocal.reset();
  resetBridge();
  fake.sent.length = 0;
  fake.requests.length = 0;
  fake.answers.clear();
});

describe("board math", () => {
  const b = { x: -11.8, y: 0.56, z: -2.7, yaw: Math.PI, square: 0.055 };

  it("puts white's a1 on its left at the near side, h8 far right", () => {
    // White sits on +z looking -z: its left is -x.
    const [ax, az] = squarePoint(b, "a1");
    expect(ax).toBeCloseTo(b.x - 3.5 * b.square);
    expect(az).toBeCloseTo(b.z + 3.5 * b.square);
    const [hx, hz] = squarePoint(b, "h8");
    expect(hx).toBeCloseTo(b.x + 3.5 * b.square);
    expect(hz).toBeCloseTo(b.z - 3.5 * b.square);
  });

  it("turns any point on the board back into its square, for both frames", () => {
    for (const yaw of [Math.PI, 0, Math.PI / 2]) {
      const f = { ...b, yaw };
      for (const sq of ["a1", "e4", "d5", "h8", "b7"]) {
        const [x, z] = squarePoint(f, sq);
        expect(pointSquare(f, x + 0.02, z - 0.02)).toBe(sq);
      }
      const { fwd } = axes(yaw);
      expect(pointSquare(f, f.x + fwd[0] * 0.3, f.z + fwd[1] * 0.3)).toBe(null);
    }
  });

  it("places the pieces a FEN holds and lists what each side lost", () => {
    const start = placements("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    expect(start).toHaveLength(32);
    expect(start.find((p) => p.square === "e1")).toEqual({ square: "e1", type: "k", colour: "w" });
    expect(start.find((p) => p.square === "d8")).toEqual({ square: "d8", type: "q", colour: "b" });
    const lost = captured("rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3");
    expect(lost).toEqual({ w: [], b: [] });
    expect(captured("4k3/8/8/8/8/8/8/4K3 w - - 0 1").w).toEqual(["q", "r", "r", "b", "b", "n", "n", "p", "p", "p", "p", "p", "p", "p", "p"]);
  });

  it("knows the legal targets, promotion included", () => {
    expect(targetsFrom([], "g1").map((t) => t.to).sort()).toEqual(["f3", "h3"]);
    const promo = targetsFrom(["a2a4", "b7b5", "a4b5", "a7a6", "b5a6", "c8b7", "a6a7", "b7c6"], "a7");
    expect(promo).toContainEqual({ to: "b8", promotes: true });
    expect(legalMoves([]).uci).toHaveLength(20);
  });

  it("lays the move list in two columns and marks random moves", () => {
    expect(moveRows(["e4", "e5", "Nf3"], [1])).toEqual([
      { n: 1, w: "e4", b: "e5", wRandom: false, bRandom: true },
      { n: 2, w: "Nf3", b: null, wRandom: false, bRandom: false },
    ]);
  });

  it("says the end in words", () => {
    expect(endWords({ result: { winner: "b", why: "mate" } }, ["You", "Sam"])).toBe("Checkmate. Sam wins");
    expect(endWords({ result: { winner: "w", why: "resign" } }, ["You", "Sam"])).toBe("Sam resigned. You win");
    expect(endWords({ result: { winner: null, why: "stalemate" } }, ["You", "Sam"])).toBe("Stalemate. A draw");
    expect(endWords({ result: null }, ["You", "Sam"])).toBe(null);
  });

  it("the built-in pick mates first, then takes the most, else anything", () => {
    // Fool's mate is on the board for black.
    expect(demoPick(["f2f3", "e7e5", "g2g4"])).toBe("d8h4");
    // After 1. e4 d5 white can take the pawn.
    expect(demoPick(["e2e4", "d7d5"])).toBe("e4d5");
    // A queen beats a pawn: 1. e4 d5 2. Qh5 g6?? lets nothing better than... a pawn; set up a queen take.
    expect(demoPick(["e2e4", "e7e5", "d1h5", "a7a6", "h5f7", "e8f7", "g1f3", "d8h4"])).toBe("f3h4");
    const quiet = demoPick([], () => 0);
    expect(legalMoves([]).uci).toContain(quiet);
  });
});

describe("the 3D set", () => {
  it("glides the moved piece, and the rook when castling", () => {
    const b = boardOf("chess1");
    const one = glidesFor(b, "g1f3", "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1");
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ to: "f3", hop: true });
    const castle = glidesFor(b, "e1g1", "rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4");
    expect(castle.map((g) => g.to)).toEqual(["g1", "f1"]);
    expect(castle[1].from).toEqual(squarePoint(b, "h1"));
  });

  it("sits the seated camera behind my side, looking across the board", () => {
    const b = boardOf("chess2");
    const w = seatShot("chess2", "w");
    const k = seatShot("chess2", "b");
    // White sits on +z: its camera is south of the board, black's north, both above it.
    expect(w.pos[2]).toBeGreaterThan(b.z);
    expect(k.pos[2]).toBeLessThan(b.z);
    expect(w.pos[1]).toBeGreaterThan(b.y + 0.3);
    expect(w.key).not.toBe(k.key);
  });
});

describe("callouts", () => {
  it("says check, mate and draws briefly", () => {
    expect(calloutFor({ k: "move", san: "Qh5+" })).toBe("Check");
    expect(calloutFor({ k: "move", san: "e4" })).toBe(null);
    expect(calloutFor({ k: "over", result: { winner: "w", why: "mate" } })).toBe("Checkmate");
    expect(calloutFor({ k: "over", result: { winner: null, why: "agreed" } })).toBe("Draw");
    expect(calloutFor({ k: "over", result: { winner: "b", why: "left" } })).toBe(null);
  });
});

describe("the agent bridge", () => {
  const ada = { kind: "person" as const, id: "ada", name: "Ada" };
  const rook = { kind: "agent" as const, owner: "ada", agentId: "a1", name: "Rook", look: "Female_Adult_01" };
  const playing = (uci: string[], seats: StationView["seats"] = [ada, rook]): StationView => {
    let s = chess.init(seats, {}, 0, 0);
    uci.forEach((m, i) => (s = chess.apply(s, i % 2, { k: "move", uci: m }, 0)!.s));
    return { st: "chess1", phase: "playing", seats, game: chess.view(s) as ChessView, notice: null, pads: [], opts: {} };
  };

  it("finds my agent's seat only on my page", () => {
    expect(myAgentSeat(playing([]), "ada")).toMatchObject({ seat: 1, side: "b", agentId: "a1" });
    expect(myAgentSeat(playing([]), "bo")).toBe(null);
  });

  it("opens a backend game and seats the agent", async () => {
    fake.answers.set("POST /games/chess", { gameId: "0123456789abcdef" });
    expect(await playAgent("chess1", { id: "a1", name: "Rook", look: "Female_Adult_01" }, false)).toBe(null);
    expect(chessLocal.get("chess1").agentGame).toMatchObject({ gameId: "0123456789abcdef", demo: false });
    expect(fake.sent).toEqual([{ t: "g-agent", st: "chess1", agentId: "a1", name: "Rook", look: "Female_Adult_01" }]);
  });

  it("says Busy when the agent is working", async () => {
    fake.answers.set("POST /games/chess", new Error("busy"));
    expect(await playAgent("chess1", { id: "a1", name: "Rook", look: "x" }, false)).toBe("Busy");
    expect(fake.sent).toEqual([]);
  });

  it("asks the backend on the agent's turn and plays its answer with the remark", async () => {
    chessLocal.set("chess1", { agentGame: { agentId: "a1", gameId: "0123456789abcdef", demo: false, at: Date.now() } });
    fake.answers.set("POST /games/chess/:id/turn", { move: "e7e5", remark: "Symmetry.", fallback: false });
    receive({ t: "g-view", v: playing(["e2e4"]) });
    check();
    await flush();
    const turn = fake.requests.find((r) => r.path.endsWith("/turn"));
    expect(turn?.body).toMatchObject({ side: "b", san: ["e4"] });
    expect((turn?.body as { legalUci: string[] }).legalUci).toHaveLength(20);
    expect(fake.sent).toContainEqual({ t: "g-act", st: "chess1", asAgent: true, a: { k: "move", uci: "e7e5", fallback: false, remark: "Symmetry." } });
    // The same position is never asked twice.
    fake.sent.length = 0;
    check();
    await flush();
    expect(fake.sent).toEqual([]);
  });

  it("passes on an away line and waits", async () => {
    chessLocal.set("chess1", { agentGame: { agentId: "a1", gameId: "0123456789abcdef", demo: false, at: Date.now() } });
    fake.answers.set("POST /games/chess/:id/turn", { away: true, text: "I've got a task, back in a bit" });
    receive({ t: "g-view", v: playing(["d2d4"]) });
    check();
    await flush();
    expect(fake.sent).toContainEqual({ t: "g-act", st: "chess1", asAgent: true, a: { k: "away", text: "I've got a task, back in a bit" } });
    const asked = fake.requests.length;
    check();
    await flush();
    expect(fake.requests.length).toBe(asked);
  });

  it("ends the backend game when the table is done", async () => {
    chessLocal.set("chess1", { agentGame: { agentId: "a1", gameId: "0123456789abcdef", demo: false, at: 0 } });
    fake.answers.set("DELETE /games/chess/:id", null);
    receive({ t: "g-view", v: { ...playing([]), phase: "over" } });
    check();
    await flush();
    expect(fake.requests).toContainEqual({ method: "DELETE", path: "/games/chess/0123456789abcdef", body: undefined });
    expect(chessLocal.get("chess1").agentGame).toBe(null);
  });
});
