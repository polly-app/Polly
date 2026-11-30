// Smoke test for a deployed stage: `pnpm smoke https://<distribution>.cloudfront.net`.
// Prints what passed and failed, never a secret or a token. It makes a few throwaway offices and
// one share link (removed again) on that stage.

import { WebSocket } from "ws";
import { PROTOCOL_VERSION } from "@polly/net";

const site = (process.argv[2] ?? "").replace(/\/$/, "");
if (!/^https:\/\//.test(site)) {
  console.error("usage: pnpm smoke https://<site>");
  process.exit(2);
}
const wsBase = site.replace(/^https/, "wss");
const look = { avatar: "Casual_Male_01", tint: 0 };
let failed = 0;
const ok = (name: string, pass: boolean, note = "") => {
  if (!pass) failed++;
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${note ? `  (${note})` : ""}`);
};

type Msg = { t: string } & Record<string, unknown>;
type Sock = { ws: WebSocket; inbox: Msg[]; next(t: string, where?: (m: Msg) => boolean, ms?: number): Promise<Msg>; closed: Promise<number>; send(m: unknown): void };

function open(path: string, origin?: string): Promise<Sock> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}${path}`, origin ? { headers: { Origin: origin } } : {});
    const inbox: Msg[] = [];
    const waiters: (() => void)[] = [];
    let closing: number | null = null;
    let chain = Promise.resolve();
    ws.on("message", (raw) => {
      const text = raw.toString();
      chain = chain.then(async () => {
        if (text === "pong") return;
        const m = JSON.parse(text) as Msg;
        if (m.t === "closing") return void (closing = m.code as number);
        inbox.push(m.t === "frame-ref" ? (JSON.parse(await (await fetch(m.url as string)).text()) as Msg) : m);
        waiters.splice(0).forEach((w) => w());
      });
    });
    const closed = new Promise<number>((r) => ws.on("close", (c) => void chain.then(() => r(closing ?? c))));
    ws.on("error", (e) => reject(e));
    ws.on("unexpected-response", (_q, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.on("open", () =>
      resolve({
        ws,
        inbox,
        closed,
        send: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)),
        next: (t, where = () => true, ms = 8000) =>
          new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`no ${t} in ${ms} ms`)), ms);
            const check = () => {
              const i = inbox.findIndex((m) => m.t === t && where(m));
              if (i >= 0) {
                clearTimeout(timer);
                res(inbox.splice(i, 1)[0]);
              } else waiters.push(check);
            };
            check();
          }),
      }),
    );
  });
}

async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (e) {
    ok(name, false, String((e as Error).message ?? e));
  }
}

const newOffice = async () => (await (await fetch(`${site}/api/offices`, { method: "POST" })).json()) as { code: string; link: string; ownerKey: string };
const hello = async (code: string, name: string, origin?: string) => {
  const s = await open(`/parties/office/${code}`, origin);
  s.send({ t: "hello", v: PROTOCOL_VERSION, name, look });
  const w = await s.next("welcome");
  return { s, id: w.selfId as string, resume: w.resume as string };
};

await step("pages", async () => {
  const office = await fetch(`${site}/office.html`);
  ok("office.html from S3", office.status === 200);
  const pad = await fetch(`${site}/pad.html`);
  ok("pad.html from S3", pad.status === 200);
  const join = await fetch(`${site}/join/7k3m-q9tx-0a1b-2c3d`, { redirect: "manual" });
  ok("/join redirect (CloudFront Function)", join.status === 302 && join.headers.get("location") === `${site}/office.html?join=7K3MQ9TX0A1B2C3D`, `${join.status}`);
  const bad = await fetch(`${site}/pad/nope.${"a".repeat(32)}`, { redirect: "manual" });
  ok("/pad refuses a bad link", bad.status === 404, `${bad.status}`);
});

let code = "";
await step("office", async () => {
  const made = await newOffice();
  code = made.code;
  ok("POST /api/offices", /^[0-9A-Z]{16}$/.test(made.code) && made.link.startsWith(`${site}/join/`));
  const a = await hello(code, "Ada");
  ok("socket through CloudFront: welcome", true);
  const b = await hello(code, "Bo", "polly://app");
  ok("the Mac app's origin is let in", true);
  await a.s.next("joined");
  b.s.send({ t: "state", s: { seq: 1, p: [1, 0, 2], yaw: 0, anim: "idle", spd: 0, air: 0, sp: { k: "building", id: "hq", level: 1 } } });
  const batch = await a.s.next("batch");
  ok("movement reaches the other person", (batch.states as [string, { seq: number }][])[0]?.[0] === b.id);
  b.s.send("ping");
  await new Promise((r) => setTimeout(r, 800));
  ok("ping answered", true);
  b.s.ws.close();
  const left = await a.s.next("left");
  ok("a closed socket says left", left.id === b.id);

  a.s.send({ t: "lk-ticket" });
  const ticket = (await a.s.next("lk-ticket")).ticket as string;
  const tok = await fetch(`${site}/livekit/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, ticket }) });
  const tbody = (await tok.json()) as { url?: string; token?: string; error?: string };
  ok("LiveKit token (Parameter Store keys)", tok.status === 200 && typeof tbody.token === "string" && !!tbody.url, tok.status === 200 ? "token not shown" : `${tok.status} ${tbody.error}`);
  const again = await fetch(`${site}/livekit/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, ticket }) });
  ok("a ticket works once", again.status === 403, `${again.status}`);
  a.s.ws.close();
});

await step("refusal", async () => {
  const s = await open(`/parties/office/0000000000000000`);
  s.send({ t: "hello", v: PROTOCOL_VERSION, name: "X", look });
  const err = await s.next("error");
  ok("an office never made: error, then closing 4004", err.code === "no-office" && (await s.closed) === 4004);
  let refused = "";
  await open(`/parties/office/0000000000000000`, "https://evil.example").catch((e: Error) => (refused = e.message));
  ok("another site's page is refused", refused.includes("403"), refused);
});

await step("big frames", async () => {
  const { code: c } = await newOffice();
  const host = await hello(c, "Host");
  const guest = await hello(c, "Guest");
  host.s.send({ t: "meeting-start", title: "Plan", invited: [] });
  await host.s.next("meeting", (m) => m.m !== null);
  host.s.send({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02" } });
  await host.s.next("meeting", (m) => (m.m as { agent: unknown } | null)?.agent != null);
  const html = `<div class="board" data-board="timeline"><h1>Plan</h1><p>${"x".repeat(150 * 1024)}</p></div>`;
  const msg = JSON.stringify({ t: "board-put", screen: 1, boardId: "b-smoke", title: "Plan", kind: "timeline", html });
  const up = await fetch(`${site}/api/frames`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: c, resume: host.resume, size: Buffer.byteLength(msg) }) });
  const { key, url } = (await up.json()) as { key: string; url: string };
  ok("upload URL for the meeting's host", up.status === 200);
  const put = await fetch(url, { method: "PUT", body: msg });
  ok("upload to S3", put.ok, `${put.status}`);
  host.s.send({ t: "frame-ref", key });
  const board = await guest.s.next("board", (m) => m.boardId === "b-smoke", 15000);
  ok("a 150 KB board reaches the guest through /frames", (board.html as string).length === html.length);
  const notHost = await fetch(`${site}/api/frames`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: c, resume: guest.resume, size: 1000 }) });
  ok("no upload URL for a guest", notHost.status === 403, `${notHost.status}`);
  host.s.ws.close();
  guest.s.ws.close();
});

await step("pad relay", async () => {
  const relay = (await newOffice()).code; // any canonical code names a relay
  const h = await open(`/parties/pad-relay/${relay}`);
  h.send({ t: "r-hello", key: "a".repeat(32), name: "Mac" });
  await h.next("r-ok");
  h.send({ t: "g-pad-code" });
  const pc = await h.next("g-pad-code");
  const secret = (pc.code as string).split(".")[1];
  const pad = await open(`/parties/pad-relay/${relay}`);
  pad.send({ t: "pad-hello", secret });
  await pad.next("pad-ok");
  const n = await h.next("r-pads", (m) => (m.n as number) > 0);
  ok("a phone pad pairs with a solo relay", n.n === 1);
  h.ws.close();
  pad.ws.close();
});

await step("share link", async () => {
  const pkg = { format: "polly-agent", version: 1, agent: { name: "Smoke", title: "Tester" } };
  const made = await fetch(`${site}/api/agents`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ package: pkg }) });
  const m = (await made.json()) as { id: string; link: string; key: string };
  ok("POST /api/agents", made.status === 200 && m.link === `${site}/a/${m.id}`);
  const page = await fetch(m.link);
  ok("the link's page", page.status === 200 && (await page.text()).includes("Smoke"));
  const del = await fetch(`${site}/api/agents/${m.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${m.key}` } });
  ok("removed again", del.status === 204 && (await fetch(`${site}/api/agents/${m.id}`)).status === 404);
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
