// A team's group chat, opened from the sidebar's staff list like any one-to-one chat: the chat in
// the middle, where the Lead hands out work and teammates tag each other with @Name, and on the
// right the team's people with what each does and their apps, its one routine, its shared space
// and its floor. A message you send that tags nobody goes to the Lead. A team the Chief proposes
// opens here as its card until you answer it.

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppIcon } from "../apps/appIcons";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { type Components, Markdown } from "../hub/chat/Markdown";
import { AttachButton, type Attachments, AttachTray, DropVeil, pastedFiles, SentFiles, useAttachments, useFileDrop } from "../hub/chat/attach";
import { teleportTo } from "../map/teleport";
import { spaceUi } from "../spaces/spaceUi";
import { spacesOf } from "../spaces/byOwner";
import { useSpaces } from "../spaces/spacesStore";
import { DAY_SHORT, DEFAULT_AT } from "../schedules/timing";
import { teamsApi } from "./connect";
import { clock, dayLabel, type Look, useAppNames, useLooks } from "./look";
import { insertTag, mentionOf, tagChoices, typingTag, withMentionLinks } from "./mentions";
import { teamPlaces, useStudioChoices } from "./studioChoices";
import { ProposalView } from "./TeamProposalCard";
import { useTeams, teamsStore } from "./teamsStore";
import { teamsUi, useTeamsUi } from "./teamsUi";
import { type Post, type Team, type TeamPerson, type Timing, USER } from "./types";
import "./teams.css";

export function TeamScreen({ id, onBack, actions }: { id: string; onBack?: () => void; actions?: ReactNode }) {
  const state = useTeams();
  const ui = useTeamsUi();
  const team = state.teams.find((t) => t.id === id) ?? null;
  const proposal = state.proposals.find((p) => p.id === id) ?? null;
  // An approved proposal turns into its team: follow it there.
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    if (made && state.teams.some((t) => t.id === made)) hubUi.openTeam(made);
  }, [made, state.teams]);

  return (
    <div className="tm-root" data-details={(team && ui.details) || undefined}>
      {team ? (
        <TeamChat key={team.id} team={team} onBack={onBack} actions={actions} />
      ) : proposal ? (
        <section className="tm-chat">
          <ChatHead title={proposal.name} sub="A team the Chief of Staff proposes. Approve it to start its chat." onBack={onBack} actions={actions} />
          <div className="tm-scroll">
            <div className="tm-proposal-wrap">
              <ProposalView proposal={proposal} onMade={setMade} />
            </div>
          </div>
        </section>
      ) : (
        <section className="tm-chat">
          <ChatHead title="Team" sub={state.source === "connecting" ? "Loading…" : "This team is no longer here."} onBack={onBack} actions={actions} />
          <div className="tm-empty">
            <p>{state.source === "connecting" ? "" : "It was let go, or the proposal was answered."}</p>
          </div>
        </section>
      )}
      {team && ui.details && <TeamDetails team={team} />}
    </div>
  );
}

/** Up to three faces of a team, overlapping. */
function Stack({ people, lookOf }: { people: TeamPerson[]; lookOf: (id: string, name?: string) => Look }) {
  return (
    <span className="tm-stack" aria-hidden>
      {people.slice(0, 3).map((p) => {
        const look = lookOf(p.id, p.name);
        return <Face key={p.id} avatar={look.avatar} banner={look.banner} seed={p.id} size="xs" />;
      })}
    </span>
  );
}

// --- The chat ------------------------------------------------------------------------------------

function ChatHead({ title, sub, onBack, actions, children }: { title: ReactNode; sub: string; onBack?: () => void; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="tm-head">
      <div className="tm-head-main">
        {onBack && (
          <button type="button" className="tm-head-btn" tabIndex={-1} onClick={onBack} aria-label="Back" title="Back">
            <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
              <path d="M12 4.5 6.5 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        {children}
        <div className="tm-head-text">
          <h1>{title}</h1>
          <p title={sub}>{sub}</p>
        </div>
      </div>
      <div className="tm-head-actions">{actions}</div>
    </header>
  );
}

function TeamChat({ team, onBack, actions }: { team: Team; onBack?: () => void; actions?: ReactNode }) {
  const state = useTeams();
  const ui = useTeamsUi();
  const lookOf = useLooks();
  const posts = state.posts[team.id] ?? [];
  const scroller = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const lastId = posts.at(-1)?.id;
  const working = team.people.filter((p) => state.agents[p.id]?.state === "working");
  // Files attached to the next message: from the paperclip, a paste, or dropped on the chat.
  const upload = useCallback(
    (file: File) => {
      const api = teamsApi();
      return api ? api.upload(team.id, file) : Promise.reject(new Error("Not connected yet."));
    },
    [team.id],
  );
  const att = useAttachments(upload);
  const drop = useFileDrop(att.add);

  // Reading the chat marks it read; a new post while you are here too.
  useEffect(() => {
    teamsStore.markRead(team.id);
  }, [team.id, lastId]);
  // New posts keep the chat at the bottom unless you scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && !away) el.scrollTop = el.scrollHeight;
  }, [lastId, working.length, away]);

  const statusLine =
    team.status === "needs_you"
      ? "Waiting for your answer"
      : team.status === "paused"
        ? "Paused: reply to let them go on"
        : team.status === "stuck"
          ? "Someone could not run. See the last message"
          : `${team.people.length} people · Floor ${team.floor}`;

  return (
    <section className="tm-chat" aria-label={`${team.name} chat`} {...drop.handlers}>
      <DropVeil over={drop.over} to={`${team.name}`} />
      <ChatHead
        title={team.name}
        sub={statusLine}
        onBack={onBack}
        actions={
          <>
            <button type="button" className="tm-head-btn" data-on={ui.details || undefined} tabIndex={-1} onClick={() => teamsUi.toggleDetails()} aria-label={ui.details ? "Hide the team's details" : "Show the team's details"} title="Team details">
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
                <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="M12.5 3.75v12.5" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
            {actions}
          </>
        }
      >
        <Stack people={team.people} lookOf={lookOf} />
      </ChatHead>
      <div
        className="tm-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 80);
        }}
      >
        <div className="tm-column">
          <Intro team={team} lookOf={lookOf} />
          <Posts team={team} posts={posts} lookOf={lookOf} />
          {working.length > 0 && (
            <div className="tm-typing" aria-live="polite">
              <span className="tm-typing-faces">
                {working.slice(0, 3).map((p) => {
                  const look = lookOf(p.id, p.name);
                  return <Face key={p.id} avatar={look.avatar} banner={look.banner} seed={p.id} size="xs" />;
                })}
              </span>
              <span>
                {working.map((p) => p.name).join(", ")} {working.length === 1 ? "is" : "are"} working
                <span className="tm-dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            </div>
          )}
        </div>
      </div>
      {away && (
        <button type="button" className="tm-latest" tabIndex={-1} onClick={() => setAway(false)}>
          Latest
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="M8 3.5v9M4 8.5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      <Composer team={team} att={att} />
    </section>
  );
}

/** The top of a chat: the goal, so it is always one scroll away. */
function Intro({ team, lookOf }: { team: Team; lookOf: (id: string, name?: string) => Look }) {
  return (
    <div className="tm-intro">
      <span className="tm-intro-faces">
        {team.people.map((p) => {
          const look = lookOf(p.id, p.name);
          return <Face key={p.id} avatar={look.avatar} banner={look.banner} seed={p.id} size="sm" />;
        })}
      </span>
      <h2>{team.name}</h2>
      <p>{team.goal}</p>
    </div>
  );
}

/** Posts grouped by author: a name above the first, a face beside the last, a day line between days. */
function Posts({ team, posts, lookOf }: { team: Team; posts: Post[]; lookOf: (id: string, name?: string) => Look }) {
  const people = useMemo(() => [...team.people.map((p) => ({ id: p.id, name: p.name }))], [team.people]);
  const out: ReactNode[] = [];
  let day = "";
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    const label = dayLabel(p.at);
    if (label !== day) {
      day = label;
      out.push(
        <div key={`day-${p.id}`} className="tm-day">
          <span>
            {label} {clock(p.at)}
          </span>
        </div>,
      );
    }
    if (p.kind === "system") {
      out.push(
        <p key={p.id} className="tm-system">
          {p.text}
        </p>,
      );
      continue;
    }
    const prev = posts[i - 1];
    const next = posts[i + 1];
    const joins = (a: Post | undefined, b: Post | undefined) => !!a && !!b && a.fromId === b.fromId && a.kind === "message" && b.kind === "message" && b.at - a.at < 300 && dayLabel(a.at) === dayLabel(b.at);
    const first = !joins(prev, p);
    const last = !joins(p, next);
    out.push(<PostView key={p.id} team={team} post={p} first={first} last={last} people={people} lookOf={lookOf} />);
  }
  return <>{out}</>;
}

function PostView({ team, post, first, last, people, lookOf }: { team: Team; post: Post; first: boolean; last: boolean; people: { id: string; name: string }[]; lookOf: (id: string, name?: string) => Look }) {
  const mine = post.fromId === USER;
  const person = team.people.find((x) => x.id === post.fromId);
  const look = post.kind === "routine" ? null : lookOf(post.fromId, person?.name ?? "");
  const name = person?.name ?? look?.name ?? "Chief of Staff";
  const text = <Markdown text={withMentionLinks(post.text, people)} components={chipComponents(team, lookOf)} />;
  if (post.kind === "routine") {
    return (
      <div className="tm-event" data-kind="routine">
        <span className="tm-event-head">
          <ClockGlyph />
          Routine · {team.routine?.name ?? "Routine"}
          <span className="tm-event-time">{clock(post.at)}</span>
        </span>
        <div className="tm-md">{text}</div>
      </div>
    );
  }
  if (post.kind === "report") {
    return (
      <div className="tm-event" data-kind="report">
        <span className="tm-event-head">
          <ReportGlyph />
          {name} reported to the Chief of Staff
          <span className="tm-event-time">{clock(post.at)}</span>
        </span>
        <div className="tm-md">{text}</div>
      </div>
    );
  }
  if (mine) {
    return (
      <div className="tm-post" data-mine="" data-first={first || undefined} data-last={last || undefined}>
        {post.files?.length ? <SentFiles files={post.files} fetchFile={(fileId) => teamsApi()?.file(team.id, fileId) ?? Promise.reject(new Error("Not connected."))} /> : null}
        {post.text && (
          <div className="tm-bubble" title={clock(post.at)}>
            <div className="tm-md">{text}</div>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="tm-post" data-first={first || undefined} data-last={last || undefined} data-asks={post.mentions.includes(USER) || undefined}>
      <span className="tm-post-face">
        {last && look && (
          <button type="button" className="tm-face-btn" tabIndex={-1} title={`Open ${name}'s chat`} onClick={() => look.agent && hubUi.openChat(look.agent.id, look.agent.role === "chief")}>
            <Face avatar={look.avatar} banner={look.banner} seed={post.fromId} size="xs" />
          </button>
        )}
      </span>
      <div className="tm-post-body">
        {first && (
          <span className="tm-post-name" style={{ color: look?.colour }}>
            {name}
            {person?.role === "lead" && <span className="tm-post-role">Lead</span>}
          </span>
        )}
        <div className="tm-bubble" title={clock(post.at)}>
          <div className="tm-md">{text}</div>
        </div>
      </div>
    </div>
  );
}

/** Tag links drawn as chips: a small face and the name, in the person's colour. */
function chipComponents(team: Team, lookOf: (id: string, name?: string) => Look): Components {
  return {
    a: ({ href, children }) => {
      const id = mentionOf(href);
      if (id === null) {
        return (
          <a className="md-link" href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      }
      if (id === USER) return <span className="tm-chip" data-you="">@You</span>;
      if (id === "everyone") return <span className="tm-chip">@everyone</span>;
      const person = team.people.find((p) => p.id === id);
      const look = lookOf(id, person?.name ?? "");
      return (
        <span className="tm-chip" style={{ ["--chip" as string]: look.colour }}>
          <Face avatar={look.avatar} banner={look.banner} seed={id} size="xs" />
          {person?.name ?? (id === "chief" ? "Chief" : look.name)}
        </span>
      );
    },
  };
}

function Composer({ team, att }: { team: Team; att: Attachments }) {
  const [text, setText] = useState(() => teamsUi.takeDraft());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [tag, setTag] = useState<{ start: number; query: string } | null>(null);
  const [pick, setPick] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const lookOf = useLooks();
  const lead = team.people.find((p) => p.id === team.leadId);
  const choices = tag ? tagChoices(team.people, tag.query) : [];

  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const readTag = (el: HTMLTextAreaElement) => {
    setTag(typingTag(el.value, el.selectionStart ?? el.value.length));
    setPick(0);
  };
  const choose = (name: string) => {
    const el = box.current;
    if (!el || !tag) return;
    const next = insertTag(text, tag.start, el.selectionStart ?? text.length, name);
    setText(next.text);
    setTag(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };
  const ready = !att.uploading && att.items.every((i) => i.state === "done");
  const canSend = (!!text.trim() || att.ids.length > 0) && ready && !sending;
  const send = async () => {
    const api = teamsApi();
    const said = text.trim();
    if ((!said && !att.ids.length) || !api || sending) return;
    if (!ready) {
      setError(att.uploading ? "Still attaching. Send once the files are in." : "Remove or retry the files that did not attach.");
      return;
    }
    setSending(true);
    setError("");
    try {
      await api.post(team.id, said, att.ids);
      setText("");
      att.clear();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not sent. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="tm-composer-wrap">
      {choices.length > 0 && (
        <ul className="tm-tags" role="listbox" aria-label="Tag someone">
          {choices.map((c, i) => {
            const person = team.people.find((p) => p.id === c.id);
            const look = person ? lookOf(person.id, person.name) : null;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === pick}
                  tabIndex={-1}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(c.name);
                  }}
                >
                  {look ? <Face avatar={look.avatar} banner={look.banner} seed={c.id} size="xs" /> : <span className="tm-tag-all">@</span>}
                  <b>{c.name}</b>
                  <span>{c.hint}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <AttachTray att={att} />
      <div className="tm-composer">
        <AttachButton onFiles={att.add} className="att-btn tm-attach" />
        <textarea
          ref={box}
          rows={1}
          value={text}
          placeholder={`Message ${team.name}`}
          onChange={(e) => {
            setText(e.target.value);
            readTag(e.target);
          }}
          onClick={(e) => readTag(e.currentTarget)}
          onBlur={() => setTag(null)}
          onPaste={(e) => {
            const files = pastedFiles(e);
            if (!files.length) return;
            e.preventDefault();
            att.add(files);
          }}
          onKeyDown={(e) => {
            if (choices.length > 0) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setPick((n) => (n + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                choose(choices[pick].name);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setTag(null);
                return;
              }
            }
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="button" className="tm-send" tabIndex={-1} disabled={!canSend} onClick={() => void send()} aria-label="Send">
          <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
            <path d="M8 13V3.5M3.8 7.5 8 3.3l4.2 4.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <p className="tm-composer-hint" data-error={error || undefined}>
        {error || (
          <>
            Type <kbd>@</kbd> to tag someone. A message that tags nobody goes to {lead?.name ?? "the Lead"}.
          </>
        )}
      </p>
    </div>
  );
}

// --- The details panel -----------------------------------------------------------------------------

function TeamDetails({ team }: { team: Team }) {
  const state = useTeams();
  const lookOf = useLooks();
  const appOf = useAppNames();
  const choices = useStudioChoices();
  const { data } = useHub();
  const spaces = useSpaces();
  const teamSpaces = spacesOf(spaces.spaces, team.id);
  const studioName = (kind?: string) => (kind ? (choices.find((c) => c.kindId === kind)?.name ?? "a studio") : "");
  return (
    <aside className="tm-side" aria-label={`${team.name} details`}>
      <section className="tm-sec">
        <h3>People</h3>
        <ul className="tm-people">
          {team.people.map((p) => {
            const look = lookOf(p.id, p.name);
            const agent = data.agents.find((a) => a.id === p.id);
            const st = state.agents[p.id]?.state ?? agent?.state;
            return (
              <li key={p.id}>
                <button type="button" className="tm-person" tabIndex={-1} title={agent ? `Open ${p.name}'s own chat` : undefined} onClick={() => agent && hubUi.openChat(agent.id, false)}>
                  <Face avatar={look.avatar} banner={look.banner} seed={p.id} size="sm" />
                  <span className="tm-person-text">
                    <span className="tm-person-head">
                      <b>{p.name}</b>
                      {p.role === "lead" && <span className="tp-tag">Lead</span>}
                      {st === "working" && <span className="tm-person-state">Working</span>}
                      {st === "stuck" && <span className="tm-person-state" data-bad="">Stuck</span>}
                    </span>
                    <span className="tm-person-title">
                      {p.title}
                      {p.studio ? ` · ${studioName(p.studio)}` : ""}
                    </span>
                    {p.about && <span className="tm-person-about">{p.about}</span>}
                    {(p.apps ?? []).length > 0 && (
                      <span className="tm-person-apps">
                        {(p.apps ?? []).map((slug) => {
                          const app = appOf(slug);
                          return (
                            <span key={slug} className="tm-app" title={app.linked === false ? `${app.name} is not connected yet` : app.name} data-off={app.linked === false || undefined}>
                              <AppIcon slug={slug} name={app.name} size="xs" />
                            </span>
                          );
                        })}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <RoutineSection team={team} />
      <section className="tm-sec">
        <h3>{teamSpaces.length > 1 ? "Team spaces" : "Team space"}</h3>
        {teamSpaces.length === 0 ? (
          <p className="tm-sec-note">Live pages the team keeps: a tracker, a status page, a dashboard, a countdown. Ask in the chat for one; the main one shows on the floor's screens.</p>
        ) : (
          <ul className="tm-spaces">
            {teamSpaces.map((s) => (
              <li key={s.id}>
                <button type="button" tabIndex={-1} onClick={() => spaceUi.openSpace(s.id)} title={s.summary || s.title}>
                  <span className="tm-space-title">{s.title || "The team's page"}</span>
                  {s.main && teamSpaces.length > 1 && <span className="tm-space-main">Main</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="tm-sec-actions">
          <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={() => askTeam(teamSpaces.length ? "Make a new team space that shows " : "Set up our team space to show ")}>
            {teamSpaces.length ? "Ask for another" : "Ask the team"}
          </button>
        </div>
      </section>
      <section className="tm-sec">
        <h3>Where</h3>
        <p className="tm-sec-note">
          Floor {team.floor} · {teamPlaces(team, choices)}
        </p>
        <div className="tm-sec-actions">
          <GoToFloor team={team} />
        </div>
      </section>
      <TeamActions team={team} />
    </aside>
  );
}

/** Puts a message in the composer for you to finish. */
function askTeam(start: string) {
  requestAnimationFrame(() => {
    const box = document.querySelector<HTMLTextAreaElement>(".tm-composer textarea");
    if (!box) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (!box.value) {
      setter?.call(box, start);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  });
}

function GoToFloor({ team }: { team: Team }) {
  const [going, setGoing] = useState(false);
  const { data } = useHub();
  const lead = data.agents.find((a) => a.id === team.leadId);
  if (!lead) return null;
  return (
    <button
      type="button"
      className="tp-btn"
      tabIndex={-1}
      disabled={going}
      onClick={() => {
        setGoing(true);
        void teleportTo({ kind: "agent", agentId: lead.id }).finally(() => setGoing(false));
      }}
    >
      {going ? "Going…" : "Go to the floor"}
    </button>
  );
}

const EVERY: { id: Timing["every"]; label: string }[] = [
  { id: "weekdays", label: "Weekdays" },
  { id: "day", label: "Every day" },
  { id: "week", label: "Weekly" },
  { id: "hours", label: "Every few hours" },
];

function RoutineSection({ team }: { team: Team }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const api = teamsApi();
  const r = team.routine;
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  };
  if (editing) return <RoutineEditor team={team} onDone={() => setEditing(false)} />;
  return (
    <section className="tm-sec">
      <h3>Routine</h3>
      {r ? (
        <div className="tm-routine" data-off={!r.enabled || undefined}>
          <span className="tm-routine-head">
            <ClockGlyph />
            <b>{r.name}</b>
            <label className="tm-switch" title={r.enabled ? "On" : "Off"}>
              <input type="checkbox" checked={r.enabled} disabled={busy || !api} tabIndex={-1} onChange={(e) => void run(() => api!.toggleRoutine(team.id, e.target.checked))} />
              <span aria-hidden />
            </label>
          </span>
          <span className="tm-routine-when">
            {r.enabled ? r.when : "Off"} · for {r.who.map((w) => team.people.find((p) => p.id === w)?.name ?? "the Lead").join(", ")}
          </span>
          <span className="tm-routine-msg">{r.message}</span>
          <div className="tm-sec-actions">
            <button type="button" className="tp-btn" tabIndex={-1} disabled={busy || !api} onClick={() => void run(() => api!.runRoutine(team.id))}>
              Run now
            </button>
            <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} disabled={busy || !api} onClick={() => void run(() => api!.removeRoutine(team.id))}>
              Remove
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="tm-sec-note">Something the team does on a schedule, like a morning check-in. One per team.</p>
          <div className="tm-sec-actions">
            <button type="button" className="tp-btn" tabIndex={-1} onClick={() => setEditing(true)}>
              Add routine
            </button>
          </div>
        </>
      )}
      {error && <p className="tp-error">{error}</p>}
    </section>
  );
}

function RoutineEditor({ team, onDone }: { team: Team; onDone(): void }) {
  const r = team.routine;
  const [name, setName] = useState(r?.name ?? "");
  const [message, setMessage] = useState(r?.message ?? "");
  const [every, setEvery] = useState<Timing["every"]>(r && EVERY.some((e) => e.id === r.timing.every) ? r.timing.every : "weekdays");
  const [at, setAt] = useState(r?.timing.at ?? DEFAULT_AT);
  const [hours, setHours] = useState(r?.timing.interval && r.timing.every === "hours" ? r.timing.interval : 3);
  const [days, setDays] = useState<number[]>(r?.timing.days?.length ? r.timing.days : [0]);
  const [who, setWho] = useState<string[]>(r ? r.who.map((w) => team.people.find((p) => p.id === w)?.name ?? "").filter(Boolean) : [team.people[0]?.name ?? ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    const api = teamsApi();
    if (!api) return;
    const timing: Timing = every === "hours" ? { every, interval: hours, at: "00:00" } : every === "week" ? { every, at, days } : { every, at };
    setBusy(true);
    setError("");
    try {
      await api.setRoutine(team.id, { name: name.trim(), message: message.trim(), timing, who, enabled: r?.enabled ?? true });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Not saved.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="tm-sec tm-routine-form">
      <h3>{r ? "Edit routine" : "New routine"}</h3>
      <label className="tm-field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Morning check-in" tabIndex={-1} />
      </label>
      <label className="tm-field">
        <span>What to do each time</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Say what you did yesterday and what is next." tabIndex={-1} />
      </label>
      <div className="tm-field">
        <span>When</span>
        <div className="tm-seg" role="radiogroup">
          {EVERY.map((e) => (
            <button key={e.id} type="button" role="radio" aria-checked={every === e.id} tabIndex={-1} onClick={() => setEvery(e.id)}>
              {e.label}
            </button>
          ))}
        </div>
        {every === "hours" ? (
          <label className="tm-inline">
            Every
            <input type="number" min={1} max={24} value={hours} onChange={(e) => setHours(Math.max(1, Math.min(24, Number(e.target.value) || 1)))} tabIndex={-1} />
            hours
          </label>
        ) : (
          <label className="tm-inline">
            At
            <input type="time" value={at} onChange={(e) => setAt(e.target.value)} tabIndex={-1} />
          </label>
        )}
        {every === "week" && (
          <div className="tm-days">
            {DAY_SHORT.map((d, i) => (
              <button key={d} type="button" aria-pressed={days.includes(i)} tabIndex={-1} onClick={() => setDays((ds) => (ds.includes(i) ? (ds.length > 1 ? ds.filter((x) => x !== i) : ds) : [...ds, i].sort()))}>
                {d}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="tm-field">
        <span>Who it is for</span>
        <div className="tm-days">
          {team.people.map((p) => (
            <button key={p.id} type="button" aria-pressed={who.includes(p.name)} tabIndex={-1} onClick={() => setWho((w) => (w.includes(p.name) ? (w.length > 1 ? w.filter((x) => x !== p.name) : w) : [...w, p.name]))}>
              {p.name}
            </button>
          ))}
        </div>
      </div>
      {error && <p className="tp-error">{error}</p>}
      <div className="tm-sec-actions">
        <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="tp-btn" data-kind="primary" tabIndex={-1} disabled={busy || !name.trim() || !message.trim()} onClick={() => void save()}>
          {busy ? "Saving…" : "Save routine"}
        </button>
      </div>
    </section>
  );
}

function TeamActions({ team }: { team: Team }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(team.name);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const api = teamsApi();
  return (
    <section className="tm-sec tm-sec-end">
      {renaming ? (
        <div className="tm-rename">
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Team name" tabIndex={-1} />
          <button
            type="button"
            className="tp-btn"
            data-kind="primary"
            tabIndex={-1}
            disabled={!name.trim() || !api}
            onClick={() => {
              void api?.rename(team.id, name.trim());
              setRenaming(false);
            }}
          >
            Save
          </button>
        </div>
      ) : asking ? (
        <div className="tm-confirm">
          <p>Let {team.name} go? Its {team.people.length} agents leave the office and the chat is deleted. This cannot be undone.</p>
          <div className="tm-sec-actions">
            <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={() => setAsking(false)}>
              Keep the team
            </button>
            <button
              type="button"
              className="tp-btn"
              data-kind="danger"
              tabIndex={-1}
              disabled={busy || !api}
              onClick={() => {
                setBusy(true);
                void api!.dismiss(team.id).finally(() => {
                  setBusy(false);
                  hubUi.back();
                });
              }}
            >
              {busy ? "Letting go…" : "Let the team go"}
            </button>
          </div>
        </div>
      ) : (
        <div className="tm-sec-actions">
          <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={() => setRenaming(true)}>
            Rename
          </button>
          <button type="button" className="tp-btn" data-kind="quiet" tabIndex={-1} onClick={() => setAsking(true)}>
            Let the team go
          </button>
        </div>
      )}
    </section>
  );
}

function ClockGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function ReportGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20V3.5z" />
      <path d="M14 3.5V8h4M10 12.5h5M10 16h3.5" />
    </svg>
  );
}
