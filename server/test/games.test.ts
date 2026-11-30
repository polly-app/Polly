// The Game Room's host in the office room (spec game-room-server): lobbies, starts, moves checked
// by the shared rules, leaves, the agent seat's owner rule, draw & guess secrets and the corner
// dwell, timers only while needed, phone pad pairing, the day's board, and the pad link.
import { env, runInDurableObject, SELF } from "./harness";
import { describe, expect, it } from "vitest";
import { HQ_FRAME, PROTOCOL_VERSION, type PeerState, type Space, type StationView } from "@polly/net";
import type { OfficeRoom } from "../src/officeRoom";
import type { OfficeGames } from "../src/games";
import { corner } from "@polly/games";
import { open, ORIGIN, type Sock, sleep } from "./sock";

const FLOOR: Space = { k: "building", id: "hq", level: 26 };
const LOBBY: Space = { k: "building", id: "hq", level: 0 };

async function makeOffice(): Promise<string> {
  const res = await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  return ((await res.json()) as { code: string }).code;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMsg = { t: any; [k: string]: any };
type Person = { s: Sock<AnyMsg>; id: string; seq: number; name: string };
/** Forgets what a socket got so far, so waits see only what comes next. */
const fresh = (...ps: (Person | Sock<AnyMsg>)[]) => ps.forEach((p) => ("s" in p ? p.s : p).inbox.splice(0));
const sock = (path: string) => open<AnyMsg>(path);

async function join(code: string, name: string): Promise<Person> {
  const s = await sock(`/parties/office/${code}`);
  s.send({ t: "hello", v: PROTOCOL_VERSION, name, look: { avatar: "Business_Male_02" } });
  const w = await s.next("welcome");
  return { s, id: w.selfId as string, seq: 0, name };
}

const world = (x: number, z: number): [number, number, number] => {
  const c = Math.cos(HQ_FRAME.ry);
  const s = Math.sin(HQ_FRAME.ry);
  return [HQ_FRAME.x + c * x + s * z, 110, HQ_FRAME.z - s * x + c * z];
};
function moveTo(p: Person, x: number, z: number, sp: Space = FLOOR) {
  p.seq += 1;
  const s: PeerState = { p: world(x, z), yaw: 0, anim: "idle", spd: 0, air: 0, sp, seq: p.seq };
  p.s.send({ t: "state", s });
}
/** On level 26, outside the drawing corner. */
const toFloor = (p: Person) => moveTo(p, 9, -9);
/** Inside the drawing corner: its middle, `dx` metres across. */
const toCorner = (p: Person, dx = 0) => {
  const r = corner.DRAW_CORNER_RECT;
  moveTo(p, (r.x0 + r.x1) / 2 + dx, (r.z0 + r.z1) / 2);
};

const viewOf = async (p: Person, st: string, where: (v: StationView) => boolean = () => true, ms = 3000): Promise<StationView> =>
  (await p.s.next("g-view", ms, (m) => (m.v as StationView).st === st && where(m.v as StationView))).v as StationView;
const stubOf = (code: string) => env.Office.get(env.Office.idFromName(code));
const inHost = <T>(code: string, fn: (g: OfficeGames) => T) => runInDurableObject(stubOf(code), (room: OfficeRoom) => fn((room as unknown as { games(): OfficeGames }).games()));

async function chessGame() {
  const code = await makeOffice();
  const a = await join(code, "Ada");
  const b = await join(code, "Bo");
  toFloor(a);
  toFloor(b);
  await sleep(150);
  a.s.send({ t: "g-join", st: "chess1" });
  await viewOf(b, "chess1", (v) => v.seats.length === 1);
  b.s.send({ t: "g-join", st: "chess1" });
  await viewOf(a, "chess1", (v) => v.seats.length === 2);
  b.s.send({ t: "g-start", st: "chess1" });
  await viewOf(a, "chess1", (v) => v.phase === "playing");
  return { code, a, b };
}

describe("stations", () => {
  it("joining needs you on level 26", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    moveTo(a, 0, 0, LOBBY);
    await sleep(150);
    a.s.send({ t: "g-join", st: "darts" });
    expect((await a.s.collect("g-view", 300)).filter((m) => (m.v as StationView).st === "darts")).toEqual([]);
    toFloor(a);
    await sleep(150);
    a.s.send({ t: "g-join", st: "darts" });
    const v = await viewOf(a, "darts", (x) => x.phase === "lobby");
    expect(v.seats).toEqual([{ kind: "person", id: a.id, name: "Ada" }]);
  });

  it("everyone learns every station and the board on joining", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    for (const st of ["chess1", "chess2", "darts", "bowling", "draw"]) expect((await viewOf(a, st)).phase).toBe("idle");
    const board = await a.s.next("g-board");
    expect((board.b as { day: string }).day).toBe(new Date().toISOString().slice(0, 10));
  });

  it("chess: start, moves checked by the rules, out-of-turn dropped", async () => {
    const { a, b } = await chessGame();
    a.s.send({ t: "g-act", st: "chess1", a: { k: "move", uci: "e7e5" } }); // white is Ada, not her move
    b.s.send({ t: "g-act", st: "chess1", a: { k: "move", uci: "e7e5" } }); // black, out of turn
    a.s.send({ t: "g-act", st: "chess1", a: { k: "move", uci: "e2e5" } }); // illegal
    expect((await a.s.collect("g-event", 300)).length).toBe(0);
    a.s.send({ t: "g-act", st: "chess1", a: { k: "move", uci: "e2e4" } });
    const ev = await b.s.next("g-event");
    expect(ev.ev).toMatchObject({ k: "move", seat: 0, uci: "e2e4", san: "e4" });
    const v = await viewOf(b, "chess1", (x) => (x.game as { moves: number } | null)?.moves === 1);
    expect((v.game as { turn: string }).turn).toBe("b");
  });

  it("a leave gives the other the win, a notice, then idle; no timer after", async () => {
    const { code, a, b } = await chessGame();
    b.s.send({ t: "g-leave", st: "chess1" });
    const over = await viewOf(a, "chess1", (v) => v.phase === "over");
    expect(over.notice).toBe("Bo left");
    expect((over.game as { result: unknown }).result).toEqual({ winner: "w", why: "left" });
    const board = await a.s.next("g-board", 3000, (m) => (m.b as { bests: { chessWins: unknown } }).bests.chessWins !== null);
    expect((board.b as { bests: { chessWins: unknown } }).bests.chessWins).toEqual({ name: "Ada", n: 1 });
    expect(await inHost(code, (g) => g.nextTimer)).not.toBeNull();
    fresh(a);
    await viewOf(a, "chess1", (v) => v.phase === "idle", 6000);
    expect(await inHost(code, (g) => g.nextTimer)).toBeNull();
  });

  it("no live game, no timer (chess without a clock)", async () => {
    const { code } = await chessGame();
    expect(await inHost(code, (g) => g.nextTimer)).toBeNull();
    expect(await inHost(code, (g) => g.station("chess1").phase)).toBe("playing");
  });

  it("the game survives a reload of the host from storage", async () => {
    const { code, a } = await chessGame();
    a.s.send({ t: "g-act", st: "chess1", a: { k: "move", uci: "d2d4" } });
    await a.s.next("g-event");
    await sleep(50);
    const back = await runInDurableObject(stubOf(code), async (room: OfficeRoom, state) => {
      const { OfficeGames } = await import("../src/games");
      const g = new OfficeGames({ storage: state.storage, people: () => [], sendTo: () => {}, broadcast: () => {}, padSend: () => {}, code: () => room.name });
      await g.load(Date.now());
      const st = g.station("chess1");
      g.stop();
      return st;
    });
    expect(back.phase).toBe("playing");
    expect((back.state as { uci: string[] }).uci).toEqual(["d2d4"]);
  });

  it("agent seats: only the owner's page moves for the agent, only on its turn", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    toFloor(a);
    await sleep(150);
    a.s.send({ t: "g-join", st: "chess2" });
    await viewOf(a, "chess2", (v) => v.seats.length === 1);
    b.s.send({ t: "g-agent", st: "chess2", agentId: "agent-9", name: "Ava", look: "Business_Female_02" }); // not Bo's to seat
    a.s.send({ t: "g-agent", st: "chess2", agentId: "agent-9", name: "Ava", look: "Business_Female_02" });
    const v = await viewOf(a, "chess2", (x) => x.seats.length === 2);
    expect(v.seats[1]).toEqual({ kind: "agent", owner: a.id, agentId: "agent-9", name: "Ava", look: "Business_Female_02" });
    a.s.send({ t: "g-start", st: "chess2" });
    await viewOf(a, "chess2", (x) => x.phase === "playing");
    // Not the agent's turn yet.
    a.s.send({ t: "g-act", st: "chess2", asAgent: true, a: { k: "move", uci: "e7e5" } });
    expect(await a.s.collect("g-event", 250)).toEqual([]);
    a.s.send({ t: "g-act", st: "chess2", a: { k: "move", uci: "e2e4" } });
    await a.s.next("g-event");
    // Bo cannot move for Ava.
    b.s.send({ t: "g-act", st: "chess2", asAgent: true, a: { k: "move", uci: "e7e5" } });
    expect(await a.s.collect("g-event", 250)).toEqual([]);
    fresh(b);
    a.s.send({ t: "g-act", st: "chess2", asAgent: true, a: { k: "move", uci: "e7e5", fallback: true, remark: "Classic." } });
    const evs = [(await b.s.next("g-event")).ev, (await b.s.next("g-event")).ev];
    expect(evs).toEqual([
      { k: "move", seat: 1, uci: "e7e5", san: "e5", fallback: true },
      { k: "say", seat: 1, text: "Classic." },
    ]);
    // The owner leaving ends the agent's game.
    a.s.ws.close();
    const over = await viewOf(b, "chess2", (x) => x.phase === "over");
    expect((over.game as { result: unknown }).result).toEqual({ winner: null, why: "left" });
  });

  it("darts and bowling: throws are rolled on the server and sent to everyone", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    toFloor(a);
    toFloor(b);
    await sleep(150);
    for (const p of [a, b]) p.s.send({ t: "g-join", st: "bowling" });
    await viewOf(a, "bowling", (v) => v.seats.length === 2);
    a.s.send({ t: "g-start", st: "bowling", opts: { frames: 5 } });
    const v = await viewOf(b, "bowling", (x) => x.phase === "playing");
    expect(v.opts).toEqual({ frames: 5 });
    b.s.send({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 0, aim: 0, speed: 8, curve: 0 } } });
    expect(await a.s.collect("g-event", 250)).toEqual([]);
    a.s.send({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 0.3, aim: 0, speed: 7.5, curve: -0.4 } } });
    const ev = (await b.s.next("g-event")).ev as { k: string; downMask: number; standingBefore: number; seed: number };
    expect(ev.k).toBe("roll");
    expect(ev.standingBefore).toBe(0x3ff);
    expect(typeof ev.seed).toBe("number");
    // Live aim from a seated player goes to everyone, paced.
    a.s.send({ t: "g-aim", st: "bowling", v: [0.2, 0] });
    a.s.send({ t: "g-aim", st: "bowling", v: [0.3, 0] });
    const aims = await b.s.collect("g-aim", 300);
    expect(aims).toEqual([{ t: "g-aim", st: "bowling", who: a.id, v: [0.2, 0] }]);
  });

  it("darts and bowling start with one player too", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    toFloor(a);
    await sleep(150);
    a.s.send({ t: "g-join", st: "darts" });
    await viewOf(a, "darts", (v) => v.phase === "lobby" && v.seats.length === 1);
    a.s.send({ t: "g-start", st: "darts" });
    const v = await viewOf(a, "darts", (x) => x.phase === "playing");
    expect(v.seats.map((x) => x.name)).toEqual(["Ada"]);
    a.s.send({ t: "g-act", st: "darts", a: { k: "throw", aim: [0, 0.1], power: 0.5, wobble: 0 } });
    expect(((await a.s.next("g-event")).ev as { k: string }).k).toBe("dart");
    // Chess still needs a second seat (a person, or one of my agents).
    a.s.send({ t: "g-leave", st: "darts" });
    a.s.send({ t: "g-join", st: "chess1" });
    await viewOf(a, "chess1", (x) => x.phase === "lobby");
    a.s.send({ t: "g-start", st: "chess1" });
    expect(await a.s.collect("g-view", 250).then((vs) => vs.some((m) => (m as unknown as { v: StationView }).v.st === "chess1" && (m as unknown as { v: StationView }).v.phase === "playing"))).toBe(false);
  });

    it("lobby members off the floor for 10 s leave the lobby", { timeout: 20_000 }, async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    toFloor(a);
    await sleep(150);
    a.s.send({ t: "g-join", st: "darts" });
    await viewOf(a, "darts", (v) => v.phase === "lobby");
    fresh(a);
    moveTo(a, 0, 0, LOBBY);
    // Keep the socket alive past the 6 s silence limit, as the office page does.
    const pinger = setInterval(() => a.s.send("ping"), 2000);
    const idle = await viewOf(a, "darts", (v) => v.phase === "idle", 12_000).finally(() => clearInterval(pinger));
    expect(idle.seats).toEqual([]);
    expect(await inHost(code, (g) => g.nextTimer)).toBeNull();
  });
});

describe("draw & guess", () => {
  it("joins by place after 2 s in the corner, leaves on walking out", { timeout: 10_000 }, async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    toCorner(a);
    await sleep(500);
    expect(await inHost(code, (g) => g.station("draw").seats)).toEqual([]);
    expect(await inHost(code, (g) => g.nextTimer)).not.toBeNull();
    const v = await viewOf(a, "draw", (x) => x.seats.length === 1, 4000);
    expect(v.phase).toBe("lobby");
    fresh(a);
    toFloor(a);
    await viewOf(a, "draw", (x) => x.phase === "idle");
    expect(await inHost(code, (g) => g.nextTimer)).toBeNull();
  });

  it("the word never reaches a guesser's page before the reveal", { timeout: 15_000 }, async () => {
    const code = await makeOffice();
    const ps = [await join(code, "Ada"), await join(code, "Bo"), await join(code, "Cy")];
    ps.forEach((p, i) => toCorner(p, i - 1));
    await viewOf(ps[0], "draw", (v) => v.seats.length === 3, 5000);
    ps[1].s.send({ t: "g-start", st: "draw" });
    // Started (looked for, not taken: the drawer's copy of this view carries the choices).
    const playing = () => ps[0].s.inbox.some((m) => m.t === "g-view" && (m.v as StationView).st === "draw" && (m.v as StationView).phase === "playing");
    for (let t = 0; t < 50 && !playing(); t++) await sleep(100);
    const drawer = await inHost(code, (g) => (g.station("draw").state as { drawer: string }).drawer);
    const d = ps.find((p) => p.id === drawer)!;
    const guessers = ps.filter((p) => p !== d);
    const v = await viewOf(d, "draw", (x) => !!(x.game as { choices: string[] | null } | null)?.choices);
    const choices = (v.game as { choices: string[] }).choices;
    expect(choices).toHaveLength(3);
    d.s.send({ t: "g-act", st: "draw", a: { k: "pick", i: 1 } });
    const word = choices[1];
    await viewOf(d, "draw", (x) => (x.game as { word: string | null } | null)?.word === word);
    d.s.send({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 1, w: 0, p: [10, 10, 20, 20] }] } });
    guessers[0].s.send({ t: "g-act", st: "draw", a: { k: "guess", text: "definitely wrong" } });
    guessers[1].s.send({ t: "g-act", st: "draw", a: { k: "guess", text: word.slice(0, -1) + (word.endsWith("x") ? "y" : "x") } });
    // Both guesses handled (the near one's "close" is in), however long a busy machine takes.
    for (let t = 0; t < 50 && !guessers[1].s.inbox.some((m) => m.t === "g-event" && (m.ev as { k: string }).k === "close"); t++) await sleep(100);
    await sleep(100);
    // A late joiner gets the drawing so far.
    const late = await join(code, "Di");
    const all = await late.s.next("g-strokes-all");
    expect(all.strokes).toEqual([{ c: 1, w: 0, p: [10, 10, 20, 20] }]);
    for (const g of [...guessers, late]) {
      const frames = g.s.inbox.map((m) => JSON.stringify(m));
      expect(frames.length).toBeGreaterThan(0);
      for (const f of frames) expect(f).not.toContain(`"${word}"`);
      for (const c of choices) for (const f of frames) expect(f).not.toContain(`"${c}"`);
    }
    // "close" went only to its guesser.
    expect(guessers[1].s.inbox.some((m) => m.t === "g-event" && (m.ev as { k: string }).k === "close")).toBe(true);
    expect(guessers[0].s.inbox.some((m) => m.t === "g-event" && (m.ev as { k: string }).k === "close")).toBe(false);
    // A right guess: "<name> got it" for everyone.
    guessers[0].s.send({ t: "g-act", st: "draw", a: { k: "guess", text: word.toUpperCase() } });
    const got = await guessers[1].s.next("g-event", 3000, (m) => (m.ev as { k: string }).k === "got");
    expect(got.ev).toMatchObject({ k: "got", who: guessers[0].id, name: guessers[0].name });
    guessers[1].s.send({ t: "g-act", st: "draw", a: { k: "guess", text: word } });
    const reveal = await guessers[1].s.next("g-event", 3000, (m) => (m.ev as { k: string }).k === "reveal");
    expect((reveal.ev as { word: string }).word).toBe(word);
  });
});

describe("phone pad", () => {
  async function pairing() {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    a.s.send({ t: "g-pad-code" });
    const m = await a.s.next("g-pad-code");
    const [office, secret] = (m.code as string).split(".");
    expect(office).toBe(code);
    expect(m.exp as number).toBeGreaterThan(Date.now() + 100_000);
    return { code, a, secret };
  }

  it("pairs once, acts only for its owner, resumes, and says when the owner leaves", async () => {
    const { code, a, secret } = await pairing();
    const pad = await sock(`/parties/office/${code}`);
    pad.send({ t: "pad-hello", secret });
    const ok = await pad.next("pad-ok");
    expect(ok.name).toBe("Ada");
    expect((await pad.next("pad-view")).mode).toBe("idle");
    // A pad is not a person.
    const b = await join(code, "Bo");
    const people = await runInDurableObject(stubOf(code), (room: OfficeRoom) => (room as unknown as { people(): { id: string }[] }).people().map((p) => p.id));
    expect(people.sort()).toEqual([a.id, b.id].sort());
    // Second use of the same secret.
    const again = await sock(`/parties/office/${code}`);
    again.send({ t: "pad-hello", secret });
    expect((await again.next("pad-bye")).why).toBe("used");
    // Darts through the pad, as Ada.
    toFloor(a);
    toFloor(b);
    await sleep(150);
    a.s.send({ t: "g-join", st: "darts" });
    b.s.send({ t: "g-join", st: "darts" });
    await viewOf(a, "darts", (v) => v.seats.length === 2);
    a.s.send({ t: "g-start", st: "darts" });
    const pv = await pad.next("pad-view", 3000, (m) => m.mode === "darts" && m.myTurn === true);
    expect(pv.line).toContain("Ada 301");
    const withPad = await viewOf(b, "darts", (v) => v.pads.includes(a.id));
    expect(withPad.pads).toEqual([a.id]);
    pad.send({ t: "g-act", st: "darts", a: { k: "throw", aim: [0, 0], power: 0.62, wobble: 0 } });
    const ev = await b.s.next("g-event");
    expect(ev.ev).toMatchObject({ k: "dart", seat: 0 });
    await viewOf(a, "darts", (v) => (v.game as { darts: unknown[] } | null)?.darts.length === 1);
    // A pad may not join or start games.
    pad.send({ t: "g-leave", st: "darts" });
    expect(await a.s.collect("g-view", 250)).toEqual([]);
    // Reconnect with the token.
    fresh(b);
    pad.ws.close();
    await viewOf(b, "darts", (v) => v.pads.length === 0);
    const back = await sock(`/parties/office/${code}`);
    back.send({ t: "pad-resume", token: ok.token });
    expect((await back.next("pad-ok")).token).toBe(ok.token);
    await viewOf(b, "darts", (v) => v.pads.includes(a.id));
    // The owner leaves the office: the pad is told, the token is forgotten.
    a.s.ws.close();
    expect((await back.next("pad-bye")).why).toBe("owner-left");
    await sleep(100);
    const stale = await sock(`/parties/office/${code}`);
    stale.send({ t: "pad-resume", token: ok.token });
    expect((await stale.next("pad-bye")).why).toBe("expired");
  });

  it("a guesser's phone sees the drawing: live strokes, and the page so far when it pairs mid-round", { timeout: 15_000 }, async () => {
    const code = await makeOffice();
    const ps = [await join(code, "Ada"), await join(code, "Bo")];
    ps.forEach((p, i) => toCorner(p, i - 0.5));
    await viewOf(ps[0], "draw", (v) => v.seats.length === 2, 5000);
    ps[0].s.send({ t: "g-start", st: "draw" });
    await sleep(300);
    const drawer = await inHost(code, (g) => (g.station("draw").state as { drawer: string }).drawer);
    const d = ps.find((p) => p.id === drawer)!;
    const guesser = ps.find((p) => p !== d)!;
    await viewOf(d, "draw", (x) => !!(x.game as { choices: string[] | null } | null)?.choices);
    d.s.send({ t: "g-act", st: "draw", a: { k: "pick", i: 0 } });
    await viewOf(d, "draw", (x) => (x.game as { phase: string } | null)?.phase === "drawing");
    d.s.send({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 1, w: 0, p: [10, 10, 20, 20] }] } });
    await guesser.s.next("g-event", 3000, (m) => (m.ev as { k: string }).k === "strokes");
    // The guesser pairs a phone now: it gets the page so far, then the next strokes live.
    guesser.s.send({ t: "g-pad-code" });
    const m = await guesser.s.next("g-pad-code");
    const pad = await sock(`/parties/office/${code}`);
    pad.send({ t: "pad-hello", secret: (m.code as string).split(".")[1] });
    await pad.next("pad-ok");
    const all = await pad.next("pad-strokes");
    expect(all.s).toEqual([{ c: 1, w: 0, p: [10, 10, 20, 20] }]);
    d.s.send({ t: "g-act", st: "draw", a: { k: "strokes", s: [{ c: 2, w: 1, p: [30, 30, 40, 40] }] } });
    const live = await pad.next("pad-event", 3000, (x) => (x.ev as { k: string }).k === "strokes");
    expect(live.ev).toMatchObject({ k: "strokes", s: [{ c: 2, w: 1, p: [30, 30, 40, 40] }] });
    d.s.send({ t: "g-act", st: "draw", a: { k: "clear" } });
    expect((await pad.next("pad-event", 3000, (x) => (x.ev as { k: string }).k === "clear")).st).toBe("draw");
  });

  it("codes expire after 2 minutes; unknown codes are expired", async () => {
    const { code, secret } = await pairing();
    await runInDurableObject(stubOf(code), async (_room: OfficeRoom, state) => {
      const key = `padcode:${secret}`;
      const c = (await state.storage.get<{ owner: string; exp: number; used: boolean }>(key))!;
      await state.storage.put(key, { ...c, exp: Date.now() - 1 });
    });
    const pad = await sock(`/parties/office/${code}`);
    pad.send({ t: "pad-hello", secret });
    expect((await pad.next("pad-bye")).why).toBe("expired");
    const other = await sock(`/parties/office/${code}`);
    other.send({ t: "pad-hello", secret: "f".repeat(32) });
    expect((await other.next("pad-bye")).why).toBe("expired");
  });

  it("GET /pad/<code> sends the phone to the pad page; a bad link is 404", async () => {
    const good = `${"0".repeat(16)}.${"a".repeat(32)}`;
    const res = await SELF.fetch(`${ORIGIN}/pad/${good}`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/pad.html?p=${good}`);
    expect((await SELF.fetch(`${ORIGIN}/pad/nope.${"a".repeat(32)}`, { redirect: "manual" })).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/pad/${"0".repeat(16)}.xyz`, { redirect: "manual" })).status).toBe(404);
  });
});

describe("the day's board", () => {
  it("a stored board from another day starts fresh", async () => {
    const code = await makeOffice();
    await join(code, "Ada");
    const day = await runInDurableObject(stubOf(code), async (room: OfficeRoom, state) => {
      await state.storage.put("games:board", { day: "2020-01-01", bests: { chessWins: { name: "Old", n: 9 }, bowlingHigh: null, dartsCheckout: null, drawTop: null }, chessCounts: { Old: 9 } });
      const { OfficeGames } = await import("../src/games");
      const g = new OfficeGames({ storage: state.storage, people: () => [], sendTo: () => {}, broadcast: () => {}, padSend: () => {}, code: () => room.name });
      await g.load(Date.now());
      g.stop();
      return g.boardMsg();
    });
    expect(day.day).toBe(new Date().toISOString().slice(0, 10));
    expect(day.bests.chessWins).toBeNull();
  });

  it("says what is being played now", async () => {
    const { a } = await chessGame();
    const b = await a.s.next("g-board", 3000, (m) => (m.b as { now: unknown[] }).now.length > 0);
    expect((b.b as { now: unknown[] }).now).toEqual([{ st: "chess1", line: "Chess: Ada vs Bo" }]);
  });
});
