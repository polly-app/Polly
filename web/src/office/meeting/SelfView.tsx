// Me in the meeting, bottom right while I am in the hall (spec meetings): my own camera in a round
// disc like everyone's over their heads (my initials on my colour while it is off), and under it
// the call's buttons, the way a meeting app has them under the self view:
//
//   (mic)  (camera)  (share screen)
//
// Each is a round button: dark while on, the error red with a slash while off. The mic is the
// office mic (X still mutes); the camera is the call's camera; Share opens the four hall screens
// with what each shows, and picking one shares there straight from the click (getDisplayMedia
// needs the gesture). While I share, it reads "Stop sharing". The rim lights in my colour while I
// talk, as my disc does for everyone else.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { SCREEN_NUMBERS, type ScreenNumber, shareOf } from "../../shared/net";
import { canShareScreen, toggleCamera, toggleMute } from "../voice/lkSession";
import { media, useVoiceRoom } from "../voice/voiceRoomStore";
import { useOnMeetingFloor } from "./CameraDisc";
import { initialsOf } from "./discBadges";
import { isPresent } from "./meetingRules";
import { useMeeting } from "./meetingStore";
import { personColour } from "./personColour";
import { contentLine, screenName } from "./screenRules";
import { nameOf } from "./screenActions";
import { shareToScreen, stopScreenShare } from "./shareToScreen";
import { useRoster } from "./useRoster";

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
const MicIcon = ({ off }: { off: boolean }) => (
  <Svg>
    <path d="M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3Z M6.5 11a5.5 5.5 0 0 0 11 0 M12 16.5v3.5" />
    {off && <path d="M4 4l16 16" strokeWidth="2" />}
  </Svg>
);
const CamIcon = ({ off }: { off: boolean }) => (
  <Svg>
    <path d="M3.5 7.5h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z M15.5 11l5-3v8l-5-3" />
    {off && <path d="M4 4l16 16" strokeWidth="2" />}
  </Svg>
);
const ShareIcon = ({ on }: { on: boolean }) => (
  <Svg>
    <rect x="2.5" y="4" width="19" height="13" rx="2" />
    <path d="M8.5 21h7M12 17v4" />
    {on ? <path d="M9.5 8l5 5M14.5 8l-5 5" /> : <path d="M12 13.5V7.5M9 10.2l3-2.9 3 2.9" />}
  </Svg>
);

/** My camera, mirrored like a mirror, in the round. */
function SelfVideo({ track }: { track: MediaStreamTrack }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [track]);
  return <video ref={ref} className="sv-video" muted playsInline autoPlay />;
}

export function SelfView() {
  const m = useMeeting();
  const v = useVoiceRoom();
  const here = useOnMeetingFloor();
  const { me, who } = useRoster();
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  void v.mediaVersion;
  const view = m.view;
  const inMeeting = !!view && here && (isPresent(view, me) || m.phase !== "off");

  // A click outside, or Esc, closes the screen list.
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setMenu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        e.stopPropagation();
        setMenu(false);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);
  useEffect(() => {
    if (!inMeeting) setMenu(false);
  }, [inMeeting]);

  if (!inMeeting || !view || !me) return null;
  const self = who(me);
  const track = media.selfCamera;
  const cameraOn = v.cameraOn;
  const talking = v.talking.has(me);
  const myScreen = shareOf(view.screens, me);
  const sharingHere = typeof v.shareTarget === "number" || myScreen !== null;
  const canShare = canShareScreen();
  const callUp = v.status === "live";
  const micTitle = v.agentHolds ? "Muted while you talk to the agent" : v.muted ? "Unmute (X)" : "Mute (X)";
  const camTitle = cameraOn ? "Turn camera off" : "Turn camera on";
  const shareTitle = sharingHere ? "Stop sharing" : !canShare ? "Screen sharing isn't available here" : !callUp ? "Joining the call…" : "Share your screen on a hall screen";

  return (
    <div className="sv-self" ref={wrap} aria-label="You in the meeting">
      <div className={`sv-disc${talking ? " is-talking" : ""}`} style={{ ["--sv-colour" as string]: personColour(me) }}>
        {track && cameraOn ? <SelfVideo key={track.id} track={track} /> : <span className="sv-initials">{initialsOf(self.name)}</span>}
        <span className="sv-name">You</span>
      </div>
      <div className="sv-controls" role="toolbar" aria-label="Call controls">
        <button type="button" className={`sv-btn${v.muted ? " is-off" : ""}`} onClick={() => void toggleMute()} title={micTitle} aria-label={micTitle} aria-pressed={!v.muted} tabIndex={-1}>
          <MicIcon off={v.muted} />
        </button>
        <button type="button" className={`sv-btn${cameraOn ? "" : " is-off"}`} onClick={() => void toggleCamera()} title={camTitle} aria-label={camTitle} aria-pressed={cameraOn} tabIndex={-1}>
          <CamIcon off={!cameraOn} />
        </button>
        <button
          type="button"
          className={`sv-btn${sharingHere ? " is-sharing" : ""}`}
          onClick={() => (sharingHere ? stopScreenShare() : setMenu((x) => !x))}
          disabled={!sharingHere && (!canShare || !callUp)}
          title={shareTitle}
          aria-label={shareTitle}
          aria-expanded={menu}
          tabIndex={-1}
        >
          <ShareIcon on={sharingHere} />
        </button>
      </div>
      {menu && !sharingHere && (
        <div className="sv-menu" role="menu" aria-label="Share your screen on">
          <span className="sv-menu-head">Share your screen on</span>
          {SCREEN_NUMBERS.map((n: ScreenNumber) => {
            const c = view.screens[n - 1];
            const taken = c.kind === "share";
            return (
              <button
                key={n}
                type="button"
                role="menuitem"
                className="sv-menu-row"
                disabled={taken}
                tabIndex={-1}
                // Straight from the click: the capture needs the gesture.
                onClick={() => {
                  setMenu(false);
                  shareToScreen(n);
                }}
              >
                <span className="sv-menu-n">{n}</span>
                <span className="sv-menu-text">
                  <b>{n === 1 ? `${screenName(n)} · front` : screenName(n)}</b>
                  <span>{taken ? contentLine(c, me, nameOf) : c.kind === "empty" ? "Free" : `${contentLine(c, me, nameOf)} (goes back after)`}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
