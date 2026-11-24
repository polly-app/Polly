// Sharing my desktop onto one of the hall's screens (spec meeting-screens), the boardroom's way:
//
//   click -> busy check from the store -> getDisplayMedia (before any await: the user gesture)
//         -> screen-claim { screen } -> the room's next view -> granted: publishTrack with the
//            boardroom's settings (lkSession.publishShare) / refused: stop the track, say who shares
//
// Then this keeps my share in step with the room: the host moving it to another screen moves it
// here, and the room ending it (the host's Clear, leaving the hall, the meeting ending) stops it.

import { type ClaimVerdict, claimVerdict, type MeetingView, type ScreenNumber, shareOf } from "../../shared/net";
import { presence, sendVoice } from "../multiplayer/session";
import { callLive, canShareScreen, captureScreen, publishShare, retargetShare, stopShare } from "../voice/lkSession";
import { voiceRoom } from "../voice/voiceRoomStore";
import { meetingStore } from "./meetingStore";
import { shareRefusal } from "./screenRules";
import { screenUi } from "./screenUi";

/** How long to wait for the room's answer to a claim. */
const CLAIM_TIMEOUT_MS = 5000;

const selfId = () => presence.get().selfId;
const nameOf = (id: string): string => (id === selfId() ? "You" : (presence.get().people.find((p) => p.id === id)?.name ?? "Someone"));
const say = (notice: string) => meetingStore.set({ notice });

/** A claim on its way (one at a time). */
let pending: ScreenNumber | null = null;

/** True while a capture or claim is on its way. */
export const sharePending = (): boolean => pending !== null;

/**
 * Starts sharing onto screen `n`. Call it straight from the click or key (the user gesture): the
 * capture starts before any await.
 */
export function shareToScreen(n: ScreenNumber): void {
  const view = meetingStore.get().view;
  const me = selfId();
  if (!view || !me || pending !== null) return;
  if (!canShareScreen()) return say("Screen sharing isn't available here.");
  const target = voiceRoom.get().shareTarget;
  if (target === "boardroom") return say("You're sharing in the boardroom.");
  const verdict = claimVerdict(view, me, n);
  if (!verdict.ok) return say(shareRefusal(verdict, nameOf, view.twoShares)!);
  if (!callLive()) return say("The call is still connecting. Try again in a moment.");
  const capture = captureScreen();
  pending = n;
  void finish(capture, n).finally(() => {
    pending = null;
  });
}

async function finish(capture: Promise<MediaStream>, n: ScreenNumber) {
  let stream: MediaStream;
  try {
    stream = await capture;
  } catch {
    return; // Cancelled in the picker.
  }
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  track.contentHint = "detail";
  const answer = await claim(n);
  if (!answer.ok) {
    track.stop();
    const view = meetingStore.get().view;
    say(view ? (shareRefusal(answer, nameOf, view.twoShares) ?? "Couldn't share on that screen.") : "The meeting has ended.");
    return;
  }
  if (!(await publishShare(track, answer.screen))) {
    sendVoice({ t: "screen-release", screen: answer.screen });
    say("Couldn't start your share. Try again.");
  }
}

/**
 * Sends the claim and reads the answer from the next views: granted once one shows my share;
 * refused once one shows the screen taken or the limit reached (a view that still shows it free
 * was sent before the room saw my claim, so the wait goes on).
 */
function claim(n: ScreenNumber): Promise<ClaimVerdict> {
  const me = selfId()!;
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: ClaimVerdict) => {
      if (done) return;
      done = true;
      off();
      clearTimeout(timer);
      resolve(v);
    };
    const check = (view: MeetingView | null) => {
      if (!view) return finish({ ok: false, why: "absent", holder: null, screen: n });
      const at = shareOf(view.screens, me);
      if (at) return finish({ ok: true, screen: at });
      const v = claimVerdict(view, me, n);
      if (!v.ok) finish(v);
    };
    let last = meetingStore.get().view;
    const off = meetingStore.subscribe(() => {
      const view = meetingStore.get().view;
      if (view === last) return;
      last = view;
      check(view);
    });
    const timer = setTimeout(() => finish({ ok: false, why: "busy", holder: null, screen: n }), CLAIM_TIMEOUT_MS);
    if (!sendVoice({ t: "screen-claim", screen: n })) finish({ ok: false, why: "busy", holder: null, screen: n });
  });
}

/** Stops my share on a hall screen (the menu's Stop sharing). */
export function stopScreenShare(): void {
  if (typeof voiceRoom.get().shareTarget === "number") void stopShare(true);
}

let wired = false;
/** Follows the room: my share moves or ends with it; a full view or menu on a screen that went away closes. Safe to call more than once. */
export function wireScreenShares(): void {
  if (wired) return;
  wired = true;
  meetingStore.subscribe(() => {
    const view = meetingStore.get().view;
    const me = selfId();
    const target = voiceRoom.get().shareTarget;
    if (typeof target === "number") {
      const at = view && me ? shareOf(view.screens, me) : null;
      if (!at) void stopShare(false);
      else if (at !== target) retargetShare(at);
    }
    const ui = screenUi.get();
    if (!view) {
      if (ui.full !== null || ui.menu !== null || ui.near !== null) screenUi.reset();
      return;
    }
    if (ui.full !== null && view.screens[ui.full - 1].kind === "empty") {
      screenUi.closeFull();
      meetingStore.set({ notice: `Screen ${ui.full} has nothing on it now.` });
    }
  });
}

wireScreenShares();
