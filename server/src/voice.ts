// Voice and boardroom on the Worker (spec voice-and-boardroom): LiveKit tokens, and the tickets
// that tie a token to someone connected to the office right now. The LiveKit secret lives only
// here (wrangler secrets; `server/.dev.vars` locally) and never reaches a page.
//
//   client --lk-ticket--> OfficeRoom --ticket--> client --POST /livekit/token {code, ticket}-->
//   Worker --redeemTicket (RPC)--> OfficeRoom --{id, name}--> Worker mints a token (room = code)

import { AccessToken, TrackSource } from "livekit-server-sdk";
import { getServerByName } from "partyserver";
import { codeHint, parseCode, TICKET_RE, TICKET_TTL_MS, TOKEN_TTL } from "@polly/net";

/** Single-use tickets, in the room's memory (a hibernated room forgets them; the client asks again). */
export class Tickets {
  private map = new Map<string, { connId: string; exp: number }>();

  issue(connId: string, now: number): string {
    for (const [t, v] of this.map) if (v.exp <= now) this.map.delete(t);
    const b = crypto.getRandomValues(new Uint8Array(16));
    let ticket = "";
    for (const x of b) ticket += x.toString(16).padStart(2, "0");
    this.map.set(ticket, { connId, exp: now + TICKET_TTL_MS });
    return ticket;
  }

  /** The connection the ticket was issued to, once, if it has not expired. */
  redeem(ticket: string, now: number): string | null {
    const v = this.map.get(ticket);
    if (!v) return null;
    this.map.delete(ticket);
    return v.exp > now ? v.connId : null;
  }

  drop(connId: string) {
    for (const [t, v] of this.map) if (v.connId === connId) this.map.delete(t);
  }
}

/** What a room answers for a good ticket: the person it belongs to. */
export type Redeemed = { id: string; name: string };

export type LiveKitKeys = { url: string; key: string; secret: string };

export const liveKitKeys = (env: Env): LiveKitKeys | null =>
  env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET ? { url: env.LIVEKIT_URL, key: env.LIVEKIT_API_KEY, secret: env.LIVEKIT_API_SECRET } : null;

/** A token for the LiveKit room named by the office code: mic, camera and screen, subscribe. */
export async function mintToken(keys: LiveKitKeys, code: string, who: Redeemed): Promise<string> {
  // Key and secret passed in, so the SDK never reads `process.env`.
  const at = new AccessToken(keys.key, keys.secret, { identity: who.id, name: who.name, ttl: TOKEN_TTL });
  at.addGrant({
    roomJoin: true,
    room: code,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
    canSubscribe: true,
    canPublishData: false,
  });
  return at.toJwt();
}

const json = (body: unknown, status: number, headers: Record<string, string>) => Response.json(body, { status, headers });

/** `POST /livekit/token { code, ticket }` -> `{ url, token }`. */
export async function handleLiveKitToken(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  if (request.method !== "POST") return json({ error: "method" }, 405, cors);
  const keys = liveKitKeys(env);
  if (!keys) return json({ error: "no-voice" }, 503, cors);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad-request" }, 400, cors);
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const code = typeof b.code === "string" ? parseCode(b.code) : null;
  const ticket = typeof b.ticket === "string" && TICKET_RE.test(b.ticket) ? b.ticket : null;
  if (!code || code !== b.code || !ticket) return json({ error: "bad-request" }, 400, cors);
  const room = await getServerByName(env.Office, code);
  const who = await room.redeemTicket(ticket);
  if (!who) return json({ error: "no-ticket" }, 403, cors);
  const token = await mintToken(keys, code, who);
  console.log(`[office ${codeHint(code)}] livekit token`);
  return json({ url: keys.url, token }, 200, cors);
}
