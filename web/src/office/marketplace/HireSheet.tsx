// Hiring a template: a read-only preview, so "Hire" works straight away. On top the agent as a
// cover (banner, face, name, what it is, what it does) with Hire beside the name; below, one
// scrolling page in two columns: how it works, its ground rules and what to ask it on the left;
// the apps it uses, its schedules and who it works with on the right. Nothing is chosen here: the
// agent is hired as the template sets it up (every app, its schedules, its look) and the user
// changes any of it on the profile afterwards. After hiring, the sheet says what is left (apps to
// connect) and opens the chat or the profile. Every agent runs on the office's one harness, so the
// sheet does not mention it. An agent shared with a link (`shared`) shows here too, with its own
// instructions and skills, a word on where it came from, and "Add" in place of "Hire".

import { createPortal } from "react-dom";
import { useState } from "react";
import { Banner } from "../agents/banner/Banner";
import { AppIcon } from "../apps/appIcons";
import { useEscape } from "../hub/escape";
import { Face } from "../hub/Face";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { plural, scheduleLine } from "./marketState";
import type { Catalog, Hired, Template } from "./types";
import { useApps } from "./useMarket";

/** An agent from a share link: what it brings beyond a template, and how it is added. */
export type SharedHire = {
  instructions: string;
  skills: { name: string; description: string; files: number; taken: boolean }[];
  droppedSchedules: number;
  add: () => Promise<Hired & { skills?: string[] }>;
};

type Props = { template: Template; catalog: Catalog; onClose: () => void; shared?: SharedHire };

const LEVEL: Record<string, string> = { read: "Reads", write: "Reads and writes" };

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const noStop = (text: string) => text.replace(/\.$/, "");

function Mark({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden className="mk-mark">
      <path d={d} />
    </svg>
  );
}
const YES = "M3.5 8.5l3 3 6-7";
const NO = "M4.5 4.5l7 7M11.5 4.5l-7 7";
const CLOCK = "M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M8 5v3.2l2.1 1.3";

export function HireSheet({ template: t, catalog, onClose, shared }: Props) {
  const apps = useApps();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<(Hired & { skills?: string[] }) | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEscape(onClose);

  const appName = (slug: string) => apps[slug]?.name ?? catalog.apps?.find((a) => a.slug === slug)?.name ?? slug;
  const p = t.profile;
  const banner = { color: t.accent, pattern: t.pattern };

  const hire = async () => {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      // The template as it is: every app it lists, its schedules (the ones it marks off start
      // paused), its name and look.
      setDone(shared ? await shared.add() : await hubStore.request<Hired>("POST", `/marketplace/${t.id}/hire`, {}));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The hire did not go through.");
    } finally {
      setBusy(false);
    }
  };

  const hasSide = t.apps.length > 0 || t.schedules.length > 0 || p.helpers.length > 0 || !!p.askUser || (shared?.skills.length ?? 0) > 0;
  const longInstructions = (shared?.instructions.split("\n").length ?? 0) > 12;

  const screen = typeof document === "undefined" ? null : document.querySelector(".hub-screen");
  const sheet = (
    <div className="mk-sheet-wrap" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mk-sheet" role="dialog" aria-modal="true" aria-label={`${t.name}, ${t.title}`}>
        <header className="mk-hire-hero">
          <div className="mk-hire-banner">
            <Banner banner={banner} seed={t.id} cell={5} />
            <button type="button" className="mk-x" tabIndex={-1} onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="mk-hire-id">
            <span className="mk-hire-face">
              <Face avatar={t.look} size="xxl" banner={banner} seed={t.id} alive />
            </span>
            <div className="mk-hire-name">
              <h2>{t.name}</h2>
              <span className="mk-hire-meta">
                <b>{t.title}</b>
                <span aria-hidden>·</span>
                {t.where}
              </span>
            </div>
            {!done && (
              <button type="button" className="mk-btn is-go mk-hire-go" tabIndex={-1} disabled={busy} onClick={() => void hire()}>
                {busy ? (shared ? "Adding…" : "Hiring…") : shared ? `Add ${t.name}` : `Hire ${t.name}`}
              </button>
            )}
          </div>
          {p.summary && <p className="mk-hire-summary">{p.summary}</p>}
        </header>

        {done ? (
          <Hired hired={done} template={t} appName={appName} onClose={onClose} />
        ) : (
          <div className="mk-sheet-scroll">
            {shared && (
              <p className="mk-shared-note" role="note">
                <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
                  <path d="M8 1.8 2.8 3.9v4c0 3 2.2 5.3 5.2 6.3 3-1 5.2-3.3 5.2-6.3v-4zM8 5.5v3M8 10.6v.1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>
                  <b>Shared with a link.</b> Polly has not checked {t.name}, so read what it does first. Its schedules start paused, and it never uses your browser or desktop unless you turn that
                  on.
                </span>
              </p>
            )}
            <div className="mk-cols" data-side={hasSide || undefined}>
              <div className="mk-main">
                {p.howItWorks.length > 0 && (
                  <section className="mk-block">
                    <h3>How {t.name} works</h3>
                    <ol className="mk-steps">
                      {p.howItWorks.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </section>
                )}

                {shared && shared.instructions.trim() && (
                  <section className="mk-block">
                    <h3>Instructions</h3>
                    <pre className="mk-instructions" data-clipped={(longInstructions && !showAll) || undefined}>
                      {shared.instructions}
                    </pre>
                    {longInstructions && (
                      <button type="button" className="mk-link" tabIndex={-1} onClick={() => setShowAll((v) => !v)}>
                        {showAll ? "Show less" : "Show all"}
                      </button>
                    )}
                  </section>
                )}

                {(p.always.length > 0 || p.never.length > 0) && (
                  <section className="mk-block">
                    <h3>Ground rules</h3>
                    <div className="mk-rules">
                      {p.always.length > 0 && (
                        <div className="mk-rule is-always">
                          <h4>
                            <span className="mk-rule-icon">
                              <Mark d={YES} size={12} />
                            </span>
                            Always
                          </h4>
                          <ul>
                            {p.always.map((x) => (
                              <li key={x}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {p.never.length > 0 && (
                        <div className="mk-rule is-never">
                          <h4>
                            <span className="mk-rule-icon">
                              <Mark d={NO} size={12} />
                            </span>
                            Never
                          </h4>
                          <ul>
                            {p.never.map((x) => (
                              <li key={x}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {t.starters.length > 0 && (
                  <section className="mk-block">
                    <h3>Things to ask {t.name}</h3>
                    <ul className="mk-starters">
                      {t.starters.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>

              {hasSide && (
                <aside className="mk-side">
                  {t.apps.length > 0 && (
                    <section className="mk-panel">
                      <h4>Apps</h4>
                      <ul className="mk-side-apps">
                        {t.apps.map((a) => (
                          <li key={a.app}>
                            <AppIcon slug={a.app} name={appName(a.app)} size="md" />
                            <span>
                              <b>{appName(a.app)}</b>
                              <small>{upperFirst(noStop(a.why))}</small>
                              <em>{LEVEL[a.level]}</em>
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mk-panel-note">Sending, posting, deleting, paying and booking always ask you first.</p>
                    </section>
                  )}

                  {t.schedules.length > 0 && (
                    <section className="mk-panel">
                      <h4>Schedules</h4>
                      <ul className="mk-side-sched">
                        {t.schedules.map((r) => (
                          <li key={r.name}>
                            <span className="mk-sched-when">
                              <Mark d={CLOCK} size={13} />
                              {scheduleLine(r)}
                            </span>
                            <b>{r.name}</b>
                            <q>{r.message}</q>
                            {!r.on && <small>Starts paused</small>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {shared && shared.skills.length > 0 && (
                    <section className="mk-panel">
                      <h4>Skills</h4>
                      <ul className="mk-side-helpers">
                        {shared.skills.map((s) => (
                          <li key={s.name}>
                            <b className="mk-skill-name">{s.name}</b>
                            <span>{s.description}</span>
                            {s.taken && <small className="mk-skill-taken">A skill with this name is already in your office</small>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {(p.helpers.length > 0 || p.askUser) && (
                    <section className="mk-panel">
                      <h4>Works with</h4>
                      <ul className="mk-side-helpers">
                        {p.helpers.map((h) => (
                          <li key={h.who}>
                            <b>{h.who}</b>
                            <span>{upperFirst(noStop(h.when))}</span>
                          </li>
                        ))}
                        {p.askUser && (
                          <li>
                            <b>You</b>
                            <span>{upperFirst(noStop(p.askUser))}</span>
                          </li>
                        )}
                      </ul>
                    </section>
                  )}
                </aside>
              )}
            </div>

            <p className="mk-after">
              {t.wantsFolder ? `Choose ${t.name}'s code folder from the chat's Setup after hiring. ` : ""}
              {shared
                ? `${t.name} uses your own apps and harness; whoever shared it sees nothing of yours. The name, look, instructions, apps, schedules and skills can all be changed on its profile after adding it.${shared.droppedSchedules > 0 ? ` ${plural(shared.droppedSchedules, "schedule")} this Polly cannot read ${shared.droppedSchedules === 1 ? "was" : "were"} left out.` : ""}`
                : `The name, look, apps and schedules can all be changed on ${t.name}'s profile after hiring.`}
            </p>
          </div>
        )}

        {problem && !done && (
          <p className="mk-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
  return screen ? createPortal(sheet, screen) : sheet;
}

function Hired({ hired, template: t, appName, onClose }: { hired: Hired & { skills?: string[] }; template: Template; appName: (slug: string) => string; onClose: () => void }) {
  const a = hired.agent;
  const go = (fn: () => void) => {
    onClose();
    fn();
  };
  return (
    <div className="mk-done">
      <div className="mk-done-mark" aria-hidden>
        <svg viewBox="0 0 24 24" width="26" height="26">
          <path d="m6 12.5 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <h3>{a.name} joined the office</h3>
      <p>
        {a.name} is at a desk{t.studio ? ` in the ${t.where.replace("Works in the ", "")}` : " in the HQ"}
        {hired.schedules > 0 ? `, with ${plural(hired.schedules, "schedule")} on` : ""}.
        {hired.skills && hired.skills.length > 0 ? ` It came with ${plural(hired.skills.length, "skill")}: ${hired.skills.join(", ")}.` : ""}
        {t.schedules.length > 0 && hired.schedules === 0 && t.where === "Shared with a link" ? " Its schedules are paused; switch them on from its profile." : ""}
      </p>
      {hired.toLink.length > 0 && (
        <div className="mk-done-apps">
          <span>Not connected yet. {a.name} asks you to connect each one the first time it is needed:</span>
          <ul>
            {hired.toLink.map((slug) => (
              <li key={slug}>
                <AppIcon slug={slug} name={appName(slug)} size="xs" />
                {appName(slug)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mk-done-go">
        <button type="button" className="mk-btn is-go" tabIndex={-1} onClick={() => go(() => hubUi.openChat(a.id, false))}>
          Say hello to {a.name}
        </button>
        <button type="button" className="mk-btn" tabIndex={-1} onClick={() => go(() => (hubUi.openChat(a.id, false), hubUi.openProfile(a.id)))}>
          Open profile
        </button>
        <button type="button" className="mk-btn is-quiet" tabIndex={-1} onClick={onClose}>
          Keep browsing
        </button>
      </div>
    </div>
  );
}
