// The office call on screen, kept small: one pill under the "Shared office" chip with the call
// dot and the mic button. Hovering opens the rest (camera, share in the boardroom, theater view
// while a screen is up). The X key mutes. Also: the runtime that drives the call, and the
// full-screen DOM video for theater view.

import { useEffect, useRef } from "react";
import { onShortcut } from "../explore/input";
import { usePresence } from "../multiplayer/session";
import { canShareScreen, startShare, startVoiceRuntime, stopShare, toggleCamera, toggleMute } from "./lkSession";
import { MicOffGlyph } from "./VoiceMarks";
import { media, useVoiceRoom, voiceRoom } from "./voiceRoomStore";
import "./voice.css";

export const MUTE_CODE = "KeyX";

/** Runs the call while the page is open (it idles outside a shared office). */
export function VoiceRuntime() {
  useEffect(() => startVoiceRuntime(), []);
  return null;
}

function MicGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
      <path d="M8 1.5a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0V4A2.5 2.5 0 0 0 8 1.5Z M3.5 7.5a4.5 4.5 0 0 0 9 0 M8 12v2.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CameraGlyph({ off }: { off: boolean }) {
  return (
    <svg width="15" height="14" viewBox="0 0 18 16" aria-hidden>
      <rect x="1.5" y="3.5" width="10.5" height="9" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 7l4.5-2.5v7L12 9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      {off && <path d="M2 2l13 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

function ScreenGlyph() {
  return (
    <svg width="15" height="14" viewBox="0 0 18 16" aria-hidden>
      <rect x="1.5" y="2" width="15" height="10" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6 14.5h6 M9 5v4.5 M7 7l2-2 2 2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const statusText = { off: "Nobody nearby", connecting: "Joining the call…", live: "On the call", error: "Call trouble" } as const;

export function MicControls() {
  const p = usePresence();
  const v = useVoiceRoom();
  const live = p.status === "live" || p.status === "reconnecting";

  useEffect(() => {
    if (!live) return;
    return onShortcut(MUTE_CODE, () => void toggleMute());
  }, [live]);

  // Esc frees theater view.
  useEffect(() => {
    if (v.theater === "off") return;
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape") voiceRoom.set({ theater: "off" });
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [v.theater]);

  // A notice clears itself after a few seconds.
  useEffect(() => {
    if (!v.notice) return;
    const t = setTimeout(() => voiceRoom.set({ notice: null }), 5000);
    return () => clearTimeout(t);
  }, [v.notice]);

  if (!live) return null;
  const holderName = v.shareHolder ? (v.shareHolder === p.selfId ? "You" : (p.people.find((x) => x.id === v.shareHolder)?.name ?? "Someone")) : null;
  const screenUp = !!v.shareHolder && v.inBoardroom;
  const boardShare = v.shareTarget === "boardroom";
  const micLabel = v.agentHolds ? "Muted while you talk to an agent" : v.muted ? "Unmute (X)" : "Mute (X)";

  return (
    <>
      <div className="vc-wrap">
        <div className="vc-pill" data-status={v.status}>
          <span className="vc-dot" title={statusText[v.status]} aria-label={statusText[v.status]} />
          <button type="button" className={`vc-btn${v.muted ? " is-off" : " is-on"}${v.talking.has(p.selfId ?? "") ? " is-talking" : ""}`} onClick={() => void toggleMute()} title={micLabel} aria-label={micLabel} aria-pressed={!v.muted} tabIndex={-1}>
            {v.muted ? <MicOffGlyph size={14} /> : <MicGlyph />}
          </button>
          <div className="vc-more">
            <button type="button" className={`vc-btn${v.cameraOn ? " is-on" : ""}`} onClick={() => void toggleCamera()} title={v.cameraOn ? "Turn camera off" : "Turn camera on"} aria-pressed={v.cameraOn} tabIndex={-1}>
              <CameraGlyph off={!v.cameraOn} />
            </button>
            {v.inBoardroom && canShareScreen() && (
              <button
                type="button"
                className={`vc-btn vc-share${boardShare ? " is-on" : ""}`}
                // Straight from the click: screen capture needs the user gesture.
                onClick={() => (boardShare ? void stopShare(true) : startShare())}
                disabled={v.status !== "live" && !boardShare}
                title={boardShare ? "Stop sharing" : v.status !== "live" ? "Waiting for the call" : holderName ? `${holderName} is sharing` : "Share your screen on the boardroom display"}
                tabIndex={-1}
              >
                <ScreenGlyph />
                <span>{boardShare ? "Stop" : "Share"}</span>
              </button>
            )}
            {screenUp && (
              <>
                <button type="button" className={`vc-btn vc-text${v.theater === "scene" ? " is-on" : ""}`} onClick={() => voiceRoom.set({ theater: v.theater === "scene" ? "off" : "scene" })} title="Look at the display (Esc to leave)" tabIndex={-1}>
                  Theater
                </button>
                <button type="button" className={`vc-btn vc-text${v.theater === "dom" ? " is-on" : ""}`} onClick={() => voiceRoom.set({ theater: v.theater === "dom" ? "off" : "dom" })} title="Full screen (Esc to leave)" tabIndex={-1}>
                  Full
                </button>
    </>
            )}
            <span className="vc-hint">
              <kbd>X</kbd> mute
            </span>
          </div>
        </div>
        {(v.notice || (holderName && v.inBoardroom)) && <div className="vc-notice">{v.notice ?? `${holderName} ${holderName === "You" ? "are" : "is"} sharing`}</div>}
      </div>
      {/* Outside the pill's transformed box, so `position: fixed` covers the window. */}
      <TheaterOverlay />
    </>
  );
}

/** Theater view's full-screen option: the shared screen as a plain DOM video over the scene. */
function TheaterOverlay() {
  const v = useVoiceRoom();
  const ref = useRef<HTMLVideoElement>(null);
  void v.mediaVersion;
  const track = v.theater === "dom" ? media.screen : null;
  useEffect(() => {
    const el = ref.current;
    if (!el || !track) return;
    el.srcObject = new MediaStream([track]);
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [track]);
  if (!track) return null;
  return (
    <div className="vc-theater" onClick={() => voiceRoom.set({ theater: "off" })}>
      <video ref={ref} muted playsInline autoPlay />
      <span className="vc-theater-hint">Esc or click to leave</span>
    </div>
  );
}
