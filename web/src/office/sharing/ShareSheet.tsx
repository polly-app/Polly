// Sharing an agent from its profile. On the left, the agent's pass exactly as others will see it,
// on a canvas in its colour; on the right, what goes with the link (who it is, apps by name,
// schedules that arrive paused, the skills switched on here), what stays with you, and the link
// itself: make it, copy it, update it, turn it off. No account: this office keeps the link's key.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TONES } from "../agents/banner/pattern";
import { AppIcon } from "../apps/appIcons";
import { useAgentAvatars } from "../hub/avatars";
import { useEscape } from "../hub/escape";
import { hubStore, useHub } from "../hub/hubStore";
import { useApps } from "../marketplace/useMarket";
import { AgentPass } from "./AgentPass";
import type { ShareState } from "./types";
import "../skills/skills.css";
import "./sharing.css";

type Props = { agentId: string; name: string; onClose: () => void };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ago(ts: number): string {
  if (!ts) return "";
  const s = Math.max(0, Date.now() / 1000 - ts);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

async function copyText(text: string, field: HTMLElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older web views: copy a selection of the link itself.
    if (!field) return false;
    const range = document.createRange();
    range.selectNodeContents(field);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      sel?.removeAllRanges();
    }
  }
}

function Glyph({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden className="sh-glyph">
      <path d={d} />
    </svg>
  );
}
const G = {
  person: "M8 7.2a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2zM3 14c.5-2.6 2.5-4.2 5-4.2s4.5 1.6 5 4.2",
  apps: "M2.5 2.5h4.25v4.25H2.5zM9.25 2.5h4.25v4.25H9.25zM2.5 9.25h4.25v4.25H2.5zM9.25 9.25h4.25v4.25H9.25z",
  clock: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11M8 5v3.2l2.1 1.3",
  lock: "M4.5 7V5.5a3.5 3.5 0 0 1 7 0V7M3.5 7h9v6.5h-9z",
  check: "M3.5 8.5l3 3 6-7",
  copy: "M5.5 5.5h7v8h-7zM3.5 10.5v-8h7",
  link: "M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9",
  refresh: "M13 8a5 5 0 1 1-1.5-3.6M13 2.5v3h-3",
};

export function ShareSheet({ agentId, name, onClose }: Props) {
  const [state, setState] = useState<ShareState | null>(null);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const linkText = useRef<HTMLElement>(null);
  const copiedTimer = useRef<number>(0);
  useEscape(onClose);
  // The character the office shows it as goes with it, so it looks the same in other offices.
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const agent = data.agents.find((a) => a.id === agentId);
  const look = agent ? avatarOf(agent) : undefined;
  const apps = useApps();
  const appName = (slug: string) => apps[slug]?.name ?? slug;
  const base = `/agents/${encodeURIComponent(agentId)}/share`;

  useEffect(() => {
    hubStore.request<ShareState>("GET", base).then(
      (s) => {
        setState(s);
        setChosen(s.chosen);
      },
      (e: unknown) => setProblem(e instanceof Error ? e.message : "Sharing is not available."),
    );
  }, [base]);
  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const flashCopied = (ok: boolean) => {
    setCopied(ok);
    window.clearTimeout(copiedTimer.current);
    if (ok) copiedTimer.current = window.setTimeout(() => setCopied(false), 2200);
  };
  const run = async (what: string, work: () => Promise<ShareState>) => {
    setBusy(what);
    setProblem("");
    try {
      const s = await work();
      setState(s);
      setChosen(s.chosen);
      return s;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "That did not work.");
      return null;
    } finally {
      setBusy("");
    }
  };
  const share = () => {
    const had = !!state?.link;
    void run("share", () => hubStore.request<ShareState>("POST", base, { skills: chosen, look })).then(async (s) => {
      if (!s?.link) return;
      if (!had) setFresh(true);
      flashCopied(await copyText(s.link, linkText.current));
    });
  };

  const pkg = state?.package;
  const changed = !!state && !!chosen && (chosen.length !== state.chosen.length || chosen.some((n) => !state.chosen.includes(n)));
  const tint = TONES[pkg?.agent.banner.color ?? "purple"]?.[1] ?? "#7d6ff5";
  const skillCount = chosen?.length ?? 0;

  const screen = typeof document === "undefined" ? null : document.querySelector(".hub-screen");
  const sheet = (
    <div className="mk-sheet-wrap" role="presentation" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sh-sheet" role="dialog" aria-modal="true" aria-label={`Share ${name}`} style={{ ["--sh-tint" as string]: tint }}>
        <aside className="sh-stage">
          {pkg ? (
            <AgentPass
              name={pkg.agent.name}
              title={pkg.agent.title}
              summary={pkg.agent.profile?.summary}
              look={look ?? pkg.agent.look}
              banner={pkg.agent.banner}
              seed={agentId}
              apps={pkg.apps.map((a) => a.app)}
              skills={skillCount}
              schedules={pkg.schedules.length}
              appName={appName}
              stub={busy === "share" && !state?.link ? { kind: "loading" } : state?.link ? { kind: "link", link: state.link, fresh } : { kind: "none" }}
            />
          ) : (
            <AgentPass name="" title="" look="" banner={{ color: "purple", pattern: "dither" }} seed={agentId} apps={[]} skills={0} schedules={0} stub={{ kind: "none" }} ghost />
          )}
          <p className="sh-stage-note">This is what people see when they open the link.</p>
        </aside>

        <div className="sh-main">
          <header className="sh-head">
            <div>
              <span className="sh-kicker">
                <Glyph d={G.link} size={13} />
                Share link
              </span>
              <h2>Share {name}</h2>
            </div>
            <button type="button" className="sh-close" tabIndex={-1} onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <p className="sh-lead">Anyone with the link can add their own copy of {name}. It runs on their harness with their apps, and they never see anything of yours.</p>

          {!state ? (
            <p className="sh-muted">{problem || "Getting it ready…"}</p>
          ) : (
            <div className="sh-scroll">
              <section className="sh-group">
                <h3>Goes with the link</h3>
                <ul className="sh-rows">
                  <li>
                    <span className="sh-tile">
                      <Glyph d={G.person} />
                    </span>
                    <span className="sh-row-text">
                      <b>Who {name} is</b>
                      <small>Name, look, title, how it works{pkg!.agent.instructions.trim() ? " and its instructions" : ""}</small>
                    </span>
                  </li>
                  <li>
                    <span className="sh-tile">
                      <Glyph d={G.apps} />
                    </span>
                    <span className="sh-row-text">
                      <b>{pkg!.apps.length ? plural(pkg!.apps.length, "app") : "No apps"}</b>
                      <small>{pkg!.apps.length ? "By name only. They sign in to their own." : "It uses no connected apps."}</small>
                    </span>
                    {pkg!.apps.length > 0 && (
                      <span className="sh-row-icons">
                        {pkg!.apps.slice(0, 4).map((a) => (
                          <AppIcon key={a.app} slug={a.app} name={appName(a.app)} size="xs" />
                        ))}
                      </span>
                    )}
                  </li>
                  <li>
                    <span className="sh-tile">
                      <Glyph d={G.clock} />
                    </span>
                    <span className="sh-row-text">
                      <b>{pkg!.schedules.length ? plural(pkg!.schedules.length, "schedule") : "No schedules"}</b>
                      <small>{pkg!.schedules.length ? "They arrive paused until switched on." : "Nothing runs on a timer."}</small>
                    </span>
                  </li>
                </ul>
              </section>

              {state.skills.length > 0 && (
                <section className="sh-group">
                  <h3>
                    Skills <span>{skillCount} of {state.skills.length}</span>
                  </h3>
                  <ul className="sh-rows is-skills">
                    {state.skills.map((s) => {
                      const on = !!chosen?.includes(s.name);
                      return (
                        <li key={s.name}>
                          <span className="sh-row-text">
                            <b className="sh-mono">{s.name}</b>
                            <small>
                              {s.description}
                              {s.everyone ? " Every agent in your office has this one." : ""}
                            </small>
                          </span>
                          <label className="sk-switch" title={on ? "Leave it out" : "Send it with the link"}>
                            <input type="checkbox" checked={on} tabIndex={-1} onChange={(e) => setChosen((c) => (e.target.checked ? [...(c ?? []), s.name] : (c ?? []).filter((n) => n !== s.name)))} />
                            <span aria-hidden />
                            <span className="sk-sr">{on ? "Sent" : "Not sent"}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <section className="sh-group">
                <h3>Stays with you</h3>
                <div className="sh-private">
                  <span className="sh-tile is-quiet">
                    <Glyph d={G.lock} />
                  </span>
                  <p>Its memory and chats, its files and folder, your app sign-ins, the Vault, and anything about you.</p>
                </div>
              </section>

              {state.leftOut.length > 0 && <p className="sh-muted">Left out: {state.leftOut.join("; ")}.</p>}
            </div>
          )}

          {problem && state && (
            <p className="sh-problem" role="alert">
              {problem}
            </p>
          )}

          {state && (
            <footer className="sh-foot">
              {state.link ? (
                <>
                  <div className="sh-linkbox" data-fresh={fresh || undefined}>
                    <span className="sh-linkbox-text" ref={linkText} title={state.link}>
                      {state.link}
                    </span>
                    <button type="button" className="sh-btn is-go" tabIndex={-1} onClick={() => void copyText(state.link!, linkText.current).then(flashCopied)}>
                      <Glyph d={copied ? G.check : G.copy} size={14} />
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>
                  {confirmOff ? (
                    <div className="sh-confirm" role="group" aria-label="Turn the link off">
                      <span>Turn the link off? It stops working for everyone. Agents already added keep working.</span>
                      <button type="button" className="sh-btn" tabIndex={-1} onClick={() => setConfirmOff(false)}>
                        Keep it
                      </button>
                      <button
                        type="button"
                        className="sh-btn is-bad"
                        tabIndex={-1}
                        disabled={!!busy}
                        onClick={() =>
                          void run("off", () => hubStore.request<ShareState>("DELETE", base)).then(() => {
                            setConfirmOff(false);
                            setFresh(false);
                          })
                        }
                      >
                        {busy === "off" ? "Turning off…" : "Turn off"}
                      </button>
                    </div>
                  ) : (
                    <div className="sh-foot-row">
                      <span className="sh-muted">
                        Updated {ago(state.updatedAt)}. {changed ? "Your skill choices are not on the link yet." : "Changed something? Update so new adds get it."}
                      </span>
                      <button type="button" className="sh-link-btn is-bad" tabIndex={-1} onClick={() => setConfirmOff(true)}>
                        Turn off
                      </button>
                      <button type="button" className="sh-btn" data-attention={changed || undefined} tabIndex={-1} disabled={!!busy} onClick={share}>
                        <Glyph d={G.refresh} size={14} />
                        {busy === "share" ? "Updating…" : "Update link"}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="sh-create">
                  <button type="button" className="sh-btn is-go is-big" tabIndex={-1} disabled={!!busy} onClick={share}>
                    <Glyph d={G.link} size={15} />
                    {busy === "share" ? "Making the link…" : "Create link"}
                  </button>
                  <span className="sh-muted">No account needed. Only this office can change the link or turn it off. Keys and tokens are refused.</span>
                </div>
              )}
            </footer>
          )}
        </div>
      </div>
    </div>
  );
  return screen ? createPortal(sheet, screen) : sheet;
}
