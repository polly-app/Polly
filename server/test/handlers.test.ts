// The Lambda handlers' event handling (aws/handlers.ts) on in-memory ports: API Gateway's socket
// events, the HTTP API's requests, and SQS wakes.

import { afterAll, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@polly/net";
import { http, portsSource, socket, wake } from "../src/aws/handlers";
import { MemoryStore } from "../src/local/store";
import type { Ports, Wake } from "../src/ports";

const sent: { to: string; data: string }[] = [];
const closed: { to: string; code: number }[] = [];
const queued: Wake[] = [];
const blobs = new Map<string, string>();
const ports: Ports = {
  store: new MemoryStore(),
  sender: {
    send: async (to, data) => (sent.push({ to, data }), "ok"),
    close: async (to, code) => void closed.push({ to, code }),
  },
  waker: { at: async (w) => void queued.push(w) },
  blobs: {
    put: async (k, b) => void blobs.set(k, b),
    get: async (k) => blobs.get(k) ?? null,
    delete: async (k) => void blobs.delete(k),
    signPut: async (k) => `https://bucket.test/${k}`,
    publicUrl: (k) => `https://site.test/${k}`,
  },
  publicOrigin: "https://site.test",
  liveKit: async () => null,
  log: () => {},
};
const real = portsSource.get;
portsSource.get = async () => ports;
afterAll(() => {
  portsSource.get = real;
});

const ws = (routeKey: string, connectionId: string, extra: Record<string, unknown> = {}) =>
  ({ requestContext: { routeKey, connectionId, eventType: routeKey === "$connect" ? "CONNECT" : routeKey === "$disconnect" ? "DISCONNECT" : "MESSAGE" }, isBase64Encoded: false, ...extra }) as never;
const req = (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
  ({ rawPath: path, rawQueryString: "", headers, body, isBase64Encoded: false, requestContext: { http: { method } } }) as never;
const to = (id: string, t: string) => sent.filter((m) => m.to === id).map((m) => JSON.parse(m.data)).filter((m) => m.t === t);

describe("lambda handlers", () => {
  it("makes an office over HTTP, joins it over the socket, and runs its wake", async () => {
    const made = (await http(req("POST", "/api/offices", undefined, { "x-forwarded-for": "1.2.3.4, 130.176.0.1" }))) as { statusCode: number; body: string };
    expect(made.statusCode).toBe(200);
    const { code, link } = JSON.parse(made.body) as { code: string; link: string };
    expect(link).toMatch(/^https:\/\/site\.test\/join\//);

    expect(((await socket(ws("$connect", "c1", { queryStringParameters: { kind: "office", code }, headers: { Origin: "https://site.test" } }))) as { statusCode: number }).statusCode).toBe(200);
    // The room set its sweep: one wake queued.
    expect(queued.filter((w) => w.what === "alarm" && w.name === code)).toHaveLength(1);
    await socket(ws("$default", "c1", { body: JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "Ada", look: { avatar: "Casual_Male_01", tint: 0 } }) }));
    expect(to("c1", "welcome")).toHaveLength(1);
    await socket(ws("$default", "c1", { body: "ping" }));
    expect(sent.at(-1)).toEqual({ to: "c1", data: "pong" });

    const w = queued.find((q) => q.name === code)!;
    const res = await wake({ Records: [{ messageId: "m1", body: JSON.stringify({ ...w, at: Date.now() - 1 }) }] } as never);
    expect(res.batchItemFailures).toEqual([]);

    await socket(ws("$disconnect", "c1"));
    expect((await ports.store.load(`OFFICE#${code}`)).conns).toEqual([]);
  });

  it("refuses a bad socket path or origin, and holds a refusal until the first message", async () => {
    expect(((await socket(ws("$connect", "c2", { queryStringParameters: { kind: "office", code: "nope" } }))) as { statusCode: number }).statusCode).toBe(404);
    expect(((await socket(ws("$connect", "c3", { queryStringParameters: { kind: "office", code: "0000000000000000" }, headers: { origin: "https://evil.test" } }))) as { statusCode: number }).statusCode).toBe(403);
    // An office never made: accepted, then told on its first message.
    await socket(ws("$connect", "c4", { queryStringParameters: { kind: "office", code: "0000000000000000" } }));
    expect(sent.filter((m) => m.to === "c4")).toEqual([]);
    await socket(ws("$default", "c4", { body: JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, name: "Bo", look: { avatar: "Casual_Male_01", tint: 0 } }) }));
    expect(to("c4", "error")).toEqual([{ t: "error", code: "no-office" }]);
    expect(closed).toContainEqual({ to: "c4", code: 4004 });
  });

  it("answers no-voice without LiveKit keys, and 404 off the routes", async () => {
    const r = (await http(req("POST", "/livekit/token", JSON.stringify({ code: "0000000000000000", ticket: "0".repeat(32) })))) as { statusCode: number };
    expect(r.statusCode).toBe(503);
    expect(((await http(req("GET", "/nothing"))) as { statusCode: number }).statusCode).toBe(404);
  });
});
