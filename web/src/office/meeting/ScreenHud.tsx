// The hall screens on screen (spec meeting-screens), inside the meeting's HUD:
//  - the hint, over the dock: "F Screen 1 · Ada's screen" while I walk up to a screen or look at it
//    from my seat (screenPrompt.ts sets which one, 5 times a second)
//  - the F menu at that screen: Share my screen here (or who is sharing), Stop sharing, Full view;
//    for the host Clear and Move to screen N
//  - the full view: what the screen shows, large, in a card under the top edge with a close button
//    in its corner, leaving the lower part of the window to the room, so the camera discs stay in
//    view (seated, the camera turns to the faces across the table). Esc closes it.

import { type ReactNode, useEffect, useRef } from "react";
import type { ScreenNumber } from "../../shared/net";
import { Face } from "../hub/Face";
import { useHubUi } from "../hub/hubUi";
import { media, useVoiceRoom } from "../voice/voiceRoomStore";
import { useMeeting } from "./meetingStore";
import { closeFullView, closeScreenMenu, menuItems, runMenuItem } from "./screenActions";
import { contentLine, type MenuItem, type MenuItemId, possessive, screenName } from "./screenRules";
import { startScreenPrompt } from "./screenPrompt";
import { useScreenUi, screenUi } from "./screenUi";
import { called, useRoster } from "./useRoster";

// --- Icons (18 px, 1.6 px strokes, currentColor) -------------------------------------------------

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
);
const ICONS: Record<MenuItemId, ReactNode> = {
  share: (
    <Svg>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8.5 21h7M12 17v4M12 13.5V7.5M9 10.2l3-2.9 3 2.9" />
    </Svg>
  ),
  stop: (
    <Svg>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8.5 21h7M12 17v4M9.5 8l5 5M14.5 8l-5 5" />
    </Svg>
  ),
  full: (
    <Svg>
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    </Svg>
  ),
  clear: (
    <Svg>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8.5 21h7M12 17v4" />
      <path d="M8 10.5h8" />
    </Svg>
  ),
  move: (
    <Svg>
      <path d="M7 7h12l-3-3M17 17H5l3 3" />
    </Svg>
  ),
  show: (
    <Svg>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </Svg>
  ),
};
const CloseGlyph = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

// --- The hint ------------------------------------------------------------------------------------

function ScreenHint() {
  const ui = useScreenUi();
  const m = useMeeting();
  const hub = useHubUi();
  const { me, who } = useRoster();
  if (ui.near === null || ui.menu !== null || ui.full !== null || hub.open || !m.view) return null;
  const c = m.view.screens[ui.near - 1];
  return (
    <div className="ms-hint" aria-live="polite">
      <kbd className="ms-kbd">F</kbd>
      <span className="ms-hint-name">{screenName(ui.near)}</span>
      <span className="ms-hint-sep" aria-hidden />
      <span className="ms-hint-what">{contentLine(c, me, (id) => who(id).name)}</span>
    </div>
  );
}

// --- The menu ------------------------------------------------------------------------------------

/** The screen's face in the menu header: the sharer's portrait, or a small screen tile. */
function ContentFace({ n }: { n: ScreenNumber }) {
  const m = useMeeting();
  const { who } = useRoster();
  const c = m.view?.screens[n - 1];
  if (c?.kind === "share") return <Face avatar={who(c.holder).avatar} size="sm" />;
  return (
    <span className="ms-tile" aria-hidden>
      {n}
    </span>
  );
}

function MoveChips({ n, item }: { n: ScreenNumber; item: MenuItem }) {
  const m = useMeeting();
  return (
    <span className="ms-chips" role="group" aria-label="Move to">
      {([1, 2, 3, 4] as const).map((to) => {
        const there = m.view?.screens[to - 1];
        const label = to === n ? `Screen ${to}, this one` : `Screen ${to}${there && there.kind !== "empty" ? ", swaps with what is there" : ""}`;
        return (
          <button key={to} type="button" className="ms-chip" data-here={to === n || undefined} data-full={(there && there.kind !== "empty") || undefined} disabled={!item.enabled || to === n} tabIndex={-1} aria-label={label} title={label} onClick={() => runMenuItem(n, item, to)}>
            {to}
          </button>
        );
      })}
    </span>
  );
}

function ScreenMenu() {
  const ui = useScreenUi();
  const m = useMeeting();
  const v = useVoiceRoom();
  const hub = useHubUi();
  const { me, who } = useRoster();
  void v.shareTarget;
  if (ui.menu === null || !m.view || hub.open) return null;
  const n = ui.menu;
  const items = menuItems(n);
  const c = m.view.screens[n - 1];
  const hostAt = items.findIndex((i) => i.id === "clear" || i.id === "move" || i.id === "show");
  const row = items[ui.row];
  return (
    <div className="ms-menu" role="menu" aria-label={screenName(n)}>
      <header className="ms-menu-head">
        <ContentFace n={n} />
        <div className="ms-menu-titles">
          <span className="ms-menu-kicker">{screenName(n)}</span>
          <span className="ms-menu-title">{contentLine(c, me, (id) => who(id).name)}</span>
        </div>
        <button type="button" className="ms-icon-btn" tabIndex={-1} aria-label="Close" title="Close (Esc)" onClick={closeScreenMenu}>
          <CloseGlyph />
        </button>
      </header>
      <div className="ms-menu-rows">
        {items.map((item, i) => (
          <div key={item.id} className="ms-menu-group">
            {i === hostAt && <span className="ms-menu-label">Host</span>}
            <div
              role="menuitem"
              aria-disabled={!item.enabled || undefined}
              className="ms-row"
              data-id={item.id}
              data-on={(ui.row === i && item.enabled) || undefined}
              data-primary={(item.id === "share" && item.enabled) || undefined}
              onPointerEnter={() => item.enabled && screenUi.set({ row: i })}
              onClick={() => item.id !== "move" && runMenuItem(n, item)}
            >
              <span className="ms-row-icon">{ICONS[item.id]}</span>
              <span className="ms-row-text">
                <b>{item.label}</b>
                {item.note && <small>{item.note}</small>}
              </span>
              {item.id === "move" && <MoveChips n={n} item={item} />}
            </div>
          </div>
        ))}
      </div>
      <footer className="ms-menu-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> choose
        </span>
        {items.some((i) => i.enabled) && <span>{row?.id === "move" ? <><kbd>1</kbd>–<kbd>4</kbd> move</> : <><kbd>Enter</kbd> select</>}</span>}
        <span>
          <kbd>Esc</kbd> close
        </span>
      </footer>
    </div>
  );
}

// --- The full view -------------------------------------------------------------------------------

/** The share's own track in a <video> (the same track the screen draws, no second subscription). */
function ShareVideo({ track }: { track: MediaStreamTrack }) {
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
  return <video ref={ref} className="ms-video" muted playsInline autoPlay />;
}

function FullView() {
  const ui = useScreenUi();
  const m = useMeeting();
  const v = useVoiceRoom();
  const { me, who } = useRoster();
  void v.mediaVersion;
  if (ui.full === null || !m.view) return null;
  const n = ui.full;
  const c = m.view.screens[n - 1];
  if (c.kind === "empty") return null;
  const person = c.kind === "share" ? who(c.holder) : null;
  const track = c.kind === "share" ? (media.shares.get(c.holder) ?? null) : null;
  const mine = c.kind === "share" && c.holder === me;
  const title = c.kind === "share" ? (mine ? "Your screen" : `${possessive(person!.name)} screen`) : c.title;
  return (
    <div className="ms-full" role="dialog" aria-label={`${title}, full view`}>
      <section className="ms-full-card">
        <header className="ms-full-head">
          {person ? <Face avatar={person.avatar} size="sm" /> : <span className="ms-tile">{n}</span>}
          <div className="ms-full-titles">
            <span className="ms-full-title">{title}</span>
            <span className="ms-full-meta">
              {screenName(n)} · {m.view.title}
              {person && !mine ? ` · Shared by ${called(person)}` : ""}
            </span>
          </div>
          <div className="ms-full-actions">
            {mine && (
              <button type="button" className="mt-btn" tabIndex={-1} onClick={() => runMenuItem(n, { id: "stop", label: "", note: null, enabled: true })}>
                Stop sharing
              </button>
            )}
            <button type="button" className="mt-btn ms-close" tabIndex={-1} onClick={closeFullView} aria-label="Close full view">
              <CloseGlyph />
              Close
              <kbd>Esc</kbd>
            </button>
          </div>
        </header>
        <div className="ms-stage">
          {c.kind === "share" ? (
            track ? (
              <ShareVideo track={track} />
            ) : (
              <p className="ms-stage-wait">Connecting to {mine ? "your" : possessive(person!.name)} screen…</p>
            )
          ) : (
            <BoardFull boardId={c.boardId} title={c.title} />
          )}
        </div>
      </section>
    </div>
  );
}

/** A board in full view. `meeting-agent` draws boards; until then the board's title. */
let boardView: ((p: { boardId: string; title: string }) => ReactNode) | null = null;
/** For `meeting-agent`: how a board draws in the full view. */
export const registerBoardView = (view: (p: { boardId: string; title: string }) => ReactNode) => {
  boardView = view;
};
function BoardFull(p: { boardId: string; title: string }) {
  if (boardView) return <>{boardView(p)}</>;
  return <p className="ms-stage-wait">{p.title}</p>;
}

export function ScreenHud() {
  useEffect(() => startScreenPrompt(), []);
  // While a full view is open the minimap steps back, so the faces in the lower corners stay clear.
  const { full } = useScreenUi();
  useEffect(() => {
    if (full === null) return;
    document.body.dataset.meetingFull = "";
    return () => void delete document.body.dataset.meetingFull;
  }, [full]);
  return (
    <>
      <FullView />
      <ScreenMenu />
      <ScreenHint />
    </>
  );
}
