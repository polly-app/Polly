// The server's HTTP routes, on the ports. `aws/http.ts` (the API Gateway HTTP API) and
// `local/dev.ts` both call `handleHttp`.
//
// | Route                    | What it does                                                     |
// | POST /api/offices        | Makes an office: a fresh invite code and owner key               |
// | GET  /join/<code>        | 302 to /office.html?join=<code> (CloudFront answers it on AWS)    |
// | POST /livekit/token      | A LiveKit token for someone in the office (voice.ts)              |
// | POST /api/frames         | Where the meeting's host uploads a frame over 32 KB               |
// | GET  /pad/<code>         | 302 to /pad.html?p=<code>: a phone pad's QR link (CloudFront on AWS) |
// | GET  /pad/solo/<code>    | 302 to /pad.html?s=<code>: a pad for a solo office (CloudFront on AWS) |
// | /api/agents, /a/<id>     | Agent share links (sharedAgents.ts)                              |
//
// Sockets (`/parties/office/<code>`, `/parties/pad-relay/<id>`) are not HTTP: see `socketHome`.

import { codeHint, formatCode, HOST_FRAME_MAX, makeCode, PAD_CODE, parseCode, TICKET_RE } from "@polly/net";
import { takeCreate } from "./createLimit";
import type { OfficeRoom } from "./officeRoom";
import { corsHeaders, originAllowed } from "./origin";
import { makeOwnerKey, sha256Hex } from "./owner";
import type { Ports } from "./ports";
import { type ConnHome, createOffice, inRoom } from "./runtime/runtime";
import { handleSharedAgents } from "./sharedAgents";
import { mintToken } from "./voice";

const json = (body: unknown, status: number, headers: Record<string, string>) => Response.json(body, { status, headers });

/** The client's address: the first in `X-Forwarded-For` (CloudFront and API Gateway set it). */
export const clientIp = (request: Request): string => request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "local";

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const v: unknown = await request.json();
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Which room a socket path opens, or null: `/parties/office/<code>` and `/parties/pad-relay/<id>`,
 *  canonical codes only, so `abcd-...` and `ABCD...` can never be two rooms. */
export function socketHome(kind: string | null, code: string | null): ConnHome | null {
  if (!code || parseCode(code) !== code) return null;
  if (kind === "office") return { kind: "office", name: code };
  if (kind === "pad-relay" || kind === "relay") return { kind: "relay", name: code };
  return null;
}

/** The two redirects CloudFront answers on AWS (infra/functions/join-pad.js does the same). */
export function redirectFor(pathname: string, origin: string): Response | null {
  // game-room-play: a solo office's pad link, `<relayId>.<secret>`, checked the same way.
  const solo = /^\/pad\/solo\/([^/]+)\/?$/.exec(pathname);
  if (solo) {
    const code = decodeURIComponent(solo[1]);
    const m = PAD_CODE.exec(code);
    if (!m || parseCode(m[1]) !== m[1]) return new Response("That pad link doesn't look right.", { status: 404 });
    return Response.redirect(`${origin}/pad.html?s=${code}`, 302);
  }
  // game-room-server: the phone pad's link, `<officeCode>.<secret>`, both parts checked for shape.
  const pad = /^\/pad\/([^/]+)\/?$/.exec(pathname);
  if (pad) {
    const code = decodeURIComponent(pad[1]);
    const m = PAD_CODE.exec(code);
    if (!m || parseCode(m[1]) !== m[1]) return new Response("That pad link doesn't look right.", { status: 404 });
    return Response.redirect(`${origin}/pad.html?p=${code}`, 302);
  }
  const join = /^\/join\/([^/]+)\/?$/.exec(pathname);
  if (join) {
    const code = parseCode(decodeURIComponent(join[1]));
    if (!code) return new Response("That invite code doesn't look right.", { status: 404 });
    return Response.redirect(`${origin}/office.html?join=${code}`, 302);
  }
  return null;
}

/** Answers an HTTP request, or null when no route matches (a static file, locally). */
export async function handleHttp(ports: Ports, request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const cors = corsHeaders(origin);
  if (!originAllowed(origin, ports.publicOrigin)) return new Response("Forbidden origin", { status: 403 });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const ip = clientIp(request);
  const site = ports.publicOrigin;

  if (url.pathname === "/api/offices") {
    if (request.method !== "POST") return json({ error: "method" }, 405, cors);
    if (!(await takeCreate(ports, ip, Date.now()))) return json({ error: "too-many" }, 429, cors);
    const code = makeCode();
    const ownerKey = makeOwnerKey();
    if (!(await createOffice(ports, code, { owner: await sha256Hex(ownerKey), links: [] }))) return json({ error: "create-failed" }, 500, cors);
    return json({ code, link: `${site}/join/${formatCode(code)}`, ownerKey }, 200, cors);
  }

  if (url.pathname === "/livekit/token") {
    if (request.method !== "POST") return json({ error: "method" }, 405, cors);
    const keys = await ports.liveKit();
    if (!keys) return json({ error: "no-voice" }, 503, cors);
    const b = await readJson(request);
    if (!b) return json({ error: "bad-request" }, 400, cors);
    const code = typeof b.code === "string" ? parseCode(b.code) : null;
    const ticket = typeof b.ticket === "string" && TICKET_RE.test(b.ticket) ? b.ticket : null;
    if (!code || code !== b.code || !ticket) return json({ error: "bad-request" }, 400, cors);
    const who = await inRoom(ports, "office", code, (room) => (room as OfficeRoom).redeemTicket(ticket));
    if (!who) return json({ error: "no-ticket" }, 403, cors);
    const token = await mintToken(keys, code, who);
    ports.log(`[office ${codeHint(code)}] livekit token`);
    return json({ url: keys.url, token }, 200, cors);
  }

  if (url.pathname === "/api/frames") {
    if (request.method !== "POST") return json({ error: "method" }, 405, cors);
    const b = await readJson(request);
    const code = typeof b?.code === "string" ? parseCode(b.code) : null;
    const resume = typeof b?.resume === "string" && /^[0-9a-f]{32}$/.test(b.resume) ? b.resume : null;
    const size = typeof b?.size === "number" && Number.isInteger(b.size) ? b.size : 0;
    if (!code || code !== b?.code || !resume || size < 1 || size > HOST_FRAME_MAX) return json({ error: "bad-request" }, 400, cors);
    const ok = await inRoom(ports, "office", code, async (room) => (room as OfficeRoom).frameSender(resume));
    if (!ok) return json({ error: "forbidden" }, 403, cors);
    const key = `frames/office/${code}/in-${crypto.randomUUID()}`;
    return json({ key, url: await ports.blobs.signPut(key, size) }, 200, cors);
  }

  if (url.pathname.startsWith("/api/agents") || url.pathname.startsWith("/a/")) {
    const shared = await handleSharedAgents(request, ports, url, cors, ip);
    if (shared) return shared;
  }

  return redirectFor(url.pathname, site);
}
