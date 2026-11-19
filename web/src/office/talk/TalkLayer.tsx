// The talk scene's part over the canvas:
//   - the hint over the dock: E to talk to the person in front of the user, or to sit at the desk;
//   - the dip to black (the director drives its opacity);
//   - at the desk: a bar to call someone in (a list of the staff), open the tablet, or stand up,
//     and who is on the way while they walk in;
//   - while talking: the person's name card, low on the left, under their face.
// The HUD (dock and minimap) steps back while the scene is staged, so the shot stays clean.

import { useEffect, useRef } from "react";
import { Face } from "../hub/Face";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { STATE_LABEL } from "../hub/hubState";
import { useHub } from "../hub/hubStore";
import { hubUi, useHubUi } from "../hub/hubUi";
import { agentLevel, useDeskState } from "../interior/deskStore";
import { useTheme } from "../interior/themeStore";
import { callIn, stepBack } from "./talkActions";
import { callUi, useCallUi } from "./callUi";
import { talkFade } from "./talkFade";
import { useTalkHint } from "./talkHint";
import { useTalk } from "./useTalk";
import "../ui/puffy.css";
import "./talk.css";

function Key({ children }: { children: string }) {
  return <kbd className="talk-key">{children}</kbd>;
}

/** What a person is doing, in a few words. */
function doing(a: Agent): string {
  if (a.role === "chief") return a.name === "Chief of Staff" ? "Plans the work and briefs the team" : "Chief of Staff";
  if (a.state === "working" && a.currentTask) return a.currentTask;
  return STATE_LABEL[a.state];
}

function Hint() {
  const hint = useTalkHint();
  const avatarOf = useAgentAvatars();
  const { data } = useHub();
  if (!hint) return null;
  if (hint.kind === "desk")
    return (
      <div className="talk-hint" role="status">
        <Key>E</Key>
        <span>Sit at your desk</span>
      </div>
    );
  const agent = data.agents.find((a) => a.id === hint.agentId);
  return (
    <div className="talk-hint" role="status">
      <Key>E</Key>
      {agent && <Face avatar={avatarOf(agent)} size="xs" />}
      <span>
        Talk to <b>{hint.name}</b>
      </span>
      {hint.role && <span className="talk-hint-sub">{hint.role}</span>}
    </div>
  );
}

function CallList({ onPick }: { onPick(id: string): void }) {
  const { data } = useHub();
  const desks = useDeskState();
  const avatarOf = useAgentAvatars();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const floorOf = (a: Agent) => (a.role === "chief" ? 27 : (agentLevel(desks, a.id) ?? 99));
  // The Chief first (on this floor), then everyone by floor and name.
  const rank = (a: Agent) => (a.role === "chief" ? 0 : floorOf(a));
  const people = [...data.agents].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return (
    <div className="talk-call" role="dialog" aria-label="Call someone in">
      <div className="talk-call-head">
        <span>Call someone in</span>
        <span className="talk-call-note">They come up and take the chair across your desk.</span>
      </div>
      <div className="talk-call-list" role="list">
        {people.length === 0 && <p className="talk-call-empty">Nobody works here yet.</p>}
        {people.map((a, i) => {
          const level = floorOf(a);
          const where = a.role === "chief" ? "This floor" : level < 99 ? `Floor ${level}` : "No desk yet";
          const away = a.state === "offline";
          return (
            <button key={a.id} ref={i === 0 ? first : undefined} type="button" role="listitem" className="talk-call-row" onClick={() => onPick(a.id)}>
              <Face avatar={avatarOf(a)} size="sm" />
              <span className="talk-call-who">
                <span className="talk-call-name">{a.name}</span>
                <span className="talk-call-what">{doing(a)}</span>
              </span>
              <span className="talk-call-where" data-warn={away || undefined}>
                {away ? "Offline" : where}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DeskBar() {
  const talk = useTalk();
  const ui = useHubUi();
  const call = useCallUi();
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  if (!talk.desk || ui.open) return null;
  const coming = talk.phase === "on" && !talk.arrived ? data.agents.find((a) => a.id === talk.agentId) : undefined;
  if (coming)
    return (
      <div className="talk-bar" role="status">
        <Face avatar={avatarOf(coming)} size="xs" />
        <span className="talk-bar-label">
          <b>{coming.name}</b> is on the way
        </span>
        <button type="button" className="talk-btn" onClick={stepBack}>
          Never mind <Key>Esc</Key>
        </button>
      </div>
    );
  if (talk.phase !== "off") return null;
  return (
    <>
      {call.open && (
        <CallList
          onPick={(id) => {
            callUi.close();
            callIn(id);
          }}
        />
      )}
      <div className="talk-bar">
        <span className="talk-bar-label">At your desk</span>
        <button type="button" className="talk-btn talk-btn-primary" aria-expanded={call.open} onClick={() => callUi.toggle()}>
          Call someone in
        </button>
        <button type="button" className="talk-btn" onClick={() => hubUi.open()}>
          Tablet <Key>Tab</Key>
        </button>
        <button type="button" className="talk-btn" onClick={stepBack}>
          Stand up <Key>Esc</Key>
        </button>
      </div>
    </>
  );
}

/** Low on the left, under the face: who this is and what they are on. */
function NameCard() {
  const talk = useTalk();
  const ui = useHubUi();
  const { data } = useHub();
  const agent = data.agents.find((a) => a.id === talk.agentId);
  if (!agent || talk.phase !== "on" || !talk.arrived || !ui.open || ui.layout !== "talk") return null;
  const chief = agent.role === "chief";
  const task = chief ? "" : agent.currentTask;
  // The Chief's line says what it does unless its name already does.
  const sub = chief ? (agent.name === "Chief of Staff" ? "Plans the work and briefs the team" : "Chief of Staff") : STATE_LABEL[agent.state];
  return (
    <div className="talk-card">
      <span className="talk-card-name">{agent.name}</span>
      <span className="talk-card-sub">
        {sub}
        {task ? ` · ${task}` : ""}
      </span>
    </div>
  );
}

export function TalkLayer() {
  const theme = useTheme();
  const talk = useTalk();
  const staged = talk.phase !== "off" || talk.desk;
  const talking = talk.phase === "on" || talk.phase === "out";
  // The HUD and the floating name tags step back while the scene is staged.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("polly-staged", staged);
    root.classList.toggle("polly-talking", talking);
    return () => {
      root.classList.remove("polly-staged");
      root.classList.remove("polly-talking");
    };
  }, [staged, talking]);
  return (
    <div className="talk pf" data-theme={theme}>
      {!staged && <Hint />}
      <DeskBar />
      <NameCard />
      <div className="talk-fade" ref={talkFade.attach} aria-hidden />
    </div>
  );
}
