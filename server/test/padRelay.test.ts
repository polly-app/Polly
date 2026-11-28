// The solo pad relay (padRelay.ts): the host claims it with a key, pad codes work once, pads pair,
// see the host's views and events, and their throws reach the host; the host away, pads wait.
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeCode } from "@polly/net";
import { open, ORIGIN, sleep, type Sock } from "./sock";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMsg = { t: any; [k: string]: any };
const sock = (id: string) => open<AnyMsg>(`/parties/pad-relay/${id}`);
const KEY = "a".repeat(32);

async function host(id: string, key = KEY, name = "Ada"): Promise<Sock<AnyMsg>> {
  const h = await sock(id);
  h.send({ t: "r-hello", key, name });
  await h.next("r-ok");
  return h;
}

async function pair(h: Sock<AnyMsg>, id: string) {
  h.send({ t: "g-pad-code" });
  const code = (await h.next("g-pad-code")).code as string;
  expect(code.startsWith(`${id}.`)).toBe(true);
  const pad = await sock(id);
  pad.send({ t: "pad-hello", secret: code.split(".")[1] });
  const ok = await pad.next("pad-ok");
  return { pad, code, token: ok.token as string, name: ok.name as string };
}

const VIEW = { t: "pad-view", mode: "bowling", line: "Frame 1 of 10", myTurn: true, ownerHere: true, d: { k: "bowling", standing: 1023, frame: 0, frames: 10, ball: 1, me: 0, turn: 0, players: [{ name: "Ada", total: 0 }], marks: [], totals: [], done: false } };

describe("pad relay", () => {
  it("pairs a pad with the host, relays views, events and input", async () => {
    const id = makeCode();
    const h = await host(id);
    expect((await h.next("r-pads")).n).toBe(0);
    const { pad, code, name } = await pair(h, id);
    expect(name).toBe("Ada");
    expect((await pad.next("pad-view")).ownerHere).toBe(true);
    expect((await h.next("r-pads", 3000, (m) => m.n === 1)).n).toBe(1);

    // The code works once.
    const again = await sock(id);
    again.send({ t: "pad-hello", secret: code.split(".")[1] });
    expect((await again.next("pad-bye")).why).toBe("used");

    // The host's view and events reach the pad.
    h.send({ t: "r-view", v: VIEW });
    const v = await pad.next("pad-view", 3000, (m) => m.mode === "bowling");
    expect(v.d.k).toBe("bowling");
    const ev = { k: "roll", seat: 0, input: { stand: 0, aim: 0, speed: 8, curve: 0 }, seed: 5, standingBefore: 1023, downMask: 1023, standingAfter: 0, callout: "Strike", reset: "full", next: 0, frame: 0, ball: 1 };
    h.send({ t: "r-event", st: "bowling", ev });
    expect((await pad.next("pad-event")).ev.k).toBe("roll");

    // The pad's throw and aim reach the host; anything else does not.
    pad.send({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 0.1, aim: 0, speed: 8, curve: 0.2 } } });
    const inp = await h.next("r-input");
    expect(inp.m).toEqual({ t: "g-act", st: "bowling", a: { k: "throw", input: { stand: 0.1, aim: 0, speed: 8, curve: 0.2 } } });
    pad.send({ t: "g-join", st: "bowling" });
    pad.send({ t: "r-view", v: VIEW });
    expect(await h.collect("r-input", 300)).toEqual([]);
  });

  it("keeps the relay for its first key, and pads wait while the host is away", async () => {
    const id = makeCode();
    const h = await host(id);
    const { pad, token } = await pair(h, id);
    h.send({ t: "r-view", v: VIEW });
    await pad.next("pad-view", 3000, (m) => m.mode === "bowling");

    // Another key is refused.
    const other = await sock(id);
    other.send({ t: "r-hello", key: "b".repeat(32), name: "Eve" });
    expect((await other.next("r-bye")).why).toBe("taken");

    // The host goes: the pad keeps its game, waiting for the Mac.
    h.ws.close();
    const w = await pad.next("pad-view", 3000, (m) => m.ownerHere === false);
    expect(w.mode).toBe("bowling");
    expect(w.myTurn).toBe(false);

    // The host comes back with the key and hears about the pad.
    const back = await host(id);
    expect((await back.next("r-pads")).n).toBe(1);

    // The pad reconnects with its token.
    pad.ws.close();
    await sleep(50);
    const again = await sock(id);
    again.send({ t: "pad-resume", token });
    expect((await again.next("pad-ok")).token).toBe(token);
    const stale = await sock(id);
    stale.send({ t: "pad-resume", token: "c".repeat(32) });
    expect((await stale.next("pad-bye")).why).toBe("expired");
  });

  it("GET /pad/solo/<code> sends the phone to the pad page; a bad link is 404", async () => {
    const good = `${makeCode()}.${"a".repeat(32)}`;
    const res = await SELF.fetch(`${ORIGIN}/pad/solo/${good}`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(`${ORIGIN}/pad.html?s=${good}`);
    expect((await SELF.fetch(`${ORIGIN}/pad/solo/nope.${"a".repeat(32)}`, { redirect: "manual" })).status).toBe(404);
    const bad = await SELF.fetch(`${ORIGIN}/parties/pad-relay/not-a-code`, { headers: { Upgrade: "websocket" } });
    expect(bad.status).toBe(404);
  });
});
