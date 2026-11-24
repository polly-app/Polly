// What the hall's screens mean for me (spec meeting-screens), worked out from the room's view. Pure:
// no React, Three.js or DOM imports, so the screens, the F menu, the full view, the hint and the
// share flow all read the same answers.

import { type ClaimVerdict, claimVerdict, type MeetingView, type ScreenContent, type ScreenNumber, shareLimit, shareOf, sharesOn } from "../../shared/net";
import { MEETING_SCREENS, screensInView, turnToScreen } from "../interior/meetingFloor";
import type { MeetingScreen, MeetingSeat } from "../interior/types";
import { isPresent, roleOf } from "./meetingRules";
import type { SeatLook } from "./meetingStore";

export const screenName = (n: ScreenNumber): string => `Screen ${n}`;

/** What a screen shows, for a person: null with no meeting (the floor's own picture). */
export const contentOf = (view: MeetingView | null, n: ScreenNumber): ScreenContent | null => view?.screens[n - 1] ?? null;

/** A screen's content in a few words: "Your screen", "Ada's screen", "Roadmap", "Nothing on it yet". */
export function contentLine(c: ScreenContent | null, me: string | null, nameOf: (id: string) => string): string {
  if (!c || c.kind === "empty") return "Nothing on it yet";
  if (c.kind === "share") return c.holder === me ? "Your screen" : `${possessive(nameOf(c.holder))} screen`;
  return c.title;
}

/** "Ada's", "James'": names ending in s take the bare apostrophe. */
export const possessive = (name: string): string => (/s$/i.test(name) ? `${name}'` : `${name}'s`);

/** Why I cannot share onto a screen, in a sentence that names who is sharing; null when I can. */
export function shareRefusal(v: ClaimVerdict, nameOf: (id: string) => string, twoShares = false): string | null {
  if (v.ok) return null;
  const who = v.holder ? nameOf(v.holder) : "Someone";
  switch (v.why) {
    case "absent":
      return "Take a place in the meeting to share.";
    case "sharing":
      return v.screen ? `You're already sharing on ${screenName(v.screen)}.` : "You're already sharing.";
    case "busy":
      return v.screen ? `${who} is sharing on ${screenName(v.screen)}.` : "Every screen has a share on it.";
    case "limit":
      return twoShares ? `${who} and another person are sharing. Two at a time.` : `${who} is sharing on ${v.screen ? screenName(v.screen) : "a screen"}. One share at a time.`;
  }
}

export type MenuItemId = "share" | "stop" | "full" | "clear" | "move" | "show";

export type MenuItem = {
  id: MenuItemId;
  label: string;
  /** A line under the label: who blocks it, or what it does. */
  note: string | null;
  enabled: boolean;
};

/**
 * The F menu at screen `n`: Share my screen here (or why not), Stop sharing when it is mine, Full
 * view when it shows something; the host also gets Clear and Move to screen N.
 */
export function screenMenu(view: MeetingView | null, me: string | null, n: ScreenNumber, nameOf: (id: string) => string, canCapture = true, canSee: boolean | null = null): MenuItem[] {
  if (!view || !me) return [];
  const c = view.screens[n - 1];
  const items: MenuItem[] = [];
  const mine = shareOf(view.screens, me);
  if (mine === n) items.push({ id: "stop", label: "Stop sharing", note: "Takes your screen off for everyone", enabled: true });
  else {
    const verdict = claimVerdict(view, me, n);
    const refusal = canCapture ? shareRefusal(verdict, nameOf, view.twoShares) : "Screen sharing isn't available here.";
    const note = refusal ?? (c.kind === "board" ? `Over ${c.title}; it comes back when you stop` : "Everyone in the hall sees it");
    items.push({ id: "share", label: mine ? "Share here instead" : "Share my screen here", note, enabled: refusal === null });
  }
  if (c.kind !== "empty") items.push({ id: "full", label: "Full view", note: "Large, with faces below", enabled: true });
  if (roleOf(view, me) === "host") {
    // My own share already has Stop sharing.
    if (c.kind !== "empty" && !(c.kind === "share" && c.holder === me)) items.push({ id: "clear", label: c.kind === "share" ? "Clear screen" : "Remove board", note: c.kind === "share" ? `Ends ${possessive(nameOf(c.holder))} share` : null, enabled: true });
    if (c.kind !== "empty") items.push({ id: "move", label: "Move to screen", note: "Swaps with what is there", enabled: true });
    // meeting-notes: one still of a share to the agent, only on the host's press.
    if (c.kind === "share" && view.agent) {
      const agent = view.agent.name;
      items.push(
        canSee === false
          ? { id: "show", label: "Show the agent this screen", note: `${agent} can't see images with this harness`, enabled: false }
          : { id: "show", label: "Show the agent this screen", note: `One still of it goes to ${agent}`, enabled: true },
      );
    }
  }
  // "Share here instead" moves my own share: that is the host's Move, so it shows only as the stop.
  return items.filter((i) => !(i.id === "share" && mine !== null && mine !== n));
}

/** The shares running, as the meeting panel says them: "Ada on Screen 1". */
export function sharesLine(view: MeetingView | null, me: string | null, nameOf: (id: string) => string): string | null {
  if (!view) return null;
  const list = sharesOn(view.screens);
  if (list.length === 0) return null;
  return list.map((s) => `${s.holder === me ? "You" : nameOf(s.holder)} on ${screenName(s.screen)}`).join(" · ");
}

/** The share limit in words, for the host's setting. */
export const limitLine = (view: Pick<MeetingView, "twoShares">): string => (shareLimit(view) === 2 ? "Two people can share at once" : "One person shares at a time");

// --- Which screen the F hint is for -------------------------------------------------------------

/** Walking up: at most this far in front of a screen's face, metres. */
export const NEAR_DEPTH = 3.4;
/** And within this much past either side of its picture. */
export const NEAR_SIDE = 0.5;
/** And facing it within this angle. */
export const NEAR_FACING = (70 * Math.PI) / 180;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The screen a person standing at HQ-local (x, z) and facing `yaw` (local) walks up to: in front
 * of its face, within its width, facing it. The nearest such screen, or null.
 */
export function screenAhead(x: number, z: number, yaw: number, screens: readonly MeetingScreen[] = MEETING_SCREENS): MeetingScreen | null {
  let best: MeetingScreen | null = null;
  let bestD = Infinity;
  for (const s of screens) {
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const dx = x - s.x;
    const dz = z - s.z;
    const d = dx * fx + dz * fz; // In front of the face.
    const side = Math.abs(dx * fz - dz * fx);
    if (d <= 0.2 || d > NEAR_DEPTH || side > s.width / 2 + NEAR_SIDE) continue;
    const toward = Math.atan2(-dx, -dz);
    if (Math.abs(wrap(yaw - toward)) > NEAR_FACING) continue;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/**
 * Seated: the screen I look at (1 to 4), or at the table the one most straight ahead of my seat,
 * a screen showing something (`busy`) before an empty one.
 */
export function screenInSeatView(seat: MeetingSeat, look: SeatLook, screens: readonly MeetingScreen[] = MEETING_SCREENS, busy: (n: ScreenNumber) => boolean = () => false): MeetingScreen | null {
  if (look !== 0) return screens.find((s) => s.n === look) ?? null;
  const inView = screensInView(seat, screens);
  if (inView.length === 0) return null;
  const pool = inView.some((s) => busy(s.n)) ? inView.filter((s) => busy(s.n)) : inView;
  return pool.reduce((a, b) => (turnToScreen(seat, b) < turnToScreen(seat, a) ? b : a));
}

/** The F hint shows only for someone present in a running meeting. */
export const hintAllowed = (view: MeetingView | null, me: string | null): boolean => !!view && isPresent(view, me);
