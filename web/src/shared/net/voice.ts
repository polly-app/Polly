// Voice and boardroom messages (spec voice-and-boardroom), on the same presence socket. Pure, like
// the rest of this folder. LiveKit carries the media; these only hand out tickets for LiveKit
// tokens and hold the one-at-a-time screen-share lock.
//
// - `lk-ticket`: the client asks, the room answers with a single-use ticket (60 s). The client
//   trades it at `POST /livekit/token` for a LiveKit token, so a token always belongs to someone
//   connected to the office right now.
// - `screen-claim` / `screen-release`: the share lock. With no `screen` they are the boardroom's:
//   the room answers every change with a `screen` broadcast naming the holder (or null), and sends
//   it to each person who joins. With `screen` 1 to 4 (spec meeting-screens) they name a Meeting
//   floor screen, and the answer is the meeting's view (`meeting`, `shared/net/meeting.ts`). From
//   someone in a meeting in the hall, a claim with no screen goes to the meeting too (Screen 1,
//   else the first screen with no share), so old clients and the boardroom are unchanged.

export type LkTicketRequest = { t: "lk-ticket" };
/** A Meeting floor screen, `L28-M1` to `L28-M4`. */
export type ScreenNumber = 1 | 2 | 3 | 4;
export type ScreenClaimMsg = { t: "screen-claim"; screen?: ScreenNumber };
export type ScreenReleaseMsg = { t: "screen-release"; screen?: ScreenNumber };
export type VoiceClientMessage = LkTicketRequest | ScreenClaimMsg | ScreenReleaseMsg;

export type LkTicketMsg = { t: "lk-ticket"; ticket: string };
export type ScreenMsg = { t: "screen"; holder: string | null };
export type VoiceServerMessage = LkTicketMsg | ScreenMsg;

/** A ticket is good for this long, once. */
export const TICKET_TTL_MS = 60_000;
/** LiveKit token lifetime (`livekit-server-sdk` time span); a reconnect asks again. */
export const TOKEN_TTL = "10m";
/** The boardroom's space (the CEO office floor). The room checks a claim against it; the client checks the room's rect. */
export const BOARDROOM_SPACE = { id: "hq", level: 27 } as const;

/** 128 random bits as hex. */
export const TICKET_RE = /^[0-9a-f]{32}$/;
const PEER_ID = /^[A-Za-z0-9_-]{1,40}$/;

type Obj = Record<string, unknown>;

/** 1 to 4 as a screen number, else null. */
export const screenNumber = (v: unknown): ScreenNumber | null => (v === 1 || v === 2 || v === 3 || v === 4 ? v : null);

/** The voice part of what the server accepts. `m` is already a parsed JSON object. */
export function parseVoiceClient(m: Obj): VoiceClientMessage | null {
  if (m.t === "lk-ticket") return { t: "lk-ticket" };
  if (m.t === "screen-claim" || m.t === "screen-release") {
    // No screen: the boardroom's (or the meeting's default). A screen that is not 1 to 4: refused.
    if (m.screen === undefined) return { t: m.t };
    const screen = screenNumber(m.screen);
    return screen ? { t: m.t, screen } : null;
  }
  return null;
}

/** The voice part of what the client accepts. */
export function parseVoiceServer(m: Obj): VoiceServerMessage | null {
  if (m.t === "lk-ticket") return typeof m.ticket === "string" && TICKET_RE.test(m.ticket) ? { t: "lk-ticket", ticket: m.ticket } : null;
  if (m.t === "screen") {
    if (m.holder === null) return { t: "screen", holder: null };
    return typeof m.holder === "string" && PEER_ID.test(m.holder) ? { t: "screen", holder: m.holder } : null;
  }
  return null;
}
