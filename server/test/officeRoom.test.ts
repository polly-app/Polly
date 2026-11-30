import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "./harness";
import type { TestSocket } from "./harness";
import { describe, expect, it } from "vitest";
import { CLOSE, formatCode, makeCode, MAX_PEOPLE, NEW_LINKS_PER_HOUR, OWNER_KEY, PROTOCOL_VERSION, type PeerState, type ServerMessage } from "@polly/net";

const ORIGIN = "https://polly.test";
const worker = () => SELF;

type Client = {
  ws: TestSocket;
  inbox: ServerMessage[];
  next<T extends ServerMessage["t"]>(t: T, ms?: number): Promise<Extract<ServerMessage, { t: T }>>;
  closed: Promise<{ code: number; reason: string }>;
  send(m: unknown): void;
};

async function makeOffice(): Promise<string> {
  const res = await worker().fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { code: string; link: string };
  return body.code;
}

async function connect(code: string, origin?: string): Promise<Client> {
  const res = await worker().fetch(`${ORIGIN}/parties/office/${code}`, { headers: { Upgrade: "websocket", ...(origin ? { Origin: origin } : {}) } });
  const ws = res.webSocket;
  if (!ws) throw new Error(`no socket (${res.status})`);
  ws.accept();
  const inbox: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.addEventListener("message", (e: MessageEvent) => {
    if (typeof e.data === "string" && e.data !== "pong") inbox.push(JSON.parse(e.data) as ServerMessage);
    waiters.splice(0).forEach((w) => w());
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.addEventListener("close", (e: CloseEvent) => resolve({ code: e.code, reason: e.reason })));
  return {
    ws,
    inbox,
    closed,
    send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)),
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
}

const hello = (name: string, resume?: string) => ({ t: "hello", v: PROTOCOL_VERSION, name, look: { avatar: "Business_Male_02" }, ...(resume ? { resume } : {}) });
const state = (seq: number, x = 1): PeerState => ({ p: [x, 0, 2], yaw: 0, anim: "walk", spd: 1.4, air: 0, sp: { k: "island" }, seq });

async function join(code: string, name: string, owner?: string) {
  const c = await connect(code);
  c.send({ ...hello(name), ...(owner ? { owner } : {}) });
  const welcome = await c.next("welcome");
  return { c, welcome };
}

async function makeOwned(): Promise<{ code: string; ownerKey: string }> {
  const res = await worker().fetch(`${ORIGIN}/api/offices`, { method: "POST" });
  return (await res.json()) as { code: string; ownerKey: string };
}

describe("routes", () => {
  it("makes an office and redirects its join link", async () => {
    const res = await worker().fetch(`${ORIGIN}/api/offices`, { method: "POST" });
    const { code, link } = (await res.json()) as { code: string; link: string };
    expect(link).toBe(`${ORIGIN}/join/${formatCode(code)}`);
    const go = await worker().fetch(link, { redirect: "manual" });
    expect(go.status).toBe(302);
    expect(go.headers.get("Location")).toBe(`${ORIGIN}/office.html?join=${code}`);
    expect((await worker().fetch(`${ORIGIN}/join/nope`, { redirect: "manual" })).status).toBe(404);
  });

  it("only takes POST for offices", async () => {
    expect((await worker().fetch(`${ORIGIN}/api/offices`)).status).toBe(405);
  });

  it("refuses other web pages and allows the app, itself and localhost", async () => {
    const opts = (o: string) => ({ method: "POST", headers: { Origin: o } });
    expect((await worker().fetch(`${ORIGIN}/api/offices`, opts("https://evil.example"))).status).toBe(403);
    for (const ok of ["polly://app", ORIGIN, "http://localhost:5173"]) {
      const res = await worker().fetch(`${ORIGIN}/api/offices`, opts(ok));
      expect(res.status).toBe(200);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ok);
    }
  });

  it("keeps outside HTTP away from rooms and non-canonical names away from sockets", async () => {
    const code = await makeOffice();
    expect((await worker().fetch(`${ORIGIN}/parties/office/${code}/create`, { method: "POST" })).status).toBe(404);
    const res = await worker().fetch(`${ORIGIN}/parties/office/${formatCode(code).toLowerCase()}`, { headers: { Upgrade: "websocket" } });
    expect(res.status).toBe(404);
  });
});

describe("office room", () => {
  it("refuses an office that was never made", async () => {
    const c = await connect(makeCode());
    expect(await c.next("error")).toEqual({ t: "error", code: "no-office" });
    expect((await c.closed).code).toBe(CLOSE.noOffice);
  });

  it("welcomes with a snapshot, tells the others, batches states, and says who left", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    expect(a.welcome.peers).toEqual([]);
    a.c.send({ t: "state", s: state(1) });

    const b = await join(code, "Bo");
    const joined = await a.c.next("joined");
    expect(joined.peer).toMatchObject({ id: b.welcome.selfId, name: "Bo" });
    // Ada's state may or may not have reached her row before Bo joined; her row is there either way.
    expect(b.welcome.peers.map((p) => p.name)).toEqual(["Ada"]);

    b.c.send({ t: "state", s: state(1, 5) });
    b.c.send({ t: "state", s: state(2, 6) });
    // Each state goes out at once as a one-entry batch, never back to its sender.
    let mine: [string, PeerState][] = [];
    while (!mine.some(([, s]) => s.seq === 2)) {
      const batch = await a.c.next("batch");
      expect(batch.states.length).toBe(1);
      mine = batch.states.filter(([id]) => id === b.welcome.selfId);
    }
    expect(mine).toEqual([[b.welcome.selfId, state(2, 6)]]);

    b.c.ws.close(1000, "bye");
    expect(await a.c.next("left")).toEqual({ t: "left", id: b.welcome.selfId });
  });

  it("ignores older states", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    b.c.send({ t: "state", s: state(5, 1) });
    expect((await a.c.next("batch")).states[0][1].seq).toBe(5);
    b.c.send({ t: "state", s: state(4, 9) });
    b.c.send({ t: "state", s: state(6, 2) });
    const batch = await a.c.next("batch");
    expect(batch.states[0][1]).toEqual(state(6, 2));
  });

  it(`holds at most ${MAX_PEOPLE} people`, async () => {
    const code = await makeOffice();
    for (let i = 0; i < MAX_PEOPLE; i++) await join(code, `P${i}`);
    const late = await connect(code);
    late.send(hello("Late"));
    expect(await late.next("error")).toEqual({ t: "error", code: "full" });
    expect((await late.closed).code).toBe(CLOSE.full);
  });

  it("resumes the same person on reconnect without a leave", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    await a.c.next("joined");

    const again = await connect(code);
    again.send(hello("Bo", b.welcome.resume));
    const w = await again.next("welcome");
    expect(w.selfId).toBe(b.welcome.selfId);
    expect(w.resume).not.toBe(b.welcome.resume);
    expect((await b.c.closed).code).toBe(CLOSE.replaced);
    await a.c.next("joined"); // the upsert
    await new Promise((r) => setTimeout(r, 150));
    expect(a.c.inbox.filter((m) => m.t === "left")).toEqual([]);
  });

  it("gives a browser coming back with its key the id it had, but never a live person's", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const key = "k".repeat(32);
    const b = await connect(code);
    b.send({ ...hello("Bo"), key });
    const w1 = await b.next("welcome");
    await a.c.next("joined");
    // A second tab with the same key while the first is live: a new id.
    const twin = await connect(code);
    twin.send({ ...hello("Bo"), key });
    const tw = await twin.next("welcome");
    expect(tw.selfId).not.toBe(w1.selfId);
    twin.ws.close();
    // The tab closes for good, then the link is opened again: the same id.
    b.ws.close();
    await a.c.next("left");
    const back = await connect(code);
    back.send({ ...hello("Bo"), key });
    const w2 = await back.next("welcome");
    expect(w2.selfId).toBe(w1.selfId);
  });

  it("refuses another protocol version and a first message that is not hello", async () => {
    const code = await makeOffice();
    const c = await connect(code);
    c.send({ ...hello("Ada"), v: PROTOCOL_VERSION + 1 });
    expect(await c.next("error")).toEqual({ t: "error", code: "bad-version" });
    const d = await connect(code);
    d.send({ t: "state", s: state(1) });
    expect(await d.next("error")).toEqual({ t: "error", code: "bad-hello" });
    expect((await d.closed).code).toBe(CLOSE.badHello);
  });

  it("closes a socket that keeps sending oversize messages", async () => {
    const code = await makeOffice();
    const { c } = await join(code, "Ada");
    for (let i = 0; i < 3; i++) c.send("x".repeat(3000));
    expect(await c.next("error")).toEqual({ t: "error", code: "too-big" });
    expect((await c.closed).code).toBe(CLOSE.tooBig);
  });

  it("drops a socket that never says hello, and a silent person, on the alarm", async () => {
    const code = await makeOffice();
    const a = await join(code, "Ada");
    const b = await join(code, "Bo");
    const mute = await connect(code);
    await a.c.next("joined");

    const stub = env.Office.get(env.Office.idFromName(code));
    await runInDurableObject(stub, async (room) => {
      for (const conn of room.getConnections<Record<string, unknown>>()) {
        const st = conn.state as Record<string, unknown> | null;
        if (!st) continue;
        if (st.joined === false) conn.setState({ ...st, at: 0 });
        else if (st.id === b.welcome.selfId) conn.setState({ ...st, last: 0 });
      }
    });
    await runDurableObjectAlarm(stub);
    expect((await mute.closed).code).toBe(CLOSE.helloTimeout);
    expect(await a.c.next("left")).toEqual({ t: "left", id: b.welcome.selfId });
    expect((await b.c.closed).code).toBe(CLOSE.silent);
  });
});

describe("office owner", () => {
  it("hands the maker an owner key and tags the owner for everyone, not a guest with a wrong key", async () => {
    const { code, ownerKey } = await makeOwned();
    expect(ownerKey).toMatch(OWNER_KEY);
    const host = await join(code, "Adithya", ownerKey);
    expect(host.welcome.owner).toBe(true);
    const guest = await join(code, "Adithya", "0".repeat(32));
    expect(guest.welcome.owner).toBeUndefined();
    expect(guest.welcome.peers).toEqual([expect.objectContaining({ id: host.welcome.selfId, owner: true })]);
    const joined = await host.c.next("joined");
    expect(joined.peer.id).toBe(guest.welcome.selfId);
    expect(joined.peer.owner).toBeUndefined();
  });

  it("lets only the owner remove a person, never the owner", async () => {
    const { code, ownerKey } = await makeOwned();
    const host = await join(code, "Host", ownerKey);
    const a = await join(code, "A");
    const b = await join(code, "B");
    // A guest can't remove anyone, nor anyone the owner.
    a.c.send({ t: "remove", id: b.welcome.selfId });
    a.c.send({ t: "remove", id: host.welcome.selfId });
    host.c.send({ t: "remove", id: a.welcome.selfId });
    expect(await a.c.next("error")).toEqual({ t: "error", code: "removed" });
    expect((await a.c.closed).code).toBe(CLOSE.removed);
    expect(await b.c.next("left")).toEqual({ t: "left", id: a.welcome.selfId });
    expect(b.c.inbox.some((m) => m.t === "error")).toBe(false);
    expect(host.c.inbox.some((m) => m.t === "error")).toBe(false);
  });

  it("moves everyone present to a new link and closes the old one for good", async () => {
    const { code, ownerKey } = await makeOwned();
    const host = await join(code, "Host", ownerKey);
    const guest = await join(code, "Guest");
    guest.c.send({ t: "new-link" }); // not the owner: nothing happens
    host.c.send({ t: "new-link" });
    const [m1, m2] = [await host.c.next("moved"), await guest.c.next("moved")];
    expect(m1.code).toBe(m2.code);
    expect(m1.code).not.toBe(code);
    expect((await host.c.closed).code).toBe(CLOSE.moved);
    expect((await guest.c.closed).code).toBe(CLOSE.moved);

    // The old link is dead, even with the owner key.
    const late = await connect(code);
    expect(await late.next("error")).toEqual({ t: "error", code: "moved" });
    expect((await late.closed).code).toBe(CLOSE.moved);

    // The new office keeps the same owner.
    const back = await join(m1.code, "Host", ownerKey);
    expect(back.welcome.owner).toBe(true);
    const again = await join(m1.code, "Guest");
    expect(again.welcome.owner).toBeUndefined();
  });

  it(`makes at most ${NEW_LINKS_PER_HOUR} new links an hour, counted across moves`, async () => {
    const made = await makeOwned();
    const ownerKey = made.ownerKey;
    let code = made.code;
    for (let i = 0; i < NEW_LINKS_PER_HOUR; i++) {
      const host = await join(code, "Host", ownerKey);
      host.c.send({ t: "new-link" });
      code = (await host.c.next("moved")).code;
    }
    const host = await join(code, "Host", ownerKey);
    host.c.send({ t: "new-link" });
    expect(await host.c.next("error")).toEqual({ t: "error", code: "link-limit" });
  });

  it("gives an office made without an owner nobody to own it", async () => {
    const code = makeCode();
    const stub = env.Office.get(env.Office.idFromName(code));
    await runInDurableObject(stub, async (room) => {
      await room.ctx.storage.put("created", true);
    });
    const a = await join(code, "A", "f".repeat(32));
    expect(a.welcome.owner).toBeUndefined();
    a.c.send({ t: "new-link" });
    const b = await join(code, "B");
    a.c.send({ t: "remove", id: b.welcome.selfId });
    await new Promise((r) => setTimeout(r, 200));
    expect(b.c.inbox.some((m) => m.t === "error" || m.t === "moved")).toBe(false);
  });
});
