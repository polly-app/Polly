import { env, runInDurableObject, SELF } from "cloudflare:test";
import { getServerByName } from "partyserver";
import { describe, expect, it } from "vitest";
import { GAME_CLOSE, type GameServerMessage, type PeerState, PROTOCOL_VERSION, type TableServerMessage } from "@polly/net";
import { tt } from "@polly/games";
import { open, ORIGIN, sleep } from "./sock";

type OfficeMsg = TableServerMessage | ({ t: "welcome" | "joined" | "left" | "batch" | "error" } & Record<string, unknown>);
type G = GameServerMessage;

async function makeOffice(): Promise<string> {
  const res = await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  return ((await res.json()) as { code: string }).code;
}

/** A person in the office, standing at `end` of the table (or elsewhere). */
async function person(code: string, name: string, where: { end: 0 | 1 } | { far: true }) {
  const c = await open<OfficeMsg>(`/parties/office/${code}`);
  c.send({ t: "hello", v: PROTOCOL_VERSION, name, look: { avatar: "Business_Male_02" } });
  const w = (await c.next("welcome")) as { selfId: string };
  const spot = "end" in where ? tt.standPoint(where.end) : { x: 0, y: 1, z: 0, yaw: 0 };
  const s: PeerState = { p: [Math.round(spot.x * 100) / 100, Math.round(spot.y * 100) / 100, Math.round(spot.z * 100) / 100], yaw: 0, anim: "idle", spd: 0, air: 0, sp: { k: "building", id: "hq", level: 26 }, seq: 1 };
  c.send({ t: "state", s });
  await sleep(50);
  return { c, id: w.selfId };
}

/** Two people take the ends; returns their office sockets and match tickets. */
async function startMatch() {
  const code = await makeOffice();
  const a = await person(code, "Ada", { end: 0 });
  const b = await person(code, "Bo", { end: 1 });
  a.c.send({ t: "table-take", end: 0 });
  await a.c.next("table", 3000, (m) => (m as { ends: unknown[] }).ends[0] === a.id);
  b.c.send({ t: "table-take", end: 1 });
  const ma = (await a.c.next("match")) as Extract<TableServerMessage, { t: "match" }>;
  const mb = (await b.c.next("match")) as Extract<TableServerMessage, { t: "match" }>;
  const table = (await a.c.next("table", 3000, (m) => (m as { match: unknown }).match !== null)) as Extract<TableServerMessage, { t: "table" }>;
  return { code, a, b, ma, mb, table };
}

const game = (name: string, token: string) => open<G>(`/parties/game/${name}?t=${encodeURIComponent(token)}`);
const decode = (s: unknown) => tt.tableTennis.decode(s) as tt.TTState;
const stub = (name: string) => env.Game.get(env.Game.idFromName(name));

describe("the table in the office", () => {
  it("only lets a person take an end they stand at, on the table's floor", async () => {
    const code = await makeOffice();
    const far = await person(code, "Far", { far: true });
    far.c.send({ t: "table-take", end: 0 });
    expect(await far.c.next("table")).toEqual({ t: "table", ends: [null, null], match: null });
    const near = await person(code, "Near", { end: 1 });
    near.c.send({ t: "table-take", end: 0 }); // the wrong end
    expect(await near.c.next("table")).toEqual({ t: "table", ends: [null, null], match: null });
    near.c.send({ t: "table-take", end: 1 });
    expect(await far.c.next("table")).toEqual({ t: "table", ends: [null, near.id], match: null });
    near.c.send({ t: "table-leave" });
    expect(await far.c.next("table")).toEqual({ t: "table", ends: [null, null], match: null });
  });

  it("frees an end when its person leaves the office, and tells newcomers about the table", async () => {
    const code = await makeOffice();
    const a = await person(code, "Ada", { end: 0 });
    a.c.send({ t: "table-take", end: 0 });
    await a.c.next("table");
    const late = await person(code, "Late", { far: true });
    expect(await late.c.next("table")).toEqual({ t: "table", ends: [a.id, null], match: null });
    a.c.ws.close(1000, "bye");
    expect(await late.c.next("table")).toEqual({ t: "table", ends: [null, null], match: null });
  });

  it("gives a returning player their ticket again", async () => {
    const { code, a, ma } = await startMatch();
    // Same person id: join again with the resume token from the first welcome.
    const again = await open<OfficeMsg>(`/parties/office/${code}`);
    const first = (await runInDurableObject(env.Office.get(env.Office.idFromName(code)), (room) => {
      for (const c of room.getConnections<{ id?: string; resume?: string }>()) if ((c.state as { id?: string })?.id === a.id) return (c.state as { resume: string }).resume;
      return "";
    })) as string;
    again.send({ t: "hello", v: PROTOCOL_VERSION, name: "Ada", look: { avatar: "Business_Male_02" }, resume: first });
    expect(await again.next("match")).toMatchObject({ name: ma.name, seat: 0, token: ma.token });
  });

  it("starts a match when both ends are taken: tickets to the players, a spectate ticket to all", async () => {
    const { ma, mb, table, a, b } = await startMatch();
    expect(ma).toMatchObject({ t: "match", seat: 0, game: "table-tennis" });
    expect(mb).toMatchObject({ seat: 1, name: ma.name });
    expect(ma.token).not.toBe(mb.token);
    expect(table.ends).toEqual([a.id, b.id]);
    expect(table.match?.name).toBe(ma.name);
  });
});

describe("GameRoom", () => {
  it("refuses bad tokens and unknown matches", async () => {
    const { ma } = await startMatch();
    const bad = await game(ma.name, "x".repeat(20));
    expect((await bad.closed).code).toBe(GAME_CLOSE.badToken);
    const res = await SELF.fetch(`${ORIGIN}/parties/game/NOPE/x`, { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/parties/game/${ma.name}/internal/start`, { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("welcomes each role, runs only with both players, and sends snapshots at 30 Hz to players, 10 Hz to spectators", async () => {
    const { ma, mb, table } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    const w0 = await p0.next("welcome");
    expect(w0).toMatchObject({ role: "player", seat: 0, names: ["Ada", "Bo"], score: [0, 0], away: [false, true] });
    const quiet = await p0.collect("snap", 300);
    expect(quiet).toEqual([]); // nothing runs with one player
    const p1 = await game(mb.name, mb.token);
    expect(await p1.next("welcome")).toMatchObject({ role: "player", seat: 1 });
    const spec = await game(ma.name, table.match!.spectate);
    expect(await spec.next("welcome")).toMatchObject({ role: "spectator", seat: null });
    const [snaps, specSnaps] = await Promise.all([p0.collect("snap", 1000), spec.collect("snap", 1000)]);
    expect(snaps.length).toBeGreaterThanOrEqual(20);
    expect(snaps.length).toBeLessThanOrEqual(36);
    expect(specSnaps.length).toBeGreaterThanOrEqual(6);
    expect(specSnaps.length).toBeLessThanOrEqual(13);
    const s = decode(snaps.at(-1)!.s);
    expect(s.tick).toBe(snaps.at(-1)!.tick);
  });

  it("takes a player's paddle input, ignores spectators, answers pings", async () => {
    const { ma, mb, table } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    const p1 = await game(mb.name, mb.token);
    const spec = await game(ma.name, table.match!.spectate);
    await Promise.all([p0.next("welcome"), p1.next("welcome"), spec.next("welcome")]);
    const pose = tt.mouseToPose(0, 0.9, 0.8);
    p0.send({ t: "input", seq: 1, pose });
    spec.send({ t: "input", seq: 1, pose: tt.mouseToPose(1, 0, 0) });
    await sleep(200);
    const s = decode((await p1.next("snap")).s);
    expect(s.paddles[0].p[2]).toBeCloseTo(pose.p[2], 6);
    expect(s.paddles[1].at).toBe(-1);
    p1.send({ t: "ping", c: 123, rtt: 40 });
    expect(await p1.next("pong")).toMatchObject({ c: 123 });
  });

  it("accepts a fair hit on the toss and refuses one out of reach", async () => {
    const { ma, mb } = await startMatch();
    const ps = [await game(ma.name, ma.token), await game(mb.name, mb.token)];
    const w = await ps[0].next("welcome");
    await ps[1].next("welcome");
    const server = decode(w.s).rules.server;
    const me = ps[server];
    // Wait for the toss, then claim a hit right at the ball.
    let snap = await me.next("snap", 4000, (m) => decode(m.s).phase === "toss");
    let s = decode(snap.s);
    const far: tt.Vec3 = [s.ball.p[0], s.ball.p[1], s.ball.p[2] + 0.6];
    me.send({ t: "hit", c: { tick: snap.tick, pose: { p: far, n: [tt.facing(server), 0, 0] }, vel: [0, 0, 0] } });
    expect(await me.next("hit-refused")).toMatchObject({ why: "out of reach" });
    snap = await me.next("snap", 4000, (m) => decode(m.s).phase === "toss");
    s = decode(snap.s);
    const f = tt.facing(server);
    me.send({ t: "hit", c: { tick: snap.tick, pose: { p: s.ball.p, n: [f, 0, 0] }, vel: [3 * f, 0, 0] } });
    const ev = await ps[1 - server].next("ev", 3000, (m) => m.e.some((e) => (e as { k: string }).k === "hit"));
    expect(ev.e).toContainEqual({ k: "hit", seat: server });
    // Snapshots queued before the claim landed still show the toss; the next ones carry the hit.
    const after = decode((await ps[1 - server].next("snap", 1000, (m) => decode(m.s).rules.lastHitter === server)).s);
    expect(after.phase).toBe("rally");
    expect(after.rules.serving).toBe(true);
    expect(after.ball.v[0] * tt.facing(server)).toBeGreaterThan(0);
  });

  it("scores to 11, sends over after the point grace, offers a rematch and restarts", async () => {
    const { ma, mb } = await startMatch();
    const ps = [await game(ma.name, ma.token), await game(mb.name, mb.token)];
    await Promise.all([ps[0].next("welcome"), ps[1].next("welcome")]);
    // Jump to 10-0 with seat 1 to serve, then let seat 1 miss the toss.
    await runInDurableObject(stub(ma.name), (room) => {
      const r = room as unknown as { s: tt.TTState; history: { push(t: number, s: unknown): void } };
      const rules = { ...r.s.rules, score: [10, 0] as [number, number], server: 1 as const, firstServer: 1 as const };
      r.s = { ...r.s, phase: "hold", phaseAt: r.s.tick, rules };
      r.history.push(r.s.tick, r.s);
    });
    const point = await ps[0].next("ev", 6000, (m) => m.e.some((e) => (e as { k: string }).k === "point"));
    expect(point.score).toEqual([11, 0]);
    expect(point.e).toContainEqual({ k: "over", winner: 0, score: [11, 0] });
    expect(await ps[1].next("over", 4000)).toEqual({ t: "over", winner: 0, score: [11, 0], reason: "won" });
    await ps[0].next("rematch");
    ps[0].send({ t: "rematch" });
    expect((await ps[1].next("rematch", 3000, (m) => m.votes[0])).votes).toEqual([true, false]);
    ps[1].send({ t: "rematch" });
    const restart = await ps[0].next("restart");
    expect(restart.score).toEqual([0, 0]);
    expect(decode(restart.s).rules.score).toEqual([0, 0]);
  });

  it("a player who leaves forfeits; the room then shuts down and frees the table", async () => {
    const { ma, mb, a } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    const p1 = await game(mb.name, mb.token);
    await Promise.all([p0.next("welcome"), p1.next("welcome")]);
    p1.send({ t: "leave" });
    expect(await p0.next("over")).toEqual({ t: "over", winner: 0, score: [0, 0], reason: "forfeit" });
    expect((await p0.closed).code).toBe(GAME_CLOSE.ended);
    expect(await a.c.next("table", 8000, (m) => (m as { ends: unknown[] }).ends[0] === null)).toEqual({ t: "table", ends: [null, null], match: null });
    await runInDurableObject(stub(ma.name), async (_room, state) => {
      expect(await state.storage.get("setup")).toBeUndefined();
    });
    const again = await game(ma.name, ma.token);
    expect((await again.closed).code).toBe(GAME_CLOSE.badToken);
  }, 15000);

  it("pauses while a player is away and ends the match when everyone has gone", async () => {
    const { ma, mb, a } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    const p1 = await game(mb.name, mb.token);
    await Promise.all([p0.next("welcome"), p1.next("welcome")]);
    await p0.next("snap");
    p1.ws.close(1000, "gone");
    expect((await p0.next("away", 3000, (m) => m.away[1])).away).toEqual([false, true]);
    await sleep(100);
    expect(await p0.collect("snap", 300)).toEqual([]);
    // Back within the forfeit time: the match goes on.
    const back = await game(mb.name, mb.token);
    await back.next("welcome");
    await p0.next("snap", 2000);
    p0.ws.close(1000, "gone");
    back.ws.close(1000, "gone");
    expect(await a.c.next("table", 8000, (m) => (m as { ends: unknown[] }).ends[0] === null)).toEqual({ t: "table", ends: [null, null], match: null });
  }, 15000);
});

describe("phone paddle pairing", () => {
  it("pairs once with a short-lived code, relays the phone's paddle and announces it", async () => {
    const { ma, mb } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    const p1 = await game(mb.name, mb.token);
    await Promise.all([p0.next("welcome"), p1.next("welcome")]);
    p0.send({ t: "pair-req" });
    const { code, ttl } = await p0.next("pair");
    expect(ttl).toBe(120_000);
    const go = await SELF.fetch(`${ORIGIN}/paddle/${code}`, { redirect: "manual" });
    expect(go.status).toBe(302);
    expect(go.headers.get("Location")).toBe(`${ORIGIN}/paddle.html?c=${code}`);
    expect((await SELF.fetch(`${ORIGIN}/paddle/nope`, { redirect: "manual" })).status).toBe(404);

    const redeem = () => SELF.fetch(`${ORIGIN}/api/paddle/redeem`, { method: "POST", body: JSON.stringify({ code }) });
    const r1 = await redeem();
    expect(r1.status).toBe(200);
    const { token, seat, name } = (await r1.json()) as { token: string; seat: number; name: string };
    expect([seat, name]).toEqual([0, ma.name]);
    expect((await redeem()).status).toBe(404); // single use

    const phone = await game(ma.name, token);
    expect(await phone.next("welcome")).toMatchObject({ role: "phone", seat: 0 });
    expect((await p1.next("phones", 3000, (m) => m.phones[0])).phones).toEqual([true, false]);
    phone.send({ t: "pin", seq: 1, q: [0, 0, 0, 1], rate: [0, 90, 0] });
    const relay = await p0.next("paddle");
    expect(relay.pose.v[0]).toBeGreaterThan(0);
    // While the phone is live, the Mac's own input is ignored.
    p0.send({ t: "input", seq: 1, pose: tt.mouseToPose(0, 1, 1) });
    await sleep(150);
    const s = decode((await p1.next("snap")).s);
    expect(s.paddles[0].p[2]).toBeCloseTo(0, 6);
    phone.ws.close(1000, "bye");
    expect((await p0.next("phones", 3000, (m) => !m.phones[0])).phones).toEqual([false, false]);
  });

  it("refuses an expired code", async () => {
    const { ma, mb } = await startMatch();
    const p0 = await game(ma.name, ma.token);
    await game(mb.name, mb.token);
    await p0.next("welcome");
    p0.send({ t: "pair-req" });
    const { code } = await p0.next("pair");
    await runInDurableObject(stub(ma.name), (room) => {
      const codes = (room as unknown as { pairCodes: Map<string, { expires: number }> }).pairCodes;
      for (const v of codes.values()) v.expires = 0;
    });
    const r = await SELF.fetch(`${ORIGIN}/api/paddle/redeem`, { method: "POST", body: JSON.stringify({ code }) });
    expect(r.status).toBe(404);
  });
});

/** A scripted player over the real sockets: follows the ball, claims hits, misses some returns. */
function bot(sock: Awaited<ReturnType<typeof game>>, seat: 0 | 1, miss: number, rnd: () => number) {
  const f = tt.facing(seat);
  let seq = 0;
  let lastClaim = -100;
  let decided = "";
  let skip = false;
  const stats = { claims: 0, refused: 0 };
  sock.ws.addEventListener("message", (e: MessageEvent) => {
    const m = JSON.parse(e.data as string) as G;
    if (m.t === "hit-refused") stats.refused++;
    if (m.t !== "snap") return;
    const s = decode(m.s);
    const b = s.ball;
    const rest = -f * (tt.TABLE_HALF_L + tt.PADDLE_DEPTH);
    const clampY = Math.min(1.5, Math.max(0.8, b.p[1]));
    const clampZ = Math.min(1, Math.max(-1, b.p[2]));
    sock.send({ t: "input", seq: ++seq, pose: { p: [rest, clampY, clampZ], n: tt.faceNormal(seat, 0, tt.BASE_PITCH), v: [0, 0, 0] } });
    if (!b.live || m.tick - lastClaim < 10) return;
    const may = s.phase === "toss" ? s.rules.server === seat && b.v[1] < 0 : s.phase === "rally" && s.rules.lastHitter !== seat && b.p[0] * f <= 0 && b.v[0] * f < 0;
    const inBox = tt.inBox(seat, b.p, 0.1);
    if (!may || !inBox) return;
    if (s.phase === "rally") {
      const turn = `${s.phaseAt}:${stats.claims}`;
      if (turn !== decided) (decided = turn), (skip = rnd() < miss);
      if (skip) return;
    }
    lastClaim = m.tick;
    stats.claims++;
    sock.send({ t: "hit", c: { tick: m.tick, pose: { p: tt.clampToBox(seat, b.p), n: tt.faceNormal(seat, 0, tt.BASE_PITCH) }, vel: [3 * f, 0, 0] } });
  });
  return stats;
}

describe("a full match between two scripted bots (server only)", () => {
  it("plays to 11, won by 2, through real claims, and ends", async () => {
    const name = "botmatch0001";
    const tokens = ["botseat0-token-aaaaaaaa", "botseat1-token-bbbbbbbb"];
    const room = await getServerByName(env.Game, name);
    const res = await room.fetch(
      new Request(`${ORIGIN}/parties/game/${name}/internal/start`, {
        method: "POST",
        body: JSON.stringify({ game: "table-tennis", office: "NOOFFICE", seed: 1234, spectate: "spectate-ticket-cccccccc", speed: 8, seats: tokens.map((token, i) => ({ id: `bot${i}`, name: `Bot ${i}`, token })) }),
      }),
    );
    expect(res.ok).toBe(true);
    let r = 1;
    const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
    const socks = [await game(name, tokens[0]), await game(name, tokens[1])];
    const stats = [bot(socks[0], 0, 0.3, rnd), bot(socks[1], 1, 0.3, rnd)];
    const over = await socks[0].next("over", 100_000);
    const [a, b] = over.score;
    expect(over.reason).toBe("won");
    expect(Math.max(a, b)).toBeGreaterThanOrEqual(11);
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(2);
    expect(over.winner).toBe(a > b ? 0 : 1);
    // Real rallies: both bots hit, and the server took (nearly) every claim.
    expect(stats[0].claims + stats[1].claims).toBeGreaterThan(a + b);
    expect(stats[0].refused + stats[1].refused).toBeLessThanOrEqual(Math.ceil((stats[0].claims + stats[1].claims) * 0.05));
  }, 110_000);
});
