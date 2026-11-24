// The tablet's Meetings section (tab 0), filled through `registerHubSlot` (index.ts):
//  - not in a shared office: what meetings need, and a way to share the office
//  - no meeting: Start a meeting (a title, who to invite, the office link for people not here)
//  - a meeting runs: its card (title, host, how long), Join or Take your seat, the agent with the
//    host's brief and context (BriefPanel.tsx), who is here and who is on the way, and for the
//    host: invite more, hand over, end

import { useEffect, useMemo, useState } from "react";
import { formatCode, MEETING_TITLE_MAX, sharesOn } from "../../shared/net";
import { Face } from "../hub/Face";
import { hubUi } from "../hub/hubUi";
import { teleportTo } from "../map/teleport";
import { serverUrl } from "../multiplayer/config";
import { usePresence } from "../multiplayer/session";
import { MEETING_LEVEL } from "../interior/specialFloors";
import { joinMeeting, onMeetingFloorNow, takeSeat } from "./joinMeeting";
import { meetingApi } from "./meetingApi";
import { contentLine, limitLine, screenName } from "./screenRules";
import { handOverTo, isPresent, notInvited, roleOf, runningFor, seatOf } from "./meetingRules";
import { useMeeting } from "./meetingStore";
import { AgentSections } from "./BriefPanel";
import { PastMeetings } from "./PastMeetings";
import { useMeetingRecord } from "./meetingBackend";
import { called, type RosterPerson, useRoster } from "./useRoster";
import "./meeting.css";

function CopyLink({ quiet = false }: { quiet?: boolean }) {
  const { code } = usePresence();
  const [done, setDone] = useState(false);
  if (!code) return null;
  return (
    <button
      type="button"
      className={quiet ? "mt-link" : "pf-btn-soft"}
      tabIndex={-1}
      onClick={() => {
        void navigator.clipboard?.writeText(`${serverUrl()}/join/${formatCode(code)}`).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      <LinkGlyph />
      {done ? "Link copied" : "Copy office link"}
    </button>
  );
}

/** The round table from above: twelve places, one of them the agent's. Line art in the accent. */
function TableArt() {
  return (
    <svg className="mt-art" viewBox="0 0 120 120" aria-hidden>
      <circle cx="60" cy="60" r="30" className="mt-art-top" />
      <circle cx="60" cy="60" r="9" className="mt-art-star" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = ((i + 0.5) / 12) * Math.PI * 2;
        return <circle key={i} cx={60 + Math.sin(a) * 44} cy={60 - Math.cos(a) * 44} r="6.5" className={i === 6 ? "mt-art-seat is-agent" : "mt-art-seat"} />;
      })}
    </svg>
  );
}

function NoSharedOffice() {
  return (
    <div className="mt-empty">
      <TableArt />
      <h3>Meetings need a shared office</h3>
      <p>Share this office first. Then anyone here can start a meeting and gather people at the round table on the Meeting floor, with voice and cameras.</p>
      <button type="button" className="pf-btn pf-accent" tabIndex={-1} onClick={() => hubUi.setTab("settings")}>
        Share this office
      </button>
    </div>
  );
}

function Check({ on }: { on: boolean }) {
  return (
    <span className="mt-check" data-on={on || undefined} aria-hidden>
      {on && (
        <svg viewBox="0 0 16 16" width="12" height="12">
          <path d="M3.5 8.3 6.6 11.2 12.5 4.8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function StartForm() {
  const { people } = useRoster();
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const clean = title.trim();
  const toggle = (id: string) => setPicked((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const all = people.length > 0 && people.every((p) => picked.has(p.id));
  const start = () => {
    if (!clean) return;
    meetingApi.start(clean, people.filter((p) => picked.has(p.id)).map((p) => p.id));
  };
  return (
    <form
      className="mt-page"
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
    >
      <header className="mt-head">
        <h2>Start a meeting</h2>
        <p>You host it. Everyone you invite gets a card to join you at the round table on the Meeting floor.</p>
      </header>

      <div className="mt-group">
        <label className="mt-row mt-field">
          <span className="mt-row-label">Title</span>
          <input value={title} maxLength={MEETING_TITLE_MAX} placeholder="Weekly sync" autoComplete="off" spellCheck={false} onChange={(e) => setTitle(e.target.value)} />
          <span className="mt-count">{MEETING_TITLE_MAX - title.length}</span>
        </label>
      </div>

      <div className="mt-group-head">
        <h3>Invite</h3>
        {people.length > 1 && (
          <button type="button" className="mt-link" tabIndex={-1} onClick={() => setPicked(all ? new Set() : new Set(people.map((p) => p.id)))}>
            {all ? "Clear" : "Everyone"}
          </button>
        )}
      </div>
      <div className="mt-group">
        {people.length === 0 ? (
          <div className="mt-row mt-row-quiet">
            <span className="mt-row-text">
              <b>Nobody else is in the office yet</b>
              <small>Send the link. People who come in later can be invited once the meeting runs.</small>
            </span>
          </div>
        ) : (
          people.map((p) => (
            <button key={p.id} type="button" className="mt-row mt-pick" data-on={picked.has(p.id) || undefined} tabIndex={-1} onClick={() => toggle(p.id)} aria-pressed={picked.has(p.id)}>
              <Face avatar={p.avatar} size="sm" />
              <span className="mt-row-text">
                <b>{p.name}</b>
              </span>
              <Check on={picked.has(p.id)} />
            </button>
          ))
        )}
        <div className="mt-row mt-row-foot">
          <span className="mt-row-text">
            <small>Not in the office yet? They can walk in with the link.</small>
          </span>
          <CopyLink quiet />
        </div>
      </div>

      <div className="mt-actions">
        <button type="submit" className="pf-btn pf-accent" disabled={!clean} tabIndex={-1}>
          {picked.size > 0 ? `Start and invite ${picked.size}` : "Start meeting"}
        </button>
      </div>

      <PastMeetings />
    </form>
  );
}

/** A minute clock for "12 min", only while the section shows. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

function PersonRow({ person, children, badge }: { person: RosterPerson; children?: React.ReactNode; badge?: React.ReactNode }) {
  return (
    <div className="mt-row">
      <Face avatar={person.avatar} size="sm" />
      <span className="mt-row-text">
        <b>
          {called(person)}
          {badge}
        </b>
      </span>
      {children}
    </div>
  );
}

/** The hall's four screens: what each shows, and for the host the share limit (spec meeting-screens). */
function ScreensGroup() {
  const m = useMeeting();
  const view = m.view!;
  const { me, who } = useRoster();
  const host = roleOf(view, me) === "host";
  const count = sharesOn(view.screens).length;
  return (
    <>
      <div className="mt-group-head">
        <h3>Screens</h3>
        <span className="mt-quiet">{count === 0 ? "Nothing shared" : count === 1 ? "1 share" : `${count} shares`}</span>
      </div>
      <div className="mt-group">
        {view.screens.map((c, i) => (
          <div key={i} className="mt-row">
            <span className="mt-screen-num" aria-hidden>
              {i + 1}
            </span>
            <span className="mt-row-text">
              <b>{screenName((i + 1) as 1 | 2 | 3 | 4)}</b>
              <small>{contentLine(c, me, (id) => who(id).name)}</small>
            </span>
          </div>
        ))}
        {host && (
          <div className="mt-row">
            <span className="mt-row-text">
              <b>Allow two shares at once</b>
              <small>{limitLine(view)}. Share from a screen with F.</small>
            </span>
            <button type="button" role="switch" aria-checked={view.twoShares} aria-label="Allow two shares at once" className="mt-switch" tabIndex={-1} onClick={() => meetingApi.setTwoShares(!view.twoShares)}>
              <span className="mt-switch-knob" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Transcript and captions (spec meeting-notes): whether captions run and why not, the host's "Live
 * captions for everyone", and everyone's "Captions from my mic".
 */
function CaptionsGroup() {
  const m = useMeeting();
  const view = m.view!;
  const { me } = useRoster();
  const rec = useMeetingRecord();
  const host = roleOf(view, me) === "host";
  const present = isPresent(view, me);
  if (!view.agent && !host) return null;
  const mine = !!me && !view.noCaptions.includes(me);
  const why = rec.record?.captions && !rec.record.captions.ready ? rec.record.captions.why : null;
  const state = view.transcript ? "On" : !view.agent ? "Starts when an agent is in" : why ? "Off" : "Starting";
  return (
    <>
      <div className="mt-group-head">
        <h3>Transcript</h3>
        <span className="mt-quiet">{state}</span>
      </div>
      <div className="mt-group">
        <div className="mt-row">
          <span className="mt-row-text">
            <b>{view.transcript ? "Transcript on" : "No transcript yet"}</b>
            <small>
              {why ??
                (host
                  ? "While your agent is in, what people say becomes captions for your record. Your agent writes the notes from them when the meeting ends."
                  : `While the agent is in, what people say is captioned for ${view.agent ? "the host's" : "the"} notes. Nothing is captioned from your mic if you stop it.`)}
            </small>
          </span>
        </div>
        {host && (
          <div className="mt-row">
            <span className="mt-row-text">
              <b>Live captions for everyone</b>
              <small>Shows each line over the dock for everyone in the hall, not only in your record.</small>
            </span>
            <button type="button" role="switch" aria-checked={view.liveCaptions} aria-label="Live captions for everyone" className="mt-switch" tabIndex={-1} onClick={() => meetingApi.setLiveCaptions(!view.liveCaptions)}>
              <span className="mt-switch-knob" />
            </button>
          </div>
        )}
        {(present || host) && (
          <div className="mt-row">
            <span className="mt-row-text">
              <b>Captions from my mic</b>
              <small>{mine ? "On. Turn it off and nothing you say is captioned." : "Off. Nothing you say is captioned."}</small>
            </span>
            <button type="button" role="switch" aria-checked={mine} aria-label="Captions from my mic" className="mt-switch" tabIndex={-1} onClick={() => meetingApi.stopCaptions(mine)}>
              <span className="mt-switch-knob" />
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function Running() {
  const m = useMeeting();
  const view = m.view!;
  const { me, people, who } = useRoster();
  const now = useMinute();
  const [ending, setEnding] = useState(false);
  const role = roleOf(view, me);
  const host = who(view.hostId);
  const here = isPresent(view, me);
  const mySeat = seatOf(view, me);
  const presentIds = useMemo(() => new Set(view.present.map((p) => p.id)), [view.present]);
  const away = view.invited.filter((id) => !presentIds.has(id));
  const toInvite = role === "host" ? notInvited(view, people) : [];
  const canHand = new Set(role === "host" ? handOverTo(view) : []);
  const onFloor = onMeetingFloorNow();

  let action: React.ReactNode = null;
  if (role !== "none" && !here)
    action = (
      <button type="button" className="pf-btn pf-accent" tabIndex={-1} disabled={m.joining} onClick={() => void joinMeeting()}>
        {m.joining ? "On the way…" : "Join"}
      </button>
    );
  else if (here && m.phase === "off")
    action = (
      <button type="button" className="pf-btn pf-accent" tabIndex={-1} disabled={mySeat === null} onClick={takeSeat}>
        {mySeat === null ? "Standing: all seats taken" : "Take your seat"}
      </button>
    );
  else if (here) action = <span className="mt-quiet">At the table, seat {mySeat}</span>;
  else if (onFloor)
    action = (
      <button type="button" className="pf-btn pf-accent" tabIndex={-1} disabled={m.askedAt !== null} onClick={() => meetingApi.askJoin()}>
        {m.askedAt !== null ? `Asked ${host.you ? "you" : host.name}` : "Ask to join"}
      </button>
    );
  else
    action = (
      <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => void teleportTo({ kind: "place", placeId: `floor:${MEETING_LEVEL}` })}>
        Go to the Meeting floor
      </button>
    );

  return (
    <div className="mt-page">
      <section className="mt-hero">
        <div className="mt-hero-top">
          <span className="hub-state mt-live">In progress</span>
          <span className="mt-quiet">{runningFor(view.startedAt, now)}</span>
        </div>
        <h2 className="mt-hero-title">{view.title}</h2>
        <p className="mt-hero-sub">
          {host.you ? "You're the host" : `Hosted by ${host.name}`} · Meeting floor, round table · {view.present.length} of {view.invited.length} here
        </p>
        {view.present.length > 0 && (
          <div className="mt-hero-faces" aria-hidden>
            {view.present.slice(0, 8).map((p) => (
              <Face key={p.id} avatar={who(p.id).avatar} size="sm" />
            ))}
          </div>
        )}
        <div className="mt-hero-actions">
          {action}
          {role === "none" && !here && <span className="mt-quiet">{onFloor ? `${host.you ? "You" : host.name} lets people in at the doors.` : `Ask ${host.name} at the hall doors.`}</span>}
        </div>
      </section>

      {/* meeting-agent: the host's agent, brief and context; a guest's view of the agent. */}
      <AgentSections />

      <CaptionsGroup />

      <div className="mt-group-head">
        <h3>In the hall</h3>
        <span className="mt-quiet">{view.present.length === 0 ? "Nobody yet" : `${view.present.length} at the table`}</span>
      </div>
      <div className="mt-group">
        {view.present.length === 0 && (
          <div className="mt-row mt-row-quiet">
            <span className="mt-row-text">
              <small>People show here as they walk into the hall.</small>
            </span>
          </div>
        )}
        {view.present.map((p) => (
          <PersonRow key={p.id} person={who(p.id)} badge={p.id === view.hostId ? <span className="mt-tag">Host</span> : null}>
            <span className="mt-quiet">{p.seat === null ? "Standing" : `Seat ${p.seat}`}</span>
            {canHand.has(p.id) && (
              <button type="button" className="mt-link" tabIndex={-1} onClick={() => meetingApi.handTo(p.id)}>
                Make host
              </button>
            )}
          </PersonRow>
        ))}
      </div>

      <ScreensGroup />

      {away.length > 0 && (
        <>
          <div className="mt-group-head">
            <h3>Invited</h3>
            <span className="mt-quiet">Not in the hall yet</span>
          </div>
          <div className="mt-group">
            {away.map((id) => (
              <PersonRow key={id} person={who(id)} badge={id === view.hostId ? <span className="mt-tag">Host</span> : null}>
                <span className="mt-quiet">{people.some((p) => p.id === id) || id === me ? "On the way" : "Left the office"}</span>
              </PersonRow>
            ))}
          </div>
        </>
      )}

      {role === "host" && (
        <>
          <div className="mt-group-head">
            <h3>Invite more</h3>
          </div>
          <div className="mt-group">
            {toInvite.length === 0 ? (
              <div className="mt-row mt-row-quiet">
                <span className="mt-row-text">
                  <small>Everyone in the office is invited.</small>
                </span>
              </div>
            ) : (
              toInvite.map((p) => (
                <PersonRow key={p.id} person={p}>
                  <button type="button" className="pf-btn-soft mt-small-btn" tabIndex={-1} onClick={() => meetingApi.invite([p.id])}>
                    Invite
                  </button>
                </PersonRow>
              ))
            )}
            <div className="mt-row mt-row-foot">
              <span className="mt-row-text">
                <small>Someone not in the office yet? Send the link, then invite them here.</small>
              </span>
              <CopyLink quiet />
            </div>
          </div>

          <PastMeetings />

          <div className="mt-danger">
            {ending ? (
              <>
                <span>End the meeting for everyone? People stay where they are.</span>
                <button type="button" className="pf-btn-soft" tabIndex={-1} onClick={() => setEnding(false)}>
                  Keep it going
                </button>
                <button type="button" className="pf-btn pf-danger" tabIndex={-1} onClick={() => meetingApi.end()}>
                  End meeting
                </button>
              </>
            ) : (
              <button type="button" className="pf-btn-soft mt-end" tabIndex={-1} onClick={() => setEnding(true)}>
                End meeting
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function MeetingsSection() {
  const p = usePresence();
  const m = useMeeting();
  if (p.status !== "live" && p.status !== "reconnecting") return <NoSharedOffice />;
  return m.view ? <Running /> : <StartForm />;
}

function LinkGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
      <path d="M6.8 9.2a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.7.7M9.2 6.8a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.7-.7" />
    </svg>
  );
}
