// Hiring a template: one sheet, everything ready so "Hire" works straight away. On the left the
// agent's own card, edited in place (name, look, colour); on the right what it does, the apps it
// will use (each ticked app is the user's grant), its schedules, and how it runs. After hiring, the
// sheet says what is left (apps to connect) and opens the chat or the profile.

import { createPortal } from "react-dom";
import { useMemo, useState } from "react";
import { Banner } from "../agents/banner/Banner";
import { COLORS, PATTERNS, PATTERN_LABEL, TONES } from "../agents/banner/pattern";
import { AppIcon } from "../apps/appIcons";
import { INSTALLED_AVATARS } from "../characters/catalog";
import type { BannerColor, BannerPattern } from "../hub/contract";
import { useEscape } from "../hub/escape";
import { Face } from "../hub/Face";
import { hubStore, useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { defaultSchedules, plural, scheduleLine } from "./marketState";
import type { Catalog, Hired, Template } from "./types";
import { HarnessLogo } from "../agents/HarnessLogo";
import { setupLine, useOfficeHarness } from "../harness/HarnessForm";
import { useApps } from "./useMarket";

type Props = { template: Template; catalog: Catalog; onClose: () => void };

const LEVEL: Record<string, string> = { read: "Read", write: "Read and write" };

export function HireSheet({ template: t, catalog, onClose }: Props) {
  const { status } = useHub();
  const apps = useApps();
  const office = useOfficeHarness();
  const [name, setName] = useState(t.name);
  const [look, setLook] = useState(t.look);
  const [color, setColor] = useState<BannerColor>(t.accent);
  const [pattern, setPattern] = useState<BannerPattern>(t.pattern);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(t.apps.map((a) => a.app)));
  const [schedules, setSchedules] = useState<Set<number>>(() => new Set(defaultSchedules(t)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState<Hired | null>(null);
  const [looking, setLooking] = useState(false);
  useEscape(onClose);

  const appName = (slug: string) => apps[slug]?.name ?? catalog.apps?.find((a) => a.slug === slug)?.name ?? slug;
  const trimmed = name.trim();
  // The looks to pick from: the template's first, then the rest of the same kind.
  const looks = useMemo(() => {
    const female = t.look.includes("Female");
    const same = INSTALLED_AVATARS.filter((a) => a.id.includes("Female") === female && a.id !== t.look);
    const other = INSTALLED_AVATARS.filter((a) => a.id.includes("Female") !== female);
    return [t.look, ...same.map((a) => a.id), ...other.map((a) => a.id)];
  }, [t.look]);

  const toggle = <T,>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const hire = async () => {
    if (!trimmed || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const hired = await hubStore.request<Hired>("POST", `/marketplace/${t.id}/hire`, {
        name: trimmed,
        look,
        apps: [...picked],
        schedules: [...schedules],
      });
      let agent = hired.agent;
      // The colour and pattern chosen here (the backend takes the template's at hire).
      if (color !== t.accent || pattern !== t.pattern) {
        agent = await hubStore.request("PATCH", `/agents/${agent.id}`, { banner: { color, pattern } });
      }
      setDone({ ...hired, agent });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "The hire did not go through.");
    } finally {
      setBusy(false);
    }
  };

  const screen = typeof document === "undefined" ? null : document.querySelector(".hub-screen");
  const sheet = (
    <div className="mk-sheet-wrap" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="mk-sheet" role="dialog" aria-modal="true" aria-label={`Hire ${t.name}, ${t.title}`}>
        <aside className="mk-sheet-card">
          <div className="mk-sheet-banner">
            <Banner banner={{ color, pattern }} seed={t.id} cell={5} />
            <button type="button" className="mk-x" tabIndex={-1} onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </div>
          <div className="mk-sheet-who">
            <button type="button" className="mk-face-btn" tabIndex={-1} onClick={() => setLooking((v) => !v)} aria-expanded={looking} title="Change the look">
              <Face avatar={look} size="xxl" banner={{ color, pattern }} seed={t.id} alive />
              <span className="mk-face-edit">Look</span>
            </button>
            <label className="mk-name">
              <span className="mk-hi">Hi, I'm</span>
              <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Name" spellCheck={false} />
            </label>
            <span className="mk-role is-big">{t.title}</span>
            <p className="mk-sheet-summary">{t.profile.summary}</p>
            <span className="mk-where">
              <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden>
                <path d="M3 13.5V5l5-3 5 3v8.5M6.5 13.5v-4h3v4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              </svg>
              {t.where}
            </span>
          </div>

          {looking && (
            <div className="mk-looks">
              <h4>Look</h4>
              <div className="mk-look-row" role="radiogroup" aria-label="Character">
                {looks.map((id) => (
                  <button key={id} type="button" role="radio" aria-checked={look === id} tabIndex={-1} onClick={() => setLook(id)} className="mk-look">
                    <Face avatar={id} size="lg" />
                  </button>
                ))}
              </div>
              <h4>Colour</h4>
              <div className="mk-swatches" role="radiogroup" aria-label="Colour">
                {COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} tabIndex={-1} onClick={() => setColor(c)} style={{ background: TONES[c][1] }} />
                ))}
              </div>
              <h4>Pattern</h4>
              <div className="mk-patterns" role="radiogroup" aria-label="Pattern">
                {PATTERNS.map((p) => (
                  <button key={p} type="button" role="radio" aria-checked={pattern === p} tabIndex={-1} onClick={() => setPattern(p)}>
                    <Banner banner={{ color, pattern: p }} seed={t.id} cell={3} animate={false} />
                    <span>{PATTERN_LABEL[p]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <div className="mk-sheet-main">
          {done ? (
            <Hired hired={done} template={t} appName={appName} onClose={onClose} />
          ) : (
            <>
              <div className="mk-sheet-scroll">
                <section className="mk-block">
                  <h3>How {trimmed || t.name} works</h3>
                  <ol className="mk-steps">
                    {t.profile.howItWorks.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <div className="mk-rules">
                    <div>
                      <h4>Always</h4>
                      <ul>
                        {t.profile.always.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="is-never">
                      <h4>Never</h4>
                      <ul>
                        {t.profile.never.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  {t.profile.helpers.length > 0 && (
                    <p className="mk-helpers">
                      <b>Asks for help:</b> {t.profile.helpers.map((h) => `${h.who} (${h.when})`).join("; ")}.
                      {t.profile.askUser && <> Goes to you {t.profile.askUser.charAt(0).toLowerCase() + t.profile.askUser.slice(1)}</>}
                    </p>
                  )}
                  <p className="mk-fine">Every part of this can be changed on {trimmed || t.name}'s profile after hiring.</p>
                </section>

                <section className="mk-block">
                  <h3>
                    Apps <span className="mk-count">{picked.size} of {t.apps.length}</span>
                  </h3>
                  <ul className="mk-list">
                    {t.apps.map((a) => {
                      const app = apps[a.app];
                      const linked = app?.state === "linked";
                      return (
                        <li key={a.app}>
                          <label className="mk-row">
                            <input type="checkbox" checked={picked.has(a.app)} onChange={() => setPicked((s) => toggle(s, a.app))} />
                            <AppIcon slug={a.app} name={appName(a.app)} size="sm" />
                            <span className="mk-row-text">
                              <b>{appName(a.app)}</b>
                              <small>To {a.why}</small>
                            </span>
                            <span className="mk-level">{LEVEL[a.level]}</span>
                            <span className="mk-state" data-linked={linked || undefined}>
                              {linked ? "Connected" : "Connect later"}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mk-fine">Sending, posting, deleting, paying and booking always ask you first, whatever the level.</p>
                </section>

                {t.schedules.length > 0 && (
                  <section className="mk-block">
                    <h3>
                      Schedules <span className="mk-count">{schedules.size} on</span>
                    </h3>
                    <ul className="mk-list">
                      {t.schedules.map((r, i) => (
                        <li key={r.name}>
                          <label className="mk-row is-schedule">
                            <input type="checkbox" checked={schedules.has(i)} onChange={() => setSchedules((s) => toggle(s, i))} />
                            <span className="mk-row-text">
                              <b>{r.name}</b>
                              <small className="mk-when">{scheduleLine(r)}</small>
                              <q>{r.message}</q>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    <p className="mk-fine">Polly sends each message to {trimmed || t.name} at its times. Change or pause them any time.</p>
                  </section>
                )}

                <section className="mk-block">
                  <h3>Runs on</h3>
                  {status.source === "fake" || !office.setup ? (
                    <p className="mk-fine">The built-in demo runs on a script. Connect Polly's backend to hire onto your harness.</p>
                  ) : (
                    <div className="mk-runs">
                      {office.harness && <HarnessLogo id={office.harness.id} name={office.harness.name} size={22} />}
                      <span>
                        <b>{office.harness?.name ?? office.setup.harness}</b>
                        <small>{office.setup.ready ? setupLine(office.setup, office.harness) : office.setup.problem}</small>
                      </span>
                    </div>
                  )}
                  <p className="mk-fine">Every agent runs on the office's harness. Change it in Settings, Agent harness.</p>
                  {t.wantsFolder && <p className="mk-fine">Choose the code folder from the chat's Setup after hiring.</p>}
                </section>
              </div>
              <footer className="mk-sheet-foot">
                {problem && <p className="mk-problem">{problem}</p>}
                <button type="button" className="mk-btn" tabIndex={-1} onClick={onClose}>
                  Cancel
                </button>
                <button type="button" className="mk-btn is-go" tabIndex={-1} disabled={!trimmed || busy} onClick={() => void hire()}>
                  {busy ? "Hiring…" : `Hire ${trimmed || t.name}`}
                </button>
              </footer>
            </>
          )}
        </div>
      </div>
    </div>
  );
  return screen ? createPortal(sheet, screen) : sheet;
}

function Hired({ hired, template: t, appName, onClose }: { hired: Hired; template: Template; appName: (slug: string) => string; onClose: () => void }) {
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
        {hired.schedules > 0 ? `, with ${plural(hired.schedules, "schedule")} set up` : ""}.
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
