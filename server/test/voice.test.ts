// Voice and boardroom: tickets, the LiveKit token route, the screen-share lock.
// Fake keys come from the test harness; nothing here calls LiveKit.
import { env, runInDurableObject, SELF } from "./harness";
import type { TestSocket } from "./harness";
import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type PeerState, type ServerMessage, type Space } from "@polly/net";
import { Tickets } from "../src/voice";
import { Run } from "../src/runtime/room";

const ORIGIN = "https://polly.test";
const BOARD: Space = { k: "building", id: "hq", level: 27 };

type Client = { ws: TestSocket; next<T extends ServerMessage["t"]>(t: T, ms?: number): Promise<Extract<ServerMessage, { t: T }>>; send(m: unknown): void; inbox: ServerMessage[] };

async function makeOffice(): Promise<string> {
  const res = await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  return ((await res.json()) as { code: string }).code;
}

async function join(code: string, name: string): Promise<{ c: Client; id: string }> {
  const res = await SELF.fetch(`${ORIGIN}/parties/office/${code}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket!;
  ws.accept();
  const inbox: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener("message", (e: MessageEvent) => {
    if (typeof e.data === "string" && e.data !== "pong") inbox.push(JSON.parse(e.data) as ServerMessage);
    waiters.splice(0).forEach((w) => w());
  });
  const c: Client = {
    ws,
    inbox,
    send: (m) => ws.send(JSON.stringify(m)),
    next(t, ms = 2000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for ${t}`)), ms);
        const check = () => {
          const i = inbox.findIndex((m) => m.t === t);
          if (i >= 0) {
            clearTimeout(timer);
            resolve(inbox.splice(i, 1)[0] as never);
          } else waiters.push(check);
        };
        check();
      });
    },
  };
  c.send({ t: "hello", v: PROTOCOL_VERSION, name, look: { avatar: "Business_Male_02" } });
  const welcome = await c.next("welcome");
  return { c, id: welcome.selfId };
}

const at = (seq: number, sp: Space): PeerState => ({ p: [1, 0, 2], yaw: 0, anim: "idle", spd: 0, air: 0, sp, seq });
const token = (body: unknown) => SELF.fetch(`${ORIGIN}/livekit/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ticketFor = async (c: Client) => {
  c.send({ t: "lk-ticket" });
  return (await c.next("lk-ticket")).ticket;
};

describe("tickets", () => {
  it("are single use and expire after 60 s", async () => {
    const run = new Run("office", "TEST", { meta: { version: 0, alarm: null, gameAt: null }, conns: [], kv: new Map() }, { createOffice: async () => false, log: () => {} });
    const t = new Tickets(run.storage);
    const a = await t.issue("conn-a", 0);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(await t.redeem(a, 1000)).toBe("conn-a");
    expect(await t.redeem(a, 1000)).toBeNull();
    const b = await t.issue("conn-b", 0);
    expect(await t.redeem(b, 60_000)).toBeNull();
    const c = await t.issue("conn-c", 0);
    await t.drop("conn-c");
    expect(await t.redeem(c, 1)).toBeNull();
  });
});

describe("/livekit/token", () => {
  it("gives a token for the office room and the person's id to someone connected", async () => {
    const code = await makeOffice();
    const { c, id } = await join(code, "Ada");
    const res = await token({ code, ticket: await ticketFor(c) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string; token: string };
    // The harness's fake keys, never the real ones in .dev.vars.
    expect(body.url).toBe("wss://polly-test.livekit.invalid");
    const claims = await new TokenVerifier(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!).verify(body.token);
    expect(claims.sub).toBe(id);
    expect(claims.name).toBe("Ada");
    expect(claims.video).toMatchObject({ roomJoin: true, room: code, canSubscribe: true, canPublish: true });
    expect(claims.video?.canPublishSources).toEqual(["microphone", "camera", "screen_share", "screen_share_audio"]);
    // About ten minutes.
    expect(claims.exp! - claims.nbf!).toBe(600);
  });

  it("refuses without a live ticket: made up, used twice, wrong office, or the person left", async () => {
    const code = await makeOffice();
    const { c } = await join(code, "Ada");
    expect((await token({ code, ticket: "0".repeat(32) })).status).toBe(403);
    const t = await ticketFor(c);
    expect((await token({ code, ticket: t })).status).toBe(200);
    expect((await token({ code, ticket: t })).status).toBe(403);
    const other = await makeOffice();
    expect((await token({ code: other, ticket: await ticketFor(c) })).status).toBe(403);
    const gone = await ticketFor(c);
    c.ws.close(1000, "bye");
    await new Promise((r) => setTimeout(r, 50));
    expect((await token({ code, ticket: gone })).status).toBe(403);
  });

  it("refuses bad requests and GET", async () => {
    const code = await makeOffice();
    expect((await token({ code })).status).toBe(400);
    expect((await token({ code: code.toLowerCase(), ticket: "a".repeat(32) })).status).toBe(400);
    expect((await token({ code, ticket: "nope" })).status).toBe(400);
    expect((await SELF.fetch(`${ORIGIN}/livekit/token`)).status).toBe(405);
    expect((await SELF.fetch(`${ORIGIN}/livekit/token`, { method: "POST", headers: { Origin: "https://evil.example" } })).status).toBe(403);
  });
});

describe("screen-share lock", () => {
  it("one holder at a time, only from the boardroom floor, told to everyone and to newcomers", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    // Off the boardroom's floor: refused (answered with the current holder, none).
    a.c.send({ t: "screen-claim" });
    expect(await a.c.next("screen")).toEqual({ t: "screen", holder: null });

    a.c.send({ t: "state", s: at(1, BOARD) });
    b.c.send({ t: "state", s: at(1, BOARD) });
    await a.c.next("batch");
    a.c.send({ t: "screen-claim" });
    expect(await a.c.next("screen")).toEqual({ t: "screen", holder: a.id });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: a.id });

    // A second claim is told who is sharing; the lock does not move.
    b.c.send({ t: "screen-claim" });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: a.id });
    // Releasing someone else's share does nothing.
    b.c.send({ t: "screen-release" });

    const late = await join(code, "Cy");
    expect(await late.c.next("screen")).toEqual({ t: "screen", holder: a.id });

    a.c.send({ t: "screen-release" });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: null });
  });

  it("lets go when the holder leaves the boardroom floor or disconnects", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    a.c.send({ t: "state", s: at(1, BOARD) });
    await b.c.next("batch");
    a.c.send({ t: "screen-claim" });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: a.id });
    a.c.send({ t: "state", s: at(2, { k: "building", id: "hq", level: 3 }) });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: null });

    a.c.send({ t: "state", s: at(3, BOARD) });
    await b.c.next("batch");
    a.c.send({ t: "screen-claim" });
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: a.id });
    a.c.ws.close(1000, "bye");
    expect(await b.c.next("screen")).toEqual({ t: "screen", holder: null });
  });

  it("keeps the holder in storage", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    a.c.send({ t: "state", s: at(1, BOARD) });
    await new Promise((r) => setTimeout(r, 150));
    a.c.send({ t: "screen-claim" });
    await a.c.next("screen");
    const stub = env.Office.get(env.Office.idFromName(code));
    const stored = await runInDurableObject(stub, (_o, state) => state.storage.get<string>("screen"));
    expect(stored).toBe(a.id);
  });
});
