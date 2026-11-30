// The pages' socket (web ServerSocket) against the local server, which behaves as API Gateway
// does: a refusal's code comes from `closing`, a board over 32 KB goes up through an upload, and
// one coming back arrives through a `frame-ref`.

import { afterAll, describe, expect, it } from "vitest";
import { CLOSE, makeCode, PROTOCOL_VERSION } from "@polly/net";
import { startLocalServer } from "../src/local/server";
import { ServerSocket } from "../../web/src/office/multiplayer/serverSocket";

const server = await startLocalServer({ port: 0, quiet: true });
afterAll(() => server.close());

type Msg = { t: string } & Record<string, unknown>;
const look = { avatar: "Casual_Male_01", tint: 0 };

function page(code: string, resume: () => string | null = () => null) {
  const s = new ServerSocket({ host: server.url, party: "office", room: code, bigFrames: () => (resume() ? { code, resume: resume()! } : null) });
  const inbox: Msg[] = [];
  const waiters: (() => void)[] = [];
  s.addEventListener("message", (e) => {
    if (e.data !== "pong") inbox.push(JSON.parse(e.data) as Msg);
    waiters.splice(0).forEach((w) => w());
  });
  const closed = new Promise<number>((resolve) => s.addEventListener("close", (e) => resolve(e.code)));
  const opened = new Promise<void>((resolve) => s.addEventListener("open", () => resolve()));
  const next = (t: string, where: (m: Msg) => boolean = () => true, ms = 4000) =>
    new Promise<Msg>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${t}`)), ms);
      const check = () => {
        const i = inbox.findIndex((m) => m.t === t && where(m));
        if (i >= 0) {
          clearTimeout(timer);
          resolve(inbox.splice(i, 1)[0]);
        } else waiters.push(check);
      };
      check();
    });
  return { s, next, closed, opened };
}

describe("the page's socket", () => {
  it("reads a refusal's code from closing", async () => {
    const p = page(makeCode());
    await p.opened;
    p.s.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "Ada", look }));
    expect(await p.closed).toBe(CLOSE.noOffice);
    p.s.close();
  });

  it("sends a big board through an upload and gets it back through a frame-ref", async () => {
    const { code } = (await (await fetch(`${server.url}/api/offices`, { method: "POST" })).json()) as { code: string };
    let resume: string | null = null;
    const host = page(code, () => resume);
    await host.opened;
    host.s.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "Ada", look }));
    resume = (await host.next("welcome")).resume as string;
    const guest = page(code);
    await guest.opened;
    guest.s.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "Bo", look }));
    await guest.next("welcome");

    host.s.send(JSON.stringify({ t: "meeting-start", title: "Plan", invited: [] }));
    await host.next("meeting", (m) => m.m !== null);
    host.s.send(JSON.stringify({ t: "meeting-agent", agent: { name: "Ava", look: "Business_Female_02" } }));
    await host.next("meeting", (m) => (m.m as { agent: unknown } | null)?.agent != null);
    const html = `<div class="board" data-board="timeline"><h1>Plan</h1><p>${"x".repeat(150 * 1024)}</p></div>`;
    host.s.send(JSON.stringify({ t: "board-put", screen: 1, boardId: "b-big", title: "Plan", kind: "timeline", html }));
    const got = await guest.next("board", (m) => m.boardId === "b-big", 8000);
    expect((got.html as string).length).toBe(html.length);
    host.s.close();
    guest.s.close();
  });
});
