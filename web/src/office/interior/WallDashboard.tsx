// The CEO office's wall screen as live HTML (shown through ScreenHtml when the screen is near
// enough to read). Laid out on the same 2048 x 1024 grid, with the same colours and sizes, as the
// canvas texture (wallScreenCanvas.ts) that shows from afar, so the hand-over is only a gain in
// sharpness. Read-only: F opens the full-screen dashboard (AgentsFullScreen.tsx) to act on it.

import { type CSSProperties, useEffect, useState, useSyncExternalStore } from "react";
import { portraitUrl, thumbUrl } from "../characters/catalog";
import { useDepartments } from "../departments/departmentStore";
import { useAgentAvatars } from "../hub/avatars";
import type { AgentState } from "../hub/contract";
import { useHub } from "../hub/hubStore";
import { activityLog } from "./activityLog";
import { type Dashboard, dashboardModel } from "./dashboardModel";
import { agentLevel, useDeskState } from "./deskStore";
import type { Theme } from "./themes";
import { DASH_LOOK, type DashLook, SCREEN_HEIGHT, SCREEN_WIDTH } from "./wallScreenCanvas";
import "./wallDashboard.css";

const TONE: Record<AgentState, keyof DashLook> = { working: "green", needs_you: "amber", stuck: "red", offline: "slate", idle: "blue" };

/** The look's colours as CSS variables (--wsd-page, --wsd-ink, …). */
const vars = (look: DashLook): CSSProperties => Object.fromEntries(Object.entries(look).map(([k, v]) => [`--wsd-${k}`, v])) as CSSProperties;

/** The clock, to the half minute, as the texture redraws. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

function Title({ tone, children }: { tone: keyof DashLook; children: string }) {
  return (
    <h3 className="wsd-title" style={{ "--wsd-tone": `var(--wsd-${tone})` } as CSSProperties}>
      {children}
    </h3>
  );
}

function Chip({ tone, children, size }: { tone: keyof DashLook; children: string; size?: number }) {
  return (
    <span className="wsd-chip" style={{ "--wsd-tone": `var(--wsd-${tone})`, fontSize: size } as CSSProperties}>
      {children}
    </span>
  );
}

/** A round face, as on the texture: the portrait, its thumbnail when it has none, or an initial. */
function Face({ avatar, name }: { avatar: string | null; name: string }) {
  const [fallback, setFallback] = useState(false);
  if (!avatar) return <span className="wsd-face">{name.slice(0, 1)}</span>;
  return (
    <span className="wsd-face">
      <img src={fallback ? thumbUrl(avatar) : portraitUrl(avatar)} alt="" draggable={false} onError={() => setFallback(true)} />
    </span>
  );
}

function Kpis({ d }: { d: Dashboard }) {
  const asks = d.asks.length;
  const slots = Math.min(Math.max(asks, 1), 10);
  const most = Math.max(...d.askMinutes, 1);
  const now = d.pulse[d.pulse.length - 1];
  const peak = Math.max(...d.pulse, 1);
  const pts = d.pulse.map((v, i) => `${(i / (d.pulse.length - 1)) * 100},${96 - (v / peak) * 96}`).join(" ");
  return (
    <div className="wsd-kpis">
      <section className="wsd-card wsd-kpi">
        <Title tone="purple">Team at work</Title>
        <div className="wsd-kpi-row">
          <b>{Math.round(d.share * 100)}%</b>
          <Chip tone={d.mood === "Busy" ? "purple" : d.mood === "Steady" ? "green" : "slate"}>{d.mood}</Chip>
          <span className="wsd-note">
            Working {d.counts.working}
            <span className="wsd-sep">·</span>Idle {d.counts.idle}
          </span>
        </div>
        <span className="wsd-meter">
          <i style={{ width: d.share > 0 ? `max(26px, ${d.share * 100}%)` : 0 }} />
        </span>
      </section>
      <section className="wsd-card wsd-kpi">
        <Title tone="amber">Waiting on you</Title>
        <div className="wsd-kpi-row">
          <b data-warn={asks > 0 || undefined}>{asks}</b>
          <span className="wsd-note">{asks ? `oldest ${d.oldest}` : "All clear"}</span>
        </div>
        <span className="wsd-slots">
          {Array.from({ length: slots }, (_, i) => (
            <i key={i} style={i < asks ? { opacity: 0.35 + 0.65 * Math.min(d.askMinutes[i] / most, 1), background: "var(--wsd-amber)" } : undefined} />
          ))}
        </span>
      </section>
      <section className="wsd-card wsd-kpi wsd-kpi-activity">
        <Title tone="green">Activity</Title>
        <span className="wsd-note wsd-note-top">last 2 hours</span>
        <div className="wsd-kpi-row">
          <b>{d.recent}</b>
          <Chip tone={now ? "green" : "slate"}>{now ? `+${now} now` : "calm"}</Chip>
        </div>
        <svg className="wsd-spark" viewBox="0 0 100 96" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="wsd-spark-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--wsd-green)" stopOpacity="0.28" />
              <stop offset="1" stopColor="var(--wsd-green)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,96 ${pts} 100,96`} fill="url(#wsd-spark-fill)" />
          <polyline points={pts} fill="none" stroke="var(--wsd-green)" strokeWidth="4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      </section>
    </div>
  );
}

function Activity({ d, avatarOf }: { d: Dashboard; avatarOf: (id: string) => string | null }) {
  // As many rows as the texture fits.
  const rows = d.rows.slice(0, 5);
  return (
    <section className="wsd-card wsd-log">
      <Title tone="blue">Activity log</Title>
      <div className="wsd-grid wsd-grid-head">
        <span>Time</span>
        <span>Agent</span>
        <span>Activity</span>
        <span>Floor</span>
        <span>Status</span>
        <span className="wsd-right">For</span>
      </div>
      {rows.length ? (
        rows.map((r) => (
          <div key={r.id} className="wsd-grid wsd-row">
            <span>{r.time}</span>
            <span className="wsd-who">
              <Face avatar={avatarOf(r.agentId)} name={r.who} />
              <b>{r.who}</b>
            </span>
            <span className="wsd-clip">{r.text}</span>
            <span className="wsd-clip wsd-muted">{r.place}</span>
            <span>
              <Chip tone={TONE[r.state]} size={22}>
                {r.stateLabel}
              </Chip>
            </span>
            <span className="wsd-right" data-faint={!r.span || undefined}>
              {r.span || "—"}
            </span>
          </div>
        ))
      ) : (
        <p className="wsd-empty">Nothing has happened yet</p>
      )}
    </section>
  );
}

function Team({ d }: { d: Dashboard }) {
  const cols: { label: string; n: number; tone: keyof DashLook }[] = [
    { label: "Working", n: d.counts.working, tone: "green" },
    { label: "Need you", n: d.counts.needs_you, tone: "amber" },
    { label: "Stuck", n: d.counts.stuck + d.counts.offline, tone: "red" },
    { label: "Idle", n: d.counts.idle, tone: "blue" },
  ];
  // Two fit, or one above the departments line (as on the texture).
  const shown = d.asks.slice(0, d.departments.length ? 1 : 2);
  const dept = d.departments[0];
  return (
    <section className="wsd-card wsd-team">
      <Title tone="purple">Team</Title>
      <span className="wsd-note wsd-note-top">
        {d.total} {d.total === 1 ? "person" : "people"}
      </span>
      <div className="wsd-cols">
        {cols.map((c) => (
          <div key={c.label} className="wsd-col" style={{ "--wsd-tone": `var(--wsd-${c.tone})` } as CSSProperties} data-on={c.n > 0 || undefined}>
            <span className="wsd-clip">{c.label}</span>
            <b>{c.n}</b>
            <i />
          </div>
        ))}
      </div>
      <div className="wsd-asks">
        <h4>
          Waiting on you
          {d.asks.length > shown.length && <span className="wsd-note">+{d.asks.length - shown.length} more</span>}
        </h4>
        {shown.length ? (
          shown.map((a) => (
            <div key={a.id} className="wsd-ask">
              <div className="wsd-ask-top">
                <Chip tone={a.kind === "question" ? "purple" : "amber"} size={20}>
                  {a.kind === "question" ? "Question" : "Approval"}
                </Chip>
                <span className="wsd-clip wsd-muted">
                  {a.who} · {a.age}
                </span>
              </div>
              <b className="wsd-clip">{a.title}</b>
            </div>
          ))
        ) : (
          <p className="wsd-clip wsd-muted">Nothing waits on you. Approvals and questions show up here.</p>
        )}
      </div>
      {dept && (
        <p className="wsd-dept wsd-clip">
          {dept.name}: {[dept.review ? `${dept.review} to review` : "", dept.making ? `${dept.making} being made` : ""].filter(Boolean).join(" · ")}
          {d.departments.length > 1 ? `  +${d.departments.length - 1}` : ""}
        </p>
      )}
    </section>
  );
}

export function WallDashboard({ theme }: { theme: Theme }) {
  const { data } = useHub();
  const depts = useDepartments();
  const desks = useDeskState();
  const avatarOf = useAgentAvatars();
  const log = useSyncExternalStore(activityLog.subscribe, activityLog.get);
  const now = useNow();
  const d = dashboardModel(data, depts.data, now, (id) => agentLevel(desks, id), log);
  const byId = new Map(data.agents.map((a) => [a.id, a]));
  const working = d.counts.working;
  return (
    <div className="wsd" style={{ ...vars(DASH_LOOK[theme]), width: SCREEN_WIDTH, height: SCREEN_HEIGHT }}>
      <header className="wsd-head">
        <div>
          <p className="wsd-greet">{d.greeting}</p>
          <h2 className="wsd-h">Your office</h2>
        </div>
        <div className="wsd-head-side">
          <span className="wsd-date">{d.date}</span>
          <Chip tone={working ? "green" : "slate"} size={28}>
            {working ? `${working} ${working === 1 ? "agent" : "agents"} working` : "Nobody working"}
          </Chip>
        </div>
      </header>
      <Kpis d={d} />
      <Activity d={d} avatarOf={(id) => (byId.has(id) ? avatarOf(byId.get(id)!) : null)} />
      <Team d={d} />
    </div>
  );
}
