// The meeting on screen, outside the tablet:
//  - top right, cards: "Ada invited you to Weekly sync" (Join, Not now); for the host, each ask
//    to join (Let in, Not now)
//  - top left, the meeting panel (MeetingPanel.tsx): people, the meeting chat with @asks to the
//    agent, the screens, the seat keys while seated, and the host's brief and End
//  - over the dock, at a hall doorway for someone not invited: "Meeting in progress", Ask to join (E)
//  - a short notice ("All 11 seats are taken…") that clears itself
//  - over the dock while seated with an agent in, the hold-T hint (AgentVoiceHint.tsx)
//  - bottom right while in the hall, me: my camera disc and the mic, camera and share buttons (SelfView.tsx)

import { useEffect } from "react";
import { Face } from "../hub/Face";
import { hubUi } from "../hub/hubUi";
import { useAgentRoom } from "./agentStore";
import { joinMeeting } from "./joinMeeting";
import { meetingApi } from "./meetingApi";
import { MeetingPanel } from "./MeetingPanel";
import { inviteShows, roleOf } from "./meetingRules";
import { meetingStore, useMeeting } from "./meetingStore";
import { ScreenHud } from "./ScreenHud";
import { AgentVoiceHint } from "./AgentVoiceHint";
import { LiveCaptions, NotesCard } from "./NotesCard";
import { SelfView } from "./SelfView";
import { useRoster } from "./useRoster";
import "./meeting.css";

function InviteCard() {
  const m = useMeeting();
  const { me, who } = useRoster();
  const view = m.view;
  if (!view || !inviteShows(view, me, m.hiddenFor, m.joining)) return null;
  const host = who(view.hostId);
  const here = view.present.length;
  return (
    <div className="mt-card" role="dialog" aria-label={`${host.name} invited you to ${view.title}`}>
      <div className="mt-card-body">
        <Face avatar={host.avatar} size="md" />
        <div className="mt-card-text">
          <span className="mt-card-kicker">Meeting invite</span>
          <p className="mt-card-line">
            <b>{host.name}</b> invited you to
          </p>
          <p className="mt-card-title">{view.title}</p>
          <p className="mt-card-meta">Meeting floor · {here === 0 ? "Nobody in the hall yet" : `${here} in the hall`}</p>
        </div>
      </div>
      <div className="mt-card-actions">
        <button type="button" className="mt-btn" tabIndex={-1} onClick={() => meetingStore.set({ hiddenFor: view.id })}>
          Not now
        </button>
        <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => void joinMeeting()}>
          Join
        </button>
      </div>
    </div>
  );
}

function AskCards() {
  const m = useMeeting();
  const { me, who } = useRoster();
  if (!m.view || roleOf(m.view, me) !== "host" || m.asks.length === 0) return null;
  return (
    <>
      {m.asks.slice(-3).map((a) => (
        <div key={a.id} className="mt-card" role="dialog" aria-label={`${a.name} asks to join`}>
          <div className="mt-card-body">
            <Face avatar={who(a.id).avatar} size="md" />
            <div className="mt-card-text">
              <span className="mt-card-kicker">At the hall doors</span>
              <p className="mt-card-line">
                <b>{a.name}</b> asks to join
              </p>
              <p className="mt-card-meta">{m.view!.title}</p>
            </div>
          </div>
          <div className="mt-card-actions">
            <button type="button" className="mt-btn" tabIndex={-1} onClick={() => meetingApi.notNow(a.id)}>
              Not now
            </button>
            <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => meetingApi.letIn(a.id)}>
              Let in
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

/** The host: a guest suggests context for the agent ("Suggest context"). */
function SuggestCards() {
  const m = useMeeting();
  const room = useAgentRoom();
  const { me, who } = useRoster();
  if (!m.view || roleOf(m.view, me) !== "host" || room.suggestions.length === 0) return null;
  return (
    <>
      {room.suggestions.slice(-2).map((s) => (
        <div key={s.from} className="mt-card" role="dialog" aria-label={`${s.name} suggests context`}>
          <div className="mt-card-body">
            <Face avatar={who(s.from).avatar} size="md" />
            <div className="mt-card-text">
              <span className="mt-card-kicker">Context for {m.view!.agent?.name ?? "the agent"}</span>
              <p className="mt-card-line">
                <b>{s.name}</b> suggests
              </p>
              <p className="mt-card-quote">{s.note}</p>
            </div>
          </div>
          <div className="mt-card-actions">
            <button type="button" className="mt-btn" tabIndex={-1} onClick={() => meetingApi.dismissSuggestion(s.from)}>
              Ignore
            </button>
            <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => hubUi.open("meetings")}>
              Add context
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

function GatePrompt() {
  const m = useMeeting();
  const { who } = useRoster();
  if (!m.atGate || !m.view) return null;
  const host = who(m.view.hostId);
  const asked = m.askedAt !== null;
  return (
    <div className="mt-gate" role="status">
      <div className="mt-gate-text">
        <b>Meeting in progress</b>
        <span>{asked ? `Asked ${host.name} to let you in` : `${m.view.title} · Hosted by ${host.name}`}</span>
      </div>
      {!asked && (
        <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => meetingApi.askJoin()}>
          <kbd>E</kbd> Ask to join
        </button>
      )}
    </div>
  );
}

function Notice() {
  const { notice } = useMeeting();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => meetingStore.set({ notice: null }), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  return notice ? <div className="mt-notice">{notice}</div> : null;
}

/** An ask I sent that the host did not answer in a while can be sent again. */
function useAskExpiry() {
  const { askedAt } = useMeeting();
  useEffect(() => {
    if (askedAt === null) return;
    const t = setTimeout(() => meetingStore.set({ askedAt: null }), 20_000);
    return () => clearTimeout(t);
  }, [askedAt]);
}

export function MeetingHud() {
  useAskExpiry();
  return (
    <div className="mt-hud pf">
      <div className="mt-cards">
        <InviteCard />
        <AskCards />
        <SuggestCards />
      </div>
      <MeetingPanel />
      <GatePrompt />
      <ScreenHud />
      <AgentVoiceHint />
      <SelfView />
      <LiveCaptions />
      <NotesCard />
      <Notice />
    </div>
  );
}
