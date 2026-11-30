// Voice and boardroom (spec voice-and-boardroom): LiveKit tokens, and the tickets that tie a
// token to someone connected to the office right now. The LiveKit secret lives only on the server
// (Parameter Store on AWS; `server/.dev.vars` locally) and never reaches a page.
//
//   client --lk-ticket--> OfficeRoom --ticket--> client --POST /livekit/token {code, ticket}-->
//   http --redeemTicket--> OfficeRoom --{id, name}--> http mints a token (room = code)

import { AccessToken, TrackSource } from "livekit-server-sdk";
import { TICKET_TTL_MS, TOKEN_TTL } from "@polly/net";
import type { LiveKitKeys } from "./ports";
import type { RoomStorage } from "./runtime/room";

const KEY = "ticket:";
type Held = { connId: string; exp: number };

/** Single-use tickets, in the office's storage. */
export class Tickets {
  constructor(private readonly storage: RoomStorage) {}

  async issue(connId: string, now: number): Promise<string> {
    const stale = [...(await this.storage.list<Held>({ prefix: KEY }))].filter(([, v]) => v.exp <= now).map(([k]) => k);
    if (stale.length) await this.storage.delete(stale);
    const b = crypto.getRandomValues(new Uint8Array(16));
    let ticket = "";
    for (const x of b) ticket += x.toString(16).padStart(2, "0");
    await this.storage.put<Held>(KEY + ticket, { connId, exp: now + TICKET_TTL_MS });
    return ticket;
  }

  /** The connection the ticket was issued to, once, if it has not expired. */
  async redeem(ticket: string, now: number): Promise<string | null> {
    const v = await this.storage.get<Held>(KEY + ticket);
    if (!v) return null;
    await this.storage.delete(KEY + ticket);
    return v.exp > now ? v.connId : null;
  }

  async drop(connId: string) {
    const mine = [...(await this.storage.list<Held>({ prefix: KEY }))].filter(([, v]) => v.connId === connId).map(([k]) => k);
    if (mine.length) await this.storage.delete(mine);
  }
}

/** What a room answers for a good ticket: the person it belongs to. */
export type Redeemed = { id: string; name: string };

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
