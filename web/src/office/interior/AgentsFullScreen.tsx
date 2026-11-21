// The agents dashboard full screen over the 3D, opened with F at the CEO office's wall screen
// (officeUi.ts). The same numbers as the wall (dashboardModel.ts), and things to do with them:
// open someone's chat, go to them, answer an approval, open a department. Esc (or F) closes it.
// While it is open the mouse is free and the world hears no keys. Also the F hint at the wall.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useDepartments } from "../departments/departmentStore";
import { deptUi } from "../departments/deptUi";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent, AgentState, Approval } from "../hub/contract";
import type React from "react";
import { Face } from "../hub/Face";
import { hubStore, useHub } from "../hub/hubStore";
import { hubUi, useHubUi } from "../hub/hubUi";
import { teleportTo } from "../map/teleport";
import { activityLog } from "./activityLog";
import { type Dashboard, dashboardModel, type DashPerson } from "./dashboardModel";
import { agentLevel, useDeskState } from "./deskStore";
import { officeUi, useOfficeUi } from "./officeUi";
import { useTheme } from "./themeStore";
import "../departments/departments.css";
import "../hub/hub.css";
import "../ui/puffy.css";
import "./dashboard.css";

/** The clock, to the half minute: ages stay current while the dashboard is up. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

/** A card title with its coloured bar, as on the wall. */
function CardTitle({ tone, children, aside }: { tone: Tone; children: string; aside?: React.ReactNode }) {
  return (
    <header className="dash-card-head">
      <h2 data-tone={tone}>{children}</h2>
      {aside}
    </header>
  );
}

type Tone = "purple" | "blue" | "amber" | "green" | "red" | "slate";
const STATE_TONE: Record<AgentState, Tone> = { working: "green", needs_you: "amber", stuck: "red", offline: "slate", idle: "blue" };

function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className="dash-chip-tint" data-tone={tone}>
      {children}
    </span>
  );
}

/** The two hours of activity as a small area line. */
function Spark({ values }: { values: number[] }) {
  const most = Math.max(...values, 1);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${40 - (v / most) * 36}`);
  return (
    <svg className="dash-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="dash-spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,40 ${pts.join(" ")} 100,40`} fill="url(#dash-spark-fill)" />
      <polyline points={pts.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function Kpis({ d }: { d: Dashboard }) {
  const now = d.pulse[d.pulse.length - 1];
  const most = Math.max(...d.askMinutes, 1);
  const slots = Math.min(Math.max(d.asks.length, 1), 10);
  return (
    <div className="dash-kpis">
      <section className="dash-card dash-kpi">
        <CardTitle tone="purple" aside={<span className="dash-kpi-note">Working {d.counts.working} · Idle {d.counts.idle}</span>}>
          Team at work
        </CardTitle>
        <div className="dash-kpi-row">
          <b>{Math.round(d.share * 100)}%</b>
          <Chip tone={d.mood === "Busy" ? "purple" : d.mood === "Steady" ? "green" : "slate"}>{d.mood}</Chip>
        </div>
        <span className="dash-meter" aria-hidden>
          <i style={{ width: `${Math.max(d.share * 100, d.share > 0 ? 4 : 0)}%` }} />
        </span>
      </section>
      <section className="dash-card dash-kpi">
        <CardTitle tone="amber" aside={<span className="dash-kpi-note">{d.asks.length ? `oldest ${d.oldest}` : "All clear"}</span>}>
          Waiting on you
        </CardTitle>
        <div className="dash-kpi-row">
          <b data-tone={d.asks.length ? "amber" : undefined}>{d.asks.length}</b>
        </div>
        <span className="dash-slots" aria-hidden>
          {Array.from({ length: slots }, (_, i) => (
            <i key={i} style={{ opacity: i < d.asks.length ? 0.35 + 0.65 * Math.min(d.askMinutes[i] / most, 1) : undefined }} data-on={i < d.asks.length || undefined} />
          ))}
        </span>
      </section>
      <section className="dash-card dash-kpi dash-kpi-activity">
        <CardTitle tone="green" aside={<span className="dash-kpi-note">last 2 hours</span>}>
          Activity
        </CardTitle>
        <div className="dash-kpi-row">
          <b>{d.recent}</b>
          <Chip tone={now ? "green" : "slate"}>{now ? `+${now} now` : "calm"}</Chip>
        </div>
        <Spark values={d.pulse} />
      </section>
    </div>
  );
}

function TeamColumns({ d }: { d: Dashboard }) {
  const cols: { label: string; n: number; tone: Tone }[] = [
    { label: "Working", n: d.counts.working, tone: "green" },
    { label: "Need you", n: d.counts.needs_you, tone: "amber" },
    { label: "Stuck", n: d.counts.stuck + d.counts.offline, tone: "red" },
    { label: "Idle", n: d.counts.idle, tone: "blue" },
  ];
  return (
    <div className="dash-cols">
      {cols.map((c) => (
        <div key={c.label} className="dash-col-stat" data-tone={c.tone} data-on={c.n > 0 || undefined}>
          <span>{c.label}</span>
          <b>{c.n}</b>
          <i aria-hidden />
        </div>
      ))}
    </div>
  );
}

function ActivityTable({ d, avatarOf }: { d: Dashboard; avatarOf: (id: string) => string | null }) {
  if (!d.rows.length) return <div className="dash-empty"><b>Nothing has happened yet</b></div>;
  return (
    <table className="dash-table">
      <thead>
        <tr>
          <th>Time</th>
          <th>Agent</th>
          <th>Activity</th>
          <th>Floor</th>
          <th>Status</th>
          <th className="dash-num">For</th>
        </tr>
      </thead>
      <tbody>
        {d.rows.map((r) => {
          const avatar = avatarOf(r.agentId);
          return (
            <tr key={r.id}>
              <td className="dash-num-left">{r.time}</td>
              <td>
                <span className="dash-who-cell">
                  {avatar && <Face avatar={avatar} size="xs" />}
                  {r.who}
                </span>
              </td>
              <td className="dash-text">{r.text}</td>
              <td className="dash-muted">{r.place}</td>
              <td>
                <Chip tone={STATE_TONE[r.state]}>{r.stateLabel}</Chip>
              </td>
              <td className="dash-num">{r.span || "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PersonRow({ p, agent, avatar }: { p: DashPerson; agent: Agent | undefined; avatar: string }) {
  const trouble = p.state === "stuck" || p.state === "offline";
  return (
    <li className="dash-person">
      <Face avatar={avatar} size="sm" />
      <div className="dash-who">
        <b>{p.name}</b>
        <span data-tone={trouble ? "bad" : undefined}>{trouble ? `${p.place} · ${p.stateLabel}` : p.place}</span>
      </div>
      <div className="dash-doing">
        <span>{p.task || (p.chief ? "Planning the work" : p.stateLabel)}</span>
        {p.activity && <small>{p.activity}</small>}
      </div>
      <div className="dash-actions">
        <button
          type="button"
          className="dash-btn"
          onClick={() => {
            officeUi.close();
            hubUi.openChat(p.id, agent?.role === "chief");
          }}
        >
          Chat
        </button>
        <button
          type="button"
          className="dash-btn"
          onClick={() => {
            officeUi.close();
            void teleportTo({ kind: "agent", agentId: p.id });
          }}
        >
          Go to
        </button>
      </div>
    </li>
  );
}

function Ask({ a, approval }: { a: Dashboard["asks"][number]; approval: Approval | undefined }) {
  const [busy, setBusy] = useState(false);
  return (
    <li className="dash-ask">
      <div className="dash-ask-top">
        <span className="dash-tag" data-kind={a.kind}>
          {a.kind === "question" ? "Question" : "Approval"}
        </span>
        <span className="dash-age">{a.age}</span>
      </div>
      <b className="dash-ask-title">{a.title}</b>
      {a.detail && <p className="dash-ask-detail">{a.detail}</p>}
      <div className="dash-ask-foot">
        <span className="dash-from">from {a.who}</span>
        <span className="dash-ask-options">
          {a.kind === "approval" && approval?.options.length ? (
            approval.options.map((o) => (
              <button
                key={o.id}
                type="button"
                className="dash-btn"
                data-kind={o.kind}
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void hubStore.resolve(a.id, o.id).finally(() => setBusy(false));
                }}
              >
                {o.label}
              </button>
            ))
          ) : (
            <button
              type="button"
              className="dash-btn"
              onClick={() => {
                const i = hubStore.get().data.approvals.findIndex((x) => x.id === a.id);
                officeUi.close();
                hubUi.open("needs");
                if (i >= 0) hubUi.selectNeed(i);
              }}
            >
              Answer
            </button>
          )}
        </span>
      </div>
    </li>
  );
}

export function AgentsFullScreen() {
  const { open } = useOfficeUi();
  const { data } = useHub();
  const depts = useDepartments();
  const desks = useDeskState();
  const avatarOf = useAgentAvatars();
  const theme = useTheme();
  const root = useRef<HTMLElement>(null);
  const now = useNow(open);
  const log = useSyncExternalStore(activityLog.subscribe, activityLog.get);
  useEffect(() => activityLog.start(hubStore), []);

  useEffect(() => {
    if (!open) return;
    exploreInput.reset();
    releaseMouse(true);
    root.current?.focus({ preventScroll: true });
    return () => {
      if (modeStore.get() === "explore" && !hubUi.get().open) armMouseLook();
    };
  }, [open]);

  if (!open) return null;
  const d = dashboardModel(data, depts.data, now, (id) => agentLevel(desks, id), log);
  const byId = new Map(data.agents.map((a) => [a.id, a]));
  const approvals = new Map(data.approvals.map((a) => [a.id, a]));
  const active = [...d.trouble, ...d.working];
  // Everyone else, by floor.
  const floors = new Map<string, DashPerson[]>();
  for (const p of d.everyone) {
    const key = p.chief ? "Top floor" : p.place;
    floors.set(key, [...(floors.get(key) ?? []), p]);
  }
  return (
    <div className="hub-root dash-root pf" data-theme={theme}>
      <section className="dash" ref={root} tabIndex={-1} role="dialog" aria-label="Agents dashboard">
        <header className="dash-head">
          <div>
            <p className="dash-greet">{d.greeting}</p>
            <h1 className="dash-title">Your office</h1>
          </div>
          <div className="dash-head-side">
            <span className="dash-date">{d.date}</span>
            <button type="button" className="dash-btn dash-back" onClick={() => officeUi.close()}>
              Back to the office <kbd className="hub-kbd">Esc</kbd>
            </button>
          </div>
        </header>
        <Kpis d={d} />
        <div className="dash-main">
          <div className="dash-col">
            <section className="dash-card dash-panel">
              <CardTitle tone="blue">Activity log</CardTitle>
              <ActivityTable d={d} avatarOf={(id) => (byId.get(id) ? avatarOf(byId.get(id)!) : null)} />
            </section>
            <section className="dash-card dash-panel">
              <CardTitle tone="green" aside={<span className="dash-kpi-note">{d.counts.working} of {d.total}</span>}>
                Working now
              </CardTitle>
              {active.length ? (
                <ul className="dash-list">
                  {active.map((p) => (
                    <PersonRow key={p.id} p={p} agent={byId.get(p.id)} avatar={avatarOf(byId.get(p.id)!)} />
                  ))}
                </ul>
              ) : (
                <div className="dash-empty">
                  <b>Nobody is working right now</b>
                  <span>Ask the Chief of Staff for a plan, and the team gets going.</span>
                </div>
              )}
            </section>
          </div>
          <div className="dash-col">
            <section className="dash-card dash-panel">
              <CardTitle tone="purple" aside={<span className="dash-kpi-note">{d.total} {d.total === 1 ? "person" : "people"}</span>}>
                Team
              </CardTitle>
              <TeamColumns d={d} />
              <div className="dash-floors">
                {[...floors].map(([floor, people]) => (
                  <div key={floor} className="dash-floor">
                    <h4>{floor}</h4>
                    <div className="dash-chips">
                      {people.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="dash-chip"
                          data-state={p.state}
                          onClick={() => {
                            officeUi.close();
                            hubUi.openChat(p.id, p.chief);
                          }}
                        >
                          <Face avatar={avatarOf(byId.get(p.id)!)} size="xs" />
                          <span>{p.name}</span>
                          <small>{p.stateLabel}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
            <section className="dash-card dash-panel">
              <CardTitle tone="amber" aside={<span className="dash-kpi-note">{d.asks.length}</span>}>
                Waiting on you
              </CardTitle>
              {d.asks.length ? (
                <ul className="dash-list">
                  {d.asks.map((a) => (
                    <Ask key={a.id} a={a} approval={approvals.get(a.id)} />
                  ))}
                </ul>
              ) : (
                <div className="dash-empty">
                  <b>Nothing waits on you</b>
                  <span>Approvals and questions show up here.</span>
                </div>
              )}
            </section>
            {d.departments.length > 0 && (
              <section className="dash-card dash-panel">
                <CardTitle tone="slate">Departments</CardTitle>
                <ul className="dash-list">
                  {d.departments.map((dp) => (
                    <li key={dp.id} className="dash-dept">
                      <b>{dp.name}</b>
                      <span data-tone={dp.review ? "warn" : undefined}>
                        {[dp.review ? `${dp.review} to review` : "", dp.making ? `${dp.making} being made` : ""].filter(Boolean).join(" · ")}
                      </span>
                      <button
                        type="button"
                        className="dash-btn"
                        onClick={() => {
                          officeUi.close();
                          deptUi.openFullScreen(dp.id);
                        }}
                      >
                        Open
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

/** "F View the dashboard" while the player stands at the wall screen. */
export function OfficeHint() {
  const { near, open } = useOfficeUi();
  const hub = useHubUi();
  const theme = useTheme();
  if (!near || open || hub.open) return null;
  return (
    <div className="pf dpt-hint" data-theme={theme} aria-live="polite">
      <kbd className="dpt-kbd">F</kbd> View the dashboard
    </div>
  );
}
