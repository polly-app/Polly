// What the meeting means for me, worked out from the room's view and presence. Pure: no React,
// Three.js or DOM imports, so the tablet section, the HUD cards, the hall gate and hearing all read
// the same answers.

import type { MeetingView } from "../../shared/net";
import type { MeetingState, SeatLook } from "./meetingStore";
import type { MeetingBoard } from "./screens/emptyPicture";

export type Role = "none" | "invited" | "host";

/** My part in the meeting: not in it, invited, or its host. */
export function roleOf(m: MeetingView | null, me: string | null): Role {
  if (!m || !me) return "none";
  if (m.hostId === me) return "host";
  return m.invited.includes(me) ? "invited" : "none";
}

export const isPresent = (m: MeetingView | null, id: string | null): boolean => !!m && !!id && m.present.some((p) => p.id === id);

/** My seat at the table, or null (not present, or standing because all are taken). */
export const seatOf = (m: MeetingView | null, id: string | null): number | null => m?.present.find((p) => p.id === id)?.seat ?? null;

/** Names joined for a sentence: "Ada", "Ada and Bo", "Ada, Bo and 3 others". */
export function namesLine(names: readonly string[], max = 3): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length <= max) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const rest = names.length - (max - 1);
  return `${names.slice(0, max - 1).join(", ")} and ${rest} others`;
}

/** How long a meeting has run, in words: "Just started", "12 min", "1 h 05 min". */
export function runningFor(startedAt: number, now: number): string {
  const min = Math.max(0, Math.floor((now - startedAt) / 60_000));
  if (min < 1) return "Just started";
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

/**
 * Whether the invite card shows: a meeting runs, I am invited (not its host), I am not in the hall
 * yet, I did not wave it off ("Not now" hides it for that meeting) and I am not on my way already.
 */
export function inviteShows(m: MeetingView | null, me: string | null, hiddenFor: string | null, joining: boolean): boolean {
  return roleOf(m, me) === "invited" && !isPresent(m, me) && hiddenFor !== m?.id && !joining;
}

/** People not yet in the meeting, for "Invite more": everyone in the office not invited. */
export const notInvited = <P extends { id: string }>(m: MeetingView | null, people: readonly P[]): P[] =>
  m ? people.filter((p) => !m.invited.includes(p.id)) : [...people];

/** The present people other than the host, longest in first (who the host can hand over to). */
export const handOverTo = (m: MeetingView | null): string[] =>
  m ? [...m.present].sort((a, b) => a.since - b.since).map((p) => p.id).filter((id) => id !== m.hostId) : [];

// --- The sign and the screens ---------------------------------------------------------------------

/** The board for a view, with names from the office's people (me by my own name). */
export function boardFor(view: MeetingView | null, people: readonly { id: string; name: string }[], selfId: string | null, myName: string): MeetingBoard | null {
  if (!view) return null;
  const name = (id: string) => (id === selfId ? myName || "You" : (people.find((p) => p.id === id)?.name ?? "Someone"));
  return { title: view.title, host: name(view.hostId), here: view.present.map((p) => name(p.id)) };
}

/** The foyer sign's line under a running meeting's title: who hosts it and who is inside. */
export function signLine(b: MeetingBoard): string {
  const inside = b.here.length === 0 ? "nobody inside yet" : `${namesLine(b.here)} inside`;
  return `Hosted by ${b.host} · ${inside}`;
}

// --- Keys ---------------------------------------------------------------------------------------------

export type MeetingKeyAction = { kind: "look"; look: SeatLook } | { kind: "stand" } | { kind: "cancel" } | { kind: "ask" };

/** What a key does in the meeting (seatKeys.ts), or null when it is not ours. */
export function meetingKeyAction(code: string, s: MeetingState): MeetingKeyAction | null {
  if (s.phase === "seated") {
    const d = /^Digit([0-4])$/.exec(code);
    if (d) return { kind: "look", look: Number(d[1]) as SeatLook };
    if (code === "Escape" || code === "KeyE") return { kind: "stand" };
    return null;
  }
  if (s.phase === "walk" && code === "Escape") return { kind: "cancel" };
  if (s.atGate && s.askedAt === null && code === "KeyE") return { kind: "ask" };
  return null;
}
