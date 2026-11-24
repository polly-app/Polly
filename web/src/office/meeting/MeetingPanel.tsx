// The meeting panel, top left of the HUD, while I am in the meeting, on my way, or hosting it:
// the title and how long it runs, "Agent in this meeting" while the host's agent is in, then three
// tabs (spec meeting-agent):
//
//   People   who is in the hall (the face of whoever talks ringed in their colour), and the agent
//   Chat     the meeting chat: everyone present sees every line; a line starting with @Name asks
//            the agent (Tab completes the name), its answer comes back as a line from it, and an
//            ask waiting its turn says "Queued"
//   Screens  what each of the four screens shows
//
// and below them the seat keys while seated, and the host's Invite and End.
//
// Voice (spec meeting-agent-voice): the agent's line says "Listening to Theo", "Speaking" and so
// on, and while seated it has a Hold to talk button (the T key's twin: press and hold, let go to
// finish). Spoken lines in the chat read "Theo to Ava" and carry "Spoken".

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type ChatLine, CHAT_MAX, SCREEN_NUMBERS } from "../../shared/net";
import { Face } from "../hub/Face";
import { hubUi } from "../hub/hubUi";
import { useVoiceRoom } from "../voice/voiceRoomStore";
import { AGENT_COLOUR, agentTagState, chatHint, holdable, lineKind, mentionFor, voiceHint } from "./agentRules";
import { holdToAsk, letGo } from "./agentFloor";
import { agentRoom, askWords, FOCUS_CHAT, useAgentRoom } from "./agentStore";
import { joinMeeting, takeSeat } from "./joinMeeting";
import { meetingApi } from "./meetingApi";
import { isPresent, roleOf, runningFor, seatOf } from "./meetingRules";
import { meetingStore, type SeatLook, useMeeting } from "./meetingStore";
import { personColour } from "./personColour";
import { contentLine, screenName, sharesLine } from "./screenRules";
import { useScreenUi } from "./screenUi";
import { useNotes } from "./notesStore";
import "./notes.css";
import { called, useRoster } from "./useRoster";

const LOOKS: { look: SeatLook; key: string; label: string }[] = [
  { look: 1, key: "1", label: "Screen 1" },
  { look: 2, key: "2", label: "Screen 2" },
  { look: 3, key: "3", label: "Screen 3" },
  { look: 4, key: "4", label: "Screen 4" },
  { look: 0, key: "0", label: "Table" },
];

function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

export function MeetingPanel() {
  const m = useMeeting();
  const room = useAgentRoom();
  const { me, who } = useRoster();
  const view = m.view;
  const role = roleOf(view, me);
  const here = isPresent(view, me);
  const ui = useScreenUi();
  const shows = !!view && (here || m.joining || m.phase !== "off" || role === "host");
  const now = useMinute(shows);
  // Enter (seatKeys.ts) opens the chat and puts the box in focus.
  useEffect(() => {
    const open = () => agentRoom.set({ tab: "chat", unread: 0 });
    addEventListener(FOCUS_CHAT, open);
    return () => removeEventListener(FOCUS_CHAT, open);
  }, []);
  // The full view takes the top of the window; the faces are in the room below it.
  if (!view || !shows || ui.full !== null) return null;
  const seat = seatOf(view, me);
  const host = who(view.hostId);
  const agent = view.agent;
  const tab = room.tab;

  let status: React.ReactNode;
  if (m.phase === "walk") status = <span className="mt-panel-status">Walking to your seat · <kbd>Esc</kbd> stop</span>;
  else if (m.phase === "sit") status = <span className="mt-panel-status">Sitting down…</span>;
  else if (m.phase === "rise") status = <span className="mt-panel-status">Standing up…</span>;
  else if (m.joining) status = <span className="mt-panel-status">On the way to the Meeting floor…</span>;
  else status = null;

  const setTab = (t: typeof tab) => agentRoom.set({ tab: t, unread: t === "chat" ? 0 : room.unread });

  return (
    <aside className="mt-panel" data-tab={tab} aria-label={`Meeting: ${view.title}`}>
      <header className="mt-panel-head">
        <span className="mt-panel-kicker">{role === "host" ? "You're hosting" : `Hosted by ${host.name}`}</span>
        <span className="mt-panel-time">{runningFor(view.startedAt, now)}</span>
      </header>
      <h2 className="mt-panel-title">{view.title}</h2>
      {agent && <AgentLine />}
      <TranscriptLine />

      <div className="mt-tabs" role="tablist" aria-label="Meeting">
        {(role === "host" && view.transcript ? (["people", "chat", "screens", "transcript"] as const) : (["people", "chat", "screens"] as const)).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className="mt-tab" data-on={tab === t || undefined} tabIndex={-1} onClick={() => setTab(t)}>
            {t === "people" ? `People ${view.present.length}` : t === "chat" ? "Chat" : t === "screens" ? "Screens" : "Transcript"}
            {t === "chat" && room.unread > 0 && tab !== "chat" && <span className="mt-tab-count">{room.unread > 9 ? "9+" : room.unread}</span>}
          </button>
        ))}
      </div>

      {tab === "people" && <PeopleTab />}
      {tab === "transcript" && <TranscriptTab />}
      {tab === "chat" && <ChatTab />}
      {tab === "screens" && (
        <div className="mt-screens">
          {SCREEN_NUMBERS.map((n) => (
            <div key={n} className="mt-screen-row">
              <span className="mt-screen-num" aria-hidden>
                {n}
              </span>
              <span className="mt-row-text">
                <b>{screenName(n)}</b>
                <small>{contentLine(view.screens[n - 1], me, (id) => who(id).name)}</small>
              </span>
            </div>
          ))}
        </div>
      )}

      {status}

      {m.phase === "seated" && (
        <div className="mt-keys" role="group" aria-label="Look at">
          {LOOKS.map((l) => (
            <button key={l.look} type="button" className="mt-key" data-on={m.look === l.look || undefined} tabIndex={-1} onClick={() => meetingStore.set({ look: l.look })}>
              <kbd>{l.key}</kbd>
              {l.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-panel-actions">
        {!here && !m.joining && m.phase === "off" && (
          <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={() => void joinMeeting()}>
            Go to the meeting
          </button>
        )}
        {here && m.phase === "off" && seat !== null && (
          <button type="button" className="mt-btn is-primary" tabIndex={-1} onClick={takeSeat}>
            Take your seat
          </button>
        )}
        {m.phase === "seated" && (
          <button type="button" className="mt-btn" tabIndex={-1} onClick={() => meetingStore.set({ phase: "rise", look: 0 })}>
            Stand up <kbd>Esc</kbd>
          </button>
        )}
        <button type="button" className="mt-btn" tabIndex={-1} onClick={() => hubUi.open("meetings")}>
          {role === "host" ? (agent ? "Brief" : "Brief and agent") : "Details"}
        </button>
        {role === "host" && <EndButton />}
      </div>
    </aside>
  );
}

const LinesGlyph = () => (
  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
    <path d="M2.5 4.5h11M2.5 8h7.5M2.5 11.5h9" />
  </svg>
);

/**
 * "Transcript on" (spec meeting-notes): while the agent is in and captions run, everyone sees it,
 * with "Stop my captions" (and, stopped, "Your captions are off" with Resume). While the meeting
 * waits for its notes, the line says so.
 */
function TranscriptLine() {
  const m = useMeeting();
  const { me, who } = useRoster();
  const view = m.view!;
  const agent = view.agent;
  if (view.endingAt !== null && agent)
    return (
      <div className="mt-transcript" data-ending role="status">
        <LinesGlyph />
        <span className="mt-transcript-text">
          <b>Meeting ended</b>
          <small>{agent.name} is writing the notes</small>
        </span>
      </div>
    );
  if (!view.transcript) return null;
  const host = view.hostId === me;
  const off = !!me && view.noCaptions.includes(me);
  const present = isPresent(view, me);
  return (
    <div className="mt-transcript" data-off={off || undefined}>
      <LinesGlyph />
      <span className="mt-transcript-text">
        <b>{off ? "Transcript on · your captions are off" : "Transcript on"}</b>
        <small>{host ? (view.liveCaptions ? "Live captions on for everyone" : "Captions go to your record") : `Captions go to ${who(view.hostId).name}'s notes`}</small>
      </span>
      {(present || host) && (
        <button type="button" className="mt-transcript-btn" tabIndex={-1} onClick={() => meetingApi.stopCaptions(!off)}>
          {off ? "Resume" : "Stop my captions"}
        </button>
      )}
    </div>
  );
}

/** Host: what the transcript has so far (the room's caption lines this page got). */
function TranscriptTab() {
  const n = useNotes();
  const view = useMeeting().view!;
  const log = useRef<HTMLDivElement>(null);
  const lines = n.meetingId === view.id ? n.captions : [];
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines.length]);
  return (
    <div ref={log} className="mt-captions-log">
      {lines.length === 0 ? (
        <p className="mt-panel-quiet">Lines show here as people speak. Each goes into the meeting's record for the notes.</p>
      ) : (
        lines.map((c, i) => (
          <div key={`${c.at}-${i}`} className="mt-caption">
            <span className="mt-caption-head">
              <b>{c.name}</b>
              <time>{clock(c.at)}</time>
            </span>
            <span>{c.text}</span>
          </div>
        ))
      )}
    </div>
  );
}

/** The agent in the panel: its state in words, and the hold-to-talk button while seated. */
function AgentLine() {
  const m = useMeeting();
  const room = useAgentRoom();
  const { me, who } = useRoster();
  const agent = m.view!.agent!;
  const tag = agentTagState(agent.words, room.floor ? (room.floor === me ? "you" : who(room.floor).name) : null);
  const hint = voiceHint({ view: m.view, me, seated: m.phase === "seated", floor: room.floor, heldSince: null, now: 0, nameOf: (id) => who(id).name });
  const mine = room.floor !== null && room.floor === me;
  return (
    <div className="mt-panel-agent" data-state={tag.state}>
      <Face avatar={agent.look} size="sm" />
      <span className="mt-panel-agent-text">
        <small>Agent in this meeting</small>
        <b>
          {agent.name} <span className="mt-panel-agent-state" data-state={tag.state} data-busy={tag.state === "busy" || tag.state === "thinking" || undefined}>{tag.text}</span>
        </b>
      </span>
      {hint && holdable(hint) && (
        <button
          type="button"
          className="mt-hold"
          data-on={mine || undefined}
          tabIndex={-1}
          aria-label={`Hold to talk to ${agent.name}`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            holdToAsk();
          }}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onLostPointerCapture={letGo}
          onContextMenu={(e) => e.preventDefault()}
        >
          <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
            <path d="M8 1.75a2.25 2.25 0 0 0-2.25 2.25v4a2.25 2.25 0 0 0 4.5 0V4A2.25 2.25 0 0 0 8 1.75Z" fill="currentColor" />
            <path d="M3.75 7.5a4.25 4.25 0 0 0 8.5 0M8 11.75v2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          {mine ? "Listening" : "Hold to talk"}
        </button>
      )}
    </div>
  );
}

function PeopleTab() {
  const m = useMeeting();
  const v = useVoiceRoom();
  const { me, who } = useRoster();
  const view = m.view!;
  const here = isPresent(view, me);
  const seat = seatOf(view, me);
  const away = view.invited.filter((id) => !view.present.some((p) => p.id === id)).length;
  const shares = sharesLine(view, me, (id) => who(id).name);
  const floor = useAgentRoom().floor;
  return (
    <>
      <div className="mt-panel-people">
        {view.present.length === 0 ? (
          <span className="mt-panel-quiet">Nobody in the hall yet</span>
        ) : (
          view.present.slice(0, 11).map((p) => {
            const person = who(p.id);
            // Talking to the agent: ringed in the agent's colour (meeting-agent-voice).
            const toAgent = floor === p.id;
            const talking = v.talking.has(p.id) || toAgent;
            return (
              <span key={p.id} className="mt-panel-face" data-talking={talking || undefined} style={{ "--mt-person": toAgent ? AGENT_COLOUR : personColour(p.id) } as React.CSSProperties} title={`${called(person)}${toAgent ? ", talking to the agent" : talking ? ", talking" : ""}`}>
                <Face avatar={person.avatar} size="sm" />
              </span>
            );
          })
        )}
      </div>
      <p className="mt-panel-quiet">
        {view.present.length} in the hall{away > 0 ? ` · ${away} on the way` : ""}
        {here && seat === null ? " · You're standing" : ""}
      </p>
      {shares && <p className="mt-panel-share">Sharing: {shares}</p>}
    </>
  );
}

const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** A line's text, with the @Name at the start of an ask drawn as a mention. */
function LineText({ line, agentName }: { line: ChatLine; agentName: string | null }) {
  if (line.kind === "ask" && agentName && line.text.trimStart().toLowerCase().startsWith(`@${agentName.toLowerCase()}`)) {
    const rest = line.text.trimStart().slice(agentName.length + 1);
    return (
      <p className="mt-line-text">
        <span className="mt-mention">@{agentName}</span>
        {rest}
      </p>
    );
  }
  return <p className="mt-line-text">{line.text}</p>;
}

function ChatTab() {
  const m = useMeeting();
  const room = useAgentRoom();
  const { me, who } = useRoster();
  const view = m.view!;
  const agent = view.agent;
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const present = isPresent(view, me) || view.hostId === me;

  // New lines scroll into view (unless I scrolled up to read).
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [room.chat.length]);
  useEffect(() => {
    if (room.unread) agentRoom.set({ unread: 0 });
  }, [room.unread]);
  // Enter while seated lands here.
  useEffect(() => {
    const focus = () => requestAnimationFrame(() => box.current?.focus());
    addEventListener(FOCUS_CHAT, focus);
    return () => removeEventListener(FOCUS_CHAT, focus);
  }, []);
  useEffect(() => {
    if (!room.note) return;
    const t = setTimeout(() => agentRoom.set({ note: null }), 6000);
    return () => clearTimeout(t);
  }, [room.note]);

  const mention = mentionFor(text, agent?.name ?? null);
  const send = () => {
    const line = text.trim();
    if (!line) return;
    const ok = lineKind(line, view) === "ask" ? meetingApi.ask(line) : meetingApi.chat(line);
    if (ok) setText("");
    else agentRoom.set({ note: "Not connected. Your line was not sent." });
  };

  return (
    <div className="mt-chat">
      <div
        ref={log}
        className="mt-chat-log"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {room.chat.length === 0 && (
          <p className="mt-chat-empty">{agent ? `Say something to everyone, or ask ${agent.name}: start with @${agent.name}.` : "Lines here go to everyone in the meeting."}</p>
        )}
        {room.chat.map((line, i) => {
          const prev = room.chat[i - 1];
          const joined = !!prev && prev.from === line.from && prev.kind === line.kind && !!prev.voice === !!line.voice && line.at - prev.at < 120_000 && line.kind !== "agent" && !line.voice;
          const mine = line.from === me;
          const words = line.kind === "ask" ? askWords(room.status[line.askId ?? line.id]) : null;
          const avatar = line.kind === "agent" ? (agent?.look ?? null) : who(line.from).avatar;
          // A line the room writes itself ("Maya showed the agent screen 2", meeting-notes).
          if (line.kind === "note")
            return (
              <p key={line.id} className="mt-line-note">
                <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                  <path d="M1.5 8S3.8 3.8 8 3.8 14.5 8 14.5 8 12.2 12.2 8 12.2 1.5 8 1.5 8Z" />
                  <circle cx="8" cy="8" r="1.9" />
                </svg>
                {line.text}
                <time>{clock(line.at)}</time>
              </p>
            );
          return (
            <div key={line.id} className="mt-line" data-kind={line.kind} data-joined={joined || undefined}>
              {!joined && <span className="mt-line-face">{avatar && <Face avatar={avatar} size="sm" />}</span>}
              <div className="mt-line-body">
                {!joined && (
                  <div className="mt-line-head">
                    <b>{mine ? "You" : line.name}</b>
                    {line.kind === "ask" && line.voice && agent && <span className="mt-line-to">to {agent.name}</span>}
                    {line.kind === "agent" && <span className="mt-line-tag">Agent</span>}
                    {line.voice && <span className="mt-line-spoken">Spoken</span>}
                    <time>{clock(line.at)}</time>
                  </div>
                )}
                <LineText line={line} agentName={agent?.name ?? null} />
                {words && <span className="mt-line-state">{words}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {room.note && (
        <p className="mt-chat-note" role="status">
          {room.note}
        </p>
      )}
      {present ? (
        <form
          className="mt-chat-box"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <input
            ref={box}
            value={text}
            maxLength={CHAT_MAX}
            placeholder={chatHint(view, me, who(view.hostId).name)}
            aria-label="Meeting chat"
            autoComplete="off"
            spellCheck
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Tab" && mention) {
                e.preventDefault();
                setText(mention);
              } else if (e.key === "Escape") box.current?.blur();
            }}
          />
          {mention && (
            <button type="button" className="mt-chat-mention" tabIndex={-1} onClick={() => setText(mention)}>
              {mention.trim()} <kbd>Tab</kbd>
            </button>
          )}
          <button type="submit" className="mt-chat-send" disabled={!text.trim()} aria-label="Send" tabIndex={-1}>
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <path d="M2.5 8h10M8.8 3.7 13 8l-4.2 4.3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </form>
      ) : (
        <p className="mt-chat-note">Join the meeting in the hall to chat.</p>
      )}
    </div>
  );
}

function EndButton() {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);
  return (
    <button type="button" className={`mt-btn${sure ? " is-danger" : " is-quiet-danger"}`} tabIndex={-1} onClick={() => (sure ? meetingApi.end() : setSure(true))}>
      {sure ? "End for everyone" : "End"}
    </button>
  );
}
