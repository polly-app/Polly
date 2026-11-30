// The runtime under the rooms (spec aws-move): version-checked commits and their retries, wakes
// that run once, `closing` before a dropped socket, the 32 KB frame cap, big frames only for the
// meeting's host, and the per-IP office counter.

import { describe, expect, it } from "vitest";
import { CLOSE, makeCode, PROTOCOL_VERSION } from "@polly/net";
import { WebSocket as NodeSocket } from "ws";
import { MemoryStore } from "../src/local/store";
import { DELETED, FRAME_MAX, type Ports, roomPk } from "../src/ports";
import { inRoom, RoomBusy, TRIES, woke } from "../src/runtime/runtime";
import { OfficeRoom } from "../src/officeRoom";
import { BASE, ORIGIN, ports, SELF } from "./harness";
import { open, sleep } from "./sock";

const office = async (): Promise<string> => ((await (await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST" })).json()) as { code: string }).code;

const look = { avatar: "Casual_Male_01", tint: 0 };
type Msg = { t: string } & Record<string, unknown>;
async function joined(code: string, name: string) {
  const s = await open<Msg>(`/parties/office/${code}`);
  s.send({ t: "hello", v: PROTOCOL_VERSION, name, look });
  const w = (await s.next("welcome")) as Msg;
  return { s, id: w.selfId as string, resume: w.resume as string };
}

describe("commits", () => {
  it("runs a conflicting run again, so both changes land", async () => {
    const code = await office();
    let runs = 0;
    const put = (key: string) =>
      inRoom(ports, "office", code, async (room) => {
        runs++;
        await sleep(30); // both load before either commits
        await room.ctx.storage.put(key, true);
      });
    await Promise.all([put("one"), put("two")]);
    expect(runs).toBe(3);
    const keys = await inRoom(ports, "office", code, async (room) => [...(await room.ctx.storage.list()).keys()]);
    expect(keys).toEqual(expect.arrayContaining(["one", "two"]));
  });

  it("gives up after five conflicts, and the sender hears busy", async () => {
    const store = new MemoryStore();
    const busy: Ports = { ...ports, store: Object.assign(Object.create(store), { commit: async () => "conflict" as const, check: async () => false }) };
    let runs = 0;
    await expect(
      inRoom(busy, "office", makeCode(), async (room) => {
        runs++;
        await room.ctx.storage.put("x", 1);
      }),
    ).rejects.toBeInstanceOf(RoomBusy);
    expect(runs).toBe(TRIES);
  });

  it("answers again when the room changed under a run that only answers", async () => {
    const code = await office();
    const a = await joined(code, "Ada");
    let runs = 0;
    const slow = inRoom(ports, "office", code, async (room) => {
      runs++;
      if (runs === 1) await sleep(40);
      room.getConnections()[0]?.send(JSON.stringify({ t: "note", runs }));
      return runs;
    });
    await sleep(10);
    // A change lands while the first run waits: its answer was made from a stale copy.
    await inRoom(ports, "office", code, (room) => room.ctx.storage.put("changed", 1));
    expect(await slow).toBe(2);
    expect(((await a.s.next("note")) as Msg).runs).toBe(2);
    a.s.ws.close();
  });

  it("writes a socket's movement without the room's version, newer seq only", async () => {
    const store = new MemoryStore();
    const pk = roomPk("office", makeCode());
    await store.commit(pk, { version: 0, conns: new Map([["c1", { put: { state: { joined: true }, pinged: 0, lim: null, pending: null } }]]), kv: new Map() });
    const move = (seq: number) => store.commit(pk, { version: null, conns: new Map([["c1", { set: { s: { seq } }, unset: [] }]]), kv: new Map(), seq });
    expect(await move(2)).toBe("ok");
    expect(await move(1)).toBe("conflict");
    expect(await store.commit(pk, { version: 1, conns: new Map(), kv: new Map([["k", DELETED]]) })).toBe("ok");
    expect(await move(3)).toBe("ok");
    expect((await store.load(pk)).conns[0].state).toEqual({ joined: true, s: { seq: 3 } });
    expect(await store.commit(pk, { version: null, conns: new Map([["gone", { set: { last: 1 }, unset: [] }]]), kv: new Map() })).toBe("gone");
  });
});

describe("wakes", () => {
  it("runs an alarm once, however often its wake comes, and ignores a stale one", async () => {
    const code = await office();
    const quiet: Ports = { ...ports, waker: { at: async () => {} } };
    const at = Date.now() - 1;
    await inRoom(quiet, "office", code, (room) => room.ctx.storage.setAlarm(at));
    let calls = 0;
    const orig = OfficeRoom.prototype.onAlarm;
    OfficeRoom.prototype.onAlarm = async function (this: OfficeRoom) {
      calls++;
      return orig.call(this);
    };
    try {
      await woke(quiet, { kind: "office", name: code, what: "alarm", at });
      await woke(quiet, { kind: "office", name: code, what: "alarm", at });
      // A wake for a time the room never set does nothing.
      await woke(quiet, { kind: "office", name: code, what: "alarm", at: at - 5000 });
      await woke(quiet, { kind: "office", name: code, what: "game", at });
    } finally {
      OfficeRoom.prototype.onAlarm = orig;
    }
    expect(calls).toBe(1);
  });

  it("waits again for a wake that came early", async () => {
    const queued: number[] = [];
    const early: Ports = { ...ports, waker: { at: async (w) => void queued.push(w.at) } };
    const at = Date.now() + 10_000;
    await woke(early, { kind: "office", name: makeCode(), what: "alarm", at });
    expect(queued).toEqual([at]);
  });
});

describe("sockets", () => {
  it("says why before it closes: closing with the code, then the close", async () => {
    const ws = new NodeSocket(`${BASE.replace("http", "ws")}/parties/office/${makeCode()}`);
    const got: string[] = [];
    ws.on("message", (d) => got.push(d.toString()));
    const closed = await new Promise<number>((resolve) => ws.on("close", (c) => resolve(c)));
    expect(got.map((d) => JSON.parse(d).t)).toEqual(["error", "closing"]);
    expect(JSON.parse(got[1]).code).toBe(CLOSE.noOffice);
    expect(closed).toBe(1000);
  });

  it("drops a frame over 32 KB from a page", async () => {
    const code = await office();
    const a = await joined(code, "Ada");
    a.s.ws.raw("x".repeat(FRAME_MAX + 10));
    expect((await a.s.closed).code).toBe(1009);
  });

  it("gives a big-frame upload only to the meeting's host", async () => {
    const code = await office();
    const a = await joined(code, "Ada");
    const ask = (resume: string, size = 100_000) => SELF.fetch(`${ORIGIN}/api/frames`, { method: "POST", body: JSON.stringify({ code, resume, size }) });
    expect((await ask(a.resume)).status).toBe(403);
    a.s.send({ t: "meeting-start", title: "Plan", invited: [] });
    await a.s.next("meeting");
    expect((await ask(a.resume)).status).toBe(200);
    expect((await ask(a.resume, 300 * 1024)).status).toBe(400);
    expect((await ask("0".repeat(32))).status).toBe(403);
  });
});

describe("office counter", () => {
  it("allows 20 offices an hour per address", async () => {
    const ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const make = () => SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST", headers: { "X-Forwarded-For": `${ip}, 130.176.0.1` } });
    for (let i = 0; i < 20; i++) expect((await make()).status).toBe(200);
    expect((await make()).status).toBe(429);
    // Another address is counted on its own.
    expect((await SELF.fetch(`${ORIGIN}/api/offices`, { method: "POST", headers: { "X-Forwarded-For": "10.1.1.1" } })).status).toBe(200);
  });
});
