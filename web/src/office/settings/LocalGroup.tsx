// Settings › Private Intelligence.
//
// - Setup: a stepper (model, download, sources, turn on). Model cards carry the Gemini mark (Gemma
//   is Google's), the download is a dithered ring around it, sources are tiles with the real macOS
//   app icons, and the consent is four short promises.
// - Every day: the memory as a living constellation (MemoryGraph), what Polly may learn from, how to
//   use it, the model, and your data.
// - Explore: the graph full size with search, a legend, and a drawer for whatever star you open
//   (facts to edit or delete, Forget).
//
// It talks to the backend only (`/companion/local/*`) and tells the Mac app when something changed
// (`companion.local.changed`), so the notch picks the mode up at once.

import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { isNative, send, subscribe } from "../../shared/bridge";
import { canPickFolder, folderName, pickFolder, shortPath } from "../agents/folders";
import { hubStore } from "../hub/hubStore";
import {
  assistantModels,
  BUILD_HOURS,
  buildLine,
  DAY_CHOICES,
  downloadSize,
  type EntityDetail,
  formatBytes,
  fraction,
  hourLabel,
  type LocalApi,
  localApi,
  type LocalPatch,
  type LocalStatus,
  MODEL_LOGO,
  MODEL_NOTES,
  nextStep,
  problemLine,
  progressLine,
  searchModel,
  SOURCE_ERRORS,
  SOURCE_ICON,
  SOURCES,
  type SourceId,
} from "./companionLocal";
import { DitherRing } from "./DitherRing";
import { colorOf, type Graph, type Placed } from "./memoryGraph/layout";
import { MemoryGraph } from "./memoryGraph/MemoryGraph";
import "./local.css";

const ICON = {
  lock: "M5 7V5.2a3 3 0 016 0V7M3.75 7h8.5v6.5h-8.5zM8 9.6v1.6",
  check: "M3.5 8.5l3 3 6-7",
  moon: "M12.5 9.7A5 5 0 016.3 3.5a5 5 0 106.2 6.2z",
  offline: "M2 2l12 12M5.2 8.8a4 4 0 015.6 0M2.8 6.4a7.4 7.4 0 012.6-1.6M10.6 4.8a7.4 7.4 0 012.6 1.6M8 11.6h.01",
  shield: "M8 1.8l5 2v4c0 3-2.2 5.4-5 6.4-2.8-1-5-3.4-5-6.4v-4z",
  search: "M7 12a5 5 0 100-10 5 5 0 000 10zM10.6 10.6L14 14",
  back: "M10 3.5L5.5 8 10 12.5",
  expand: "M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9",
  close: "M4 4l8 8M12 4l-8 8",
  bolt: "M9 1.8L3.5 9H8l-1 5.2L12.5 7H8z",
  folder: "M2 4.5h4.2l1.3 1.5H14v6.5H2z",
};

function Glyph({ d, className, size = 16 }: { d: string; className?: string; size?: number }) {
  return (
    <svg className={className} viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

function Switch({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange(next: boolean): void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="set-switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function AppIcon({ id, size = 40 }: { id: SourceId; size?: number }) {
  return <img className="pi-appicon" src={SOURCE_ICON[id]} width={size} height={size} alt="" draggable={false} />;
}

function GeminiMark({ size = 22 }: { size?: number }) {
  return <img className="pi-gemini" src={MODEL_LOGO} width={size} height={size} alt="" draggable={false} />;
}

/** The two privacy kinds only this panel uses, read from the app's `companion.permissions`. */
type ExtraPerm = "fullDiskAccess" | "calendar";
function useExtraPerms(): Record<ExtraPerm, string> | null {
  const [perms, setPerms] = useState<Record<ExtraPerm, string> | null>(null);
  useEffect(() => {
    if (!isNative()) return;
    const off = subscribe((m) => {
      if (m.type !== "companion.permissions" || typeof m.state !== "object" || !m.state) return;
      const st = m.state as Record<string, unknown>;
      setPerms({ fullDiskAccess: String(st.fullDiskAccess ?? "settings"), calendar: String(st.calendar ?? "ask") });
    });
    send({ type: "companion.permissions.get" });
    const again = () => send({ type: "companion.permissions.get" });
    addEventListener("focus", again);
    return () => {
      off();
      removeEventListener("focus", again);
    };
  }, []);
  return perms;
}

/** The memory graph, read when the memory changes (a build finished, a fact was edited). */
function useGraph(api: LocalApi, key: string): Graph | null {
  const [graph, setGraph] = useState<Graph | null>(null);
  useEffect(() => {
    let live = true;
    api.graph().then(
      (g) => live && setGraph(g),
      () => live && setGraph(null),
    );
    return () => {
      live = false;
    };
  }, [api, key]);
  return graph;
}

export function LocalGroup() {
  const source = hubStore.source();
  const api = useMemo(() => (source ? localApi(source.request) : null), [source]);
  const [s, setS] = useState<LocalStatus | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [exploring, setExploring] = useState(false);
  const perms = useExtraPerms();

  const load = useCallback(() => {
    api?.status().then(
      (st) => {
        setS(st);
        setFailed("");
      },
      (e: Error) => setFailed(e.message || "failed"),
    );
  }, [api]);

  useEffect(load, [load]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 5000);
    return () => clearTimeout(t);
  }, [note]);

  // While a download or a build runs (or was just asked for), the status is read every second for
  // its progress; otherwise every 30 s, so a build that started by itself at night shows up.
  const [watchUntil, setWatchUntil] = useState(0);
  const running = s?.download.state === "running" || s?.build.state === "running";
  useEffect(() => {
    const fast = running || Date.now() < watchUntil;
    const t = setInterval(load, fast ? 1000 : 30000);
    return () => clearInterval(t);
  }, [running, watchUntil, load]);

  const run = useCallback(
    async (job: () => Promise<unknown>, done = "") => {
      setBusy(true);
      try {
        const r = await job();
        if (r && typeof r === "object" && "consentCurrent" in (r as object)) setS(r as LocalStatus);
        else load();
        setWatchUntil(Date.now() + 4000);
        setNote(done);
        send({ type: "companion.local.changed" });
      } catch (e) {
        setNote(ERRORS[(e as Error).message] ?? ((e as Error).message || "Could not save."));
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  if (!api || (failed && failed !== "companion-off")) {
    return (
      <section className="pi">
        <div className="pi-card pi-quiet">
          <p>{api ? "Polly's backend is not answering. This fills in by itself when it is back." : "Private Intelligence needs the Polly app on your Mac. It is not available in the demo."}</p>
        </div>
      </section>
    );
  }
  if (failed === "companion-off" || (s && !s.companionOn)) {
    return (
      <section className="pi">
        <Flow />
        <div className="pi-card pi-quiet">
          <p>Turn on Polly in the notch first (Settings › Companion). Private Intelligence is a mode of the companion.</p>
        </div>
      </section>
    );
  }
  if (!s) return null;

  const patch = (p: LocalPatch, done = "Saved.") => void run(() => api.patch(p), done);
  const setUp = s.wanted || s.on;
  const problem = problemLine(s);

  return (
    <section className="pi">
      {problem && (
        <div className="pi-problem" role="alert">
          <span>{problem}</span>
          {s.problem === "models-missing" && (
            <button type="button" className="pi-btn" disabled={busy} onClick={() => void run(() => api.repair(), "Repairing.")}>
              Repair
            </button>
          )}
        </div>
      )}
      {!setUp ? (
        <>
          <Flow />
          <Setup s={s} api={api} busy={busy} run={run} patch={patch} perms={perms} />
        </>
      ) : exploring ? (
        <Explorer api={api} s={s} onClose={() => setExploring(false)} />
      ) : (
        <Everyday s={s} api={api} busy={busy} run={run} patch={patch} perms={perms} explore={() => setExploring(true)} />
      )}
      <p className="pi-note" role="status">
        {note}
      </p>
    </section>
  );
}

const ERRORS: Record<string, string> = {
  "consent-required": "Accept the terms first.",
  "licence-required": "Accept the models' licences first.",
  "models-missing": "Download the models first.",
  "companion-off": "Turn on the companion first.",
  "mode-off": "Turn Private Intelligence on first.",
  "memory-locked": "The memory opens once the Polly app hands it its key. Keep the app open.",
  "no-sources": "Turn on at least one source first.",
  "bad-model": "That model needs more memory than this Mac has.",
  "bad-folder": "Choose a folder inside your home folder.",
};

type Run = (job: () => Promise<unknown>, done?: string) => Promise<void>;
type Patch = (p: LocalPatch, done?: string) => void;

// --- The picture at the top: your apps flow into a model that stays on this Mac -----------------

function Flow() {
  return (
    <div className="pi-flow" aria-hidden>
      <div className="pi-flow-apps">
        {SOURCES.map((x, i) => (
          <span key={x.id} className="pi-flow-app" style={{ animationDelay: `${i * 70}ms` }}>
            <AppIcon id={x.id} size={34} />
          </span>
        ))}
      </div>
      <div className="pi-flow-wire">
        <i />
      </div>
      <div className="pi-flow-mac">
        <GeminiMark size={26} />
        <span>
          <b>Gemma, on this Mac</b>
          <small>
            <Glyph d={ICON.lock} size={11} /> Encrypted memory · works offline
          </small>
        </span>
      </div>
    </div>
  );
}

// --- Setup --------------------------------------------------------------------------------------

const STEPS = [
  { id: "consent", title: "Model" },
  { id: "download", title: "Download" },
  { id: "sources", title: "Sources" },
  { id: "ready", title: "Turn on" },
] as const;
type StepId = (typeof STEPS)[number]["id"];

function Setup({ s, api, busy, run, patch, perms }: { s: LocalStatus; api: LocalApi; busy: boolean; run: Run; patch: Patch; perms: Record<ExtraPerm, string> | null }) {
  const step = nextStep(s) as StepId;
  const [view, setView] = useState<StepId>(step);
  const [reached, setReached] = useState<StepId>(step);
  const idx = (id: StepId) => STEPS.findIndex((x) => x.id === id);
  useEffect(() => {
    setView(step);
    setReached((r) => (idx(r) > idx(step) ? r : step));
  }, [step]);
  const top = Math.max(idx(step), idx(reached));
  return (
    <div className="pi-card pi-setup">
      <ol className="pi-stepper" aria-label="Setup">
        {STEPS.map((x, i) => (
          <li key={x.id} className={`${i < top ? "is-done" : ""}${x.id === view ? " is-here" : ""}`}>
            <button type="button" disabled={i > top} onClick={() => setView(x.id)}>
              <span className="pi-stepper-n">{i < top ? <Glyph d={ICON.check} size={12} /> : i + 1}</span>
              {x.title}
            </button>
          </li>
        ))}
      </ol>
      <div className="pi-setup-body" key={view}>
        {view === "consent" && <ModelStep s={s} api={api} busy={busy} run={run} patch={patch} />}
        {view === "download" && <DownloadStep s={s} api={api} busy={busy} run={run} />}
        {view === "sources" && (
          <>
            <header className="pi-head">
              <h3>What may Polly learn from?</h3>
              <p>Each night Polly reads only what you pick here and keeps what matters, on this Mac. Change it any time.</p>
            </header>
            <SourceGrid s={s} busy={busy} patch={patch} perms={perms} />
            <div className="pi-actions">
              <button
                type="button"
                className="pi-btn is-primary"
                disabled={busy || !Object.values(s.sources).some((v) => v.on)}
                onClick={() => {
                  setReached("ready");
                  setView("ready");
                }}
              >
                Continue
              </button>
            </div>
          </>
        )}
        {view === "ready" && <ReadyStep s={s} busy={busy} patch={patch} />}
      </div>
    </div>
  );
}

function ModelCards({ s, busy, patch }: { s: LocalStatus; busy: boolean; patch: Patch }) {
  const search = searchModel(s);
  return (
    <div className="pi-models">
      <div className="pi-model-row" role="radiogroup" aria-label="Assistant model">
        {assistantModels(s).map((m) => {
          const chosen = m.id === s.assistant;
          const best = m.id === s.recommended;
          const fit = Math.min(1, m.bytes / 1e9 / Math.max(1, s.ramGb));
          return (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              className={`pi-model${chosen ? " is-chosen" : ""}`}
              disabled={busy || !m.allowed}
              onClick={() => patch({ assistant: best ? "" : m.id }, `${m.name} chosen.`)}
            >
              <span className="pi-model-top">
                <span className="pi-model-mark">
                  <GeminiMark size={20} />
                </span>
                {best ? <em className="is-best">Best for this Mac</em> : <em>{MODEL_NOTES[m.id] ?? ""}</em>}
              </span>
              <b>{m.name}</b>
              <small>{m.allowed ? `${formatBytes(m.bytes)} download` : `Needs ${m.minRamGb} GB of memory`}</small>
              <span className="pi-fit" title={`About ${formatBytes(m.bytes)} of your ${s.ramGb} GB while it runs`}>
                <i style={{ width: `${Math.max(4, fit * 100)}%` }} />
              </span>
              <span className="pi-fit-label">{m.allowed ? `${Math.round(fit * 100)}% of ${s.ramGb} GB memory` : "Too big for this Mac"}</span>
            </button>
          );
        })}
      </div>
      {search && (
        <div className="pi-model-search">
          <span className="pi-model-mark is-small">
            <GeminiMark size={16} />
          </span>
          <span>
            <b>{search.name}</b>
            <small>Search model · finds things in your memory · {formatBytes(search.bytes)} · always included</small>
          </span>
        </div>
      )}
    </div>
  );
}

const PROMISES = [
  { d: ICON.offline, t: "Nothing leaves your Mac", s: "No cloud model, no harness, no voice while it is on. The network is used only to download the models." },
  { d: ICON.moon, t: "Learns at night", s: "While your Mac is idle and charging, from the sources you pick." },
  { d: ICON.lock, t: "Encrypted memory", s: "One file on this Mac, locked with a key in your Keychain." },
  { d: ICON.shield, t: "Never your secrets", s: "Skips password managers, one-time codes, card numbers. Never sends anything for you." },
];

function ModelStep({ s, api, busy, run, patch }: { s: LocalStatus; api: LocalApi; busy: boolean; run: Run; patch: Patch }) {
  const [agreed, setAgreed] = useState(false);
  const wanted = s.models.filter((m) => m.id === s.assistant || m.kind === "search");
  return (
    <>
      <header className="pi-head">
        <h3>Choose the model</h3>
        <p>Your Mac has {s.ramGb} GB of memory. Gemma writes your drafts and answers; a small search model finds what you need. Both run here.</p>
      </header>
      <ModelCards s={s} busy={busy} patch={patch} />
      <ul className="pi-promises">
        {PROMISES.map((p) => (
          <li key={p.t}>
            <span className="pi-promise-icon">
              <Glyph d={p.d} />
            </span>
            <span>
              <b>{p.t}</b>
              <small>{p.s}</small>
            </span>
          </li>
        ))}
      </ul>
      <label className="pi-agree">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span className="pi-agree-box" aria-hidden>
          <Glyph d={ICON.check} size={12} />
        </span>
        <span>
          I accept these terms and the licences:{" "}
          {wanted.map((m, i) => (
            <span key={m.id}>
              {i > 0 && ", "}
              <a href={m.license.url} target="_blank" rel="noreferrer" onClick={(e) => linkOut(e, m.license.url)}>
                {m.license.name}
              </a>{" "}
              ({m.name})
            </span>
          ))}
        </span>
      </label>
      <div className="pi-actions">
        <button type="button" className="pi-btn is-primary" disabled={busy || !agreed} onClick={() => void run(() => api.consent(wanted.map((m) => m.id)), "Accepted.")}>
          Accept and continue
        </button>
      </div>
    </>
  );
}

function linkOut(e: React.MouseEvent, url: string) {
  if (!isNative()) return;
  e.preventDefault();
  send({ type: "link.open", url });
}

function useRate(p: LocalStatus["download"]): { rate: number; eta: number } {
  const [hist, setHist] = useState<{ t: number; d: number }[]>([]);
  useEffect(() => {
    if (p.state !== "running" || p.stage !== "models") return setHist([]);
    setHist((h) => [...h, { t: Date.now(), d: p.done ?? 0 }].slice(-12));
  }, [p.state, p.stage, p.done]);
  if (hist.length < 2) return { rate: 0, eta: 0 };
  const a = hist[0];
  const b = hist[hist.length - 1];
  const rate = (b.d - a.d) / Math.max(0.5, (b.t - a.t) / 1000);
  return { rate, eta: rate > 0 ? ((p.total ?? 0) - (p.done ?? 0)) / rate : 0 };
}

function etaLine(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return "";
  if (sec < 90) return "less than 2 minutes left";
  return `about ${Math.round(sec / 60)} minutes left`;
}

function DownloadStep({ s, api, busy, run }: { s: LocalStatus; api: LocalApi; busy: boolean; run: Run }) {
  const p = s.download;
  const size = s.missingBytes || downloadSize(s);
  const spaceShort = s.freeBytes > 0 && s.freeBytes < size + 2e9;
  const f = fraction(p);
  const { rate, eta } = useRate(p);
  const assistant = s.models.find((m) => m.id === s.assistant);
  const search = searchModel(s);
  const runningNow = p.state === "running";
  return (
    <>
      <div className="pi-dl">
        <div className="pi-dl-ring">
          <DitherRing value={runningNow ? f : p.state === "done" ? 1 : 0} spinning={runningNow && f === null} size={150} />
          <span className="pi-dl-center">
            <GeminiMark size={30} />
            <b>{runningNow && f !== null ? `${Math.round(f * 100)}%` : p.state === "done" ? "Ready" : formatBytes(size)}</b>
          </span>
        </div>
        <div className="pi-dl-side">
          <h3>{runningNow ? (p.stage === "runtime" ? "Getting the runtime ready" : p.stage === "verify" ? "Checking every file" : "Downloading to this Mac") : "Download the models"}</h3>
          <p className="pi-dl-meta">
            {runningNow && p.stage === "models"
              ? `${formatBytes(p.done ?? 0)} of ${formatBytes(p.total ?? 0)}${rate > 0 ? ` · ${formatBytes(rate)}/s · ${etaLine(eta)}` : ""}`
              : `${formatBytes(size)} in all${s.freeBytes ? ` · ${formatBytes(s.freeBytes)} free` : ""}`}
          </p>
          <ul className="pi-dl-files">
            {[assistant, search].map(
              (m) =>
                m && (
                  <li key={m.id}>
                    <GeminiMark size={14} />
                    <span>{m.name}</span>
                    <small>{formatBytes(m.bytes)}</small>
                  </li>
                ),
            )}
          </ul>
          <p className="pi-fine">Each file is checked against its published checksum before Polly uses it. You can leave this page while it downloads.</p>
          {p.state === "failed" && <p className="pi-warn">{progressLine(p, "download")}</p>}
          {spaceShort && <p className="pi-warn">Not enough free space. Free {formatBytes(size + 2e9 - s.freeBytes)} and try again.</p>}
          <div className="pi-actions">
            {runningNow ? (
              <button type="button" className="pi-btn" disabled={busy} onClick={() => void run(() => api.cancelDownload(), "Paused. It goes on from where it stopped.")}>
                Pause
              </button>
            ) : (
              <button type="button" className="pi-btn is-primary" disabled={busy || spaceShort} onClick={() => void run(() => api.download(), "")}>
                {p.state === "failed" || p.state === "cancelled" ? "Resume download" : `Download ${formatBytes(size)}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function ReadyStep({ s, busy, patch }: { s: LocalStatus; busy: boolean; patch: Patch }) {
  const on = SOURCES.filter((x) => s.sources[x.id]?.on);
  return (
    <div className="pi-ready">
      <div className="pi-ready-stack">
        {on.map((x, i) => (
          <span key={x.id} style={{ zIndex: on.length - i }}>
            <AppIcon id={x.id} size={44} />
          </span>
        ))}
      </div>
      <h3>Ready when you are</h3>
      <p>{buildLine(s)}</p>
      <HowTo />
      <div className="pi-actions is-center">
        <button type="button" className="pi-btn is-primary is-big" disabled={busy} onClick={() => patch({ on: true }, "Private Intelligence is on.")}>
          Turn on Private Intelligence
        </button>
      </div>
    </div>
  );
}

function HowTo() {
  return (
    <div className="pi-how">
      <div>
        <span className="pi-how-visual is-notch">
          <i />
        </span>
        <b>Ask</b>
        <small>Rest the pointer on the notch, or hold Control + Fn, and type what you want done.</small>
      </div>
      <div>
        <span className="pi-how-visual">
          <kbd>⌃</kbd>
          <kbd>⌃</kbd>
          <kbd>⌃</kbd>
        </span>
        <b>Fill</b>
        <small>
          In any text field tap Control three times. <kbd>tab</kbd> puts the draft in, <kbd>esc</kbd> closes it.
        </small>
      </div>
      <div>
        <span className="pi-how-visual">
          <Glyph d={ICON.bolt} size={18} />
        </span>
        <b>Suggestions</b>
        <small>Cards from the apps you picked in Companion, written here with your memory.</small>
      </div>
    </div>
  );
}

// --- Sources -----------------------------------------------------------------------------------------

function SourceGrid({ s, busy, patch, perms, compact = false }: { s: LocalStatus; busy: boolean; patch: Patch; perms: Record<ExtraPerm, string> | null; compact?: boolean }) {
  const setSource = (id: SourceId, p: Partial<{ on: boolean; days: number }>) => patch({ sources: { [id]: p } });
  const on = SOURCES.filter((x) => s.sources[x.id]?.on);
  const needFda = perms && perms.fullDiskAccess !== "granted" && on.some((x) => x.perm === "fullDiskAccess");
  const needCal = perms && perms.calendar !== "granted" && on.some((x) => x.perm === "calendar");
  const days = on.find((x) => x.id !== "contacts" && x.id !== "screenshots") ? s.sources[on.find((x) => x.id !== "contacts" && x.id !== "screenshots")!.id].days : 90;
  const setDays = (d: number) => patch({ sources: Object.fromEntries(SOURCES.filter((x) => x.id !== "contacts" && x.id !== "screenshots").map((x) => [x.id, { days: d }])) });
  const addFolder = async () => {
    const path = await pickFolder(undefined, "Choose a folder Polly may learn from");
    if (path && !s.folders.includes(path)) patch({ folders: [...s.folders, path], sources: { folders: { on: true } } }, "Folder added.");
  };
  const [typed, setTyped] = useState("");
  const addTyped = (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim()) patch({ folders: [...s.folders, typed.trim()], sources: { folders: { on: true } } }, "Folder added.");
    setTyped("");
  };
  return (
    <div className="pi-sources-wrap">
      <ul className={compact ? "pi-sources is-compact" : "pi-sources"}>
        {SOURCES.map((x) => {
          const st = s.sources[x.id];
          const err = st?.on && st.error ? SOURCE_ERRORS[st.error] ?? "Could not be read" : "";
          return (
            <li key={x.id}>
              <button type="button" className={`pi-source${st?.on ? " is-on" : ""}${err ? " is-err" : ""}`} aria-pressed={!!st?.on} disabled={busy} onClick={() => setSource(x.id, { on: !st?.on })}>
                <AppIcon id={x.id} size={compact ? 34 : 42} />
                <span className="pi-source-text">
                  <b>{x.name}</b>
                  {!compact && <small>{x.reads}</small>}
                  {err && <small className="pi-source-err">{err}</small>}
                </span>
                <span className="pi-source-check" aria-hidden>
                  <Glyph d={ICON.check} size={12} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {(needFda || needCal) && (
        <div className="pi-perm">
          <span className="pi-perm-icon">
            <Glyph d={ICON.shield} size={18} />
          </span>
          <span>
            <b>{needFda ? "Allow Full Disk Access" : "Allow Calendar access"}</b>
            <small>
              {needFda
                ? "macOS keeps Mail, Messages, Notes and Contacts in private files. Polly reads them only with Full Disk Access; the rest works without it."
                : "Polly reads your events, read-only."}
            </small>
          </span>
          <button type="button" className="pi-btn" onClick={() => send({ type: "companion.permissions.request", kind: needFda ? "fullDiskAccess" : "calendar" })}>
            {needFda ? "Open Settings" : "Allow"}
          </button>
        </div>
      )}
      {s.sources.folders?.on && (
        <div className="pi-folders">
          <Glyph d={ICON.folder} />
          {s.folders.length === 0 && <span className="pi-fine">Add the folders Polly may read.</span>}
          {s.folders.map((f) => (
            <span key={f} className="pi-folder" title={shortPath(f)}>
              {folderName(f)}
              <button type="button" aria-label={`Remove ${folderName(f)}`} disabled={busy} onClick={() => patch({ folders: s.folders.filter((x2) => x2 !== f) }, "Folder removed.")}>
                <Glyph d={ICON.close} size={10} />
              </button>
            </span>
          ))}
          {canPickFolder() ? (
            <button type="button" className="pi-btn is-small" disabled={busy} onClick={() => void addFolder()}>
              Add a folder
            </button>
          ) : (
            <form onSubmit={addTyped} className="pi-folder-form">
              <input value={typed} placeholder="~/Documents/Notes" onChange={(e) => setTyped(e.target.value)} aria-label="Folder path" />
              <button type="submit" className="pi-btn is-small" disabled={busy || !typed.trim()}>
                Add
              </button>
            </form>
          )}
        </div>
      )}
      {on.length > 0 && (
        <div className="pi-range" role="radiogroup" aria-label="How far back">
          <span>Learn from</span>
          {DAY_CHOICES.map((d) => (
            <button key={d.value} type="button" role="radio" aria-checked={days === d.value} className={days === d.value ? "is-on" : ""} disabled={busy} onClick={() => setDays(d.value)}>
              {d.label.replace("Last ", "the last ")}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Every day ----------------------------------------------------------------------------------------

function Everyday({ s, api, busy, run, patch, perms, explore }: { s: LocalStatus; api: LocalApi; busy: boolean; run: Run; patch: Patch; perms: Record<ExtraPerm, string> | null; explore(): void }) {
  const [confirm, setConfirm] = useState<"" | "memory" | "all">("");
  const b = s.build;
  const m = s.memory;
  const graph = useGraph(api, `${s.lastBuild}:${m?.facts ?? 0}:${m?.items ?? 0}`);
  const assistant = s.models.find((x) => x.id === s.assistant);
  return (
    <>
      <div className="pi-card pi-status">
        <span className="pi-status-mark">
          <GeminiMark size={24} />
        </span>
        <span className="pi-status-text">
          <b>{s.on ? "Private Intelligence is on" : "Private Intelligence is off"}</b>
          <small>
            {assistant?.name} on this Mac · {s.modelsReady ? "verified" : "needs Repair"} · nothing leaves your Mac
          </small>
        </span>
        <Switch on={s.on} label="Private Intelligence on" disabled={busy || !s.modelsReady} onChange={(on) => patch({ on }, on ? "Private Intelligence is on." : "Private Intelligence is off.")} />
      </div>

      <div className="pi-memory-card">
        <MemoryGraph graph={graph} height={360} quiet onSelect={() => explore()} />
        <div className="pi-memory-overlay">
          <span className="pi-memory-stats">
            <b>{(m?.people ?? 0).toLocaleString()}</b> people
            <i />
            <b>{(m?.facts ?? 0).toLocaleString()}</b> facts
            <i />
            <b>{(m?.items ?? 0).toLocaleString()}</b> things read
          </span>
          <span className="pi-memory-actions">
            <button type="button" className="pi-glass" onClick={explore}>
              <Glyph d={ICON.expand} size={13} /> Explore
            </button>
          </span>
        </div>
        <div className="pi-memory-foot">
          {b.state === "running" ? (
            <span className="pi-memory-building">
              <DitherRing value={null} size={18} cell={1} />
              {progressLine(b, "build")}
            </span>
          ) : (
            <span>{buildLine(s)}</span>
          )}
          <span className="pi-memory-foot-actions">
            <label className="pi-hour">
              after
              <select value={s.buildHour} disabled={busy} onChange={(e) => patch({ buildHour: Number(e.target.value) })}>
                {BUILD_HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </label>
            {b.state === "running" ? (
              <button type="button" className="pi-glass" disabled={busy} onClick={() => void run(() => api.stopBuild(), "Stopped. It goes on next time.")}>
                Stop
              </button>
            ) : (
              <button type="button" className="pi-glass is-bright" disabled={busy || !s.on} onClick={() => void run(() => api.build(), "Building now.")}>
                Build now
              </button>
            )}
          </span>
        </div>
      </div>

      <div className="pi-card">
        <header className="pi-card-head">
          <h4>How to use it</h4>
        </header>
        <HowTo />
      </div>

      <div className="pi-card">
        <header className="pi-card-head">
          <h4>What Polly may learn from</h4>
        </header>
        <SourceGrid s={s} busy={busy} patch={patch} perms={perms} compact />
      </div>

      <div className="pi-card">
        <header className="pi-card-head">
          <h4>Model</h4>
          <button type="button" className="pi-btn is-small" disabled={busy} onClick={() => void run(() => api.repair(), "Checked.")}>
            Check the files
          </button>
        </header>
        <ModelCards s={s} busy={busy} patch={patch} />
        {!s.modelsReady && <DownloadStep s={s} api={api} busy={busy} run={run} />}
      </div>

      <div className="pi-card">
        <header className="pi-card-head">
          <h4>Your data</h4>
        </header>
        <p className="pi-fine">The memory and the models are on this Mac only. Deleting them cannot be undone.</p>
        <div className="pi-actions">
          {confirm ? (
            <>
              <button
                type="button"
                className="pi-btn is-danger"
                disabled={busy}
                onClick={() => {
                  const what = confirm;
                  setConfirm("");
                  void run(() => (what === "all" ? api.deleteAll() : api.deleteMemory()), "Deleted.");
                }}
              >
                {confirm === "all" ? "Yes, delete the models and the memory" : "Yes, delete the memory"}
              </button>
              <button type="button" className="pi-btn" onClick={() => setConfirm("")}>
                Keep it
              </button>
            </>
          ) : (
            <>
              <button type="button" className="pi-btn is-danger" disabled={busy} onClick={() => setConfirm("memory")}>
                Delete the memory
              </button>
              <button type="button" className="pi-btn is-danger" disabled={busy} onClick={() => setConfirm("all")}>
                Delete models and memory
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

// --- Explore: the graph full size, search, legend, and a drawer --------------------------------------

function Explorer({ api, s, onClose }: { api: LocalApi; s: LocalStatus; onClose(): void }) {
  const [rev, setRev] = useState(0);
  const graph = useGraph(api, `${s.lastBuild}:${rev}`);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Placed | null>(null);
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of graph?.nodes ?? []) if (n.kind !== "me") counts.set(n.group, (counts.get(n.group) ?? 0) + 1);
    return [...counts.entries()];
  }, [graph]);
  return (
    <div className="pi-explore">
      <MemoryGraph graph={graph} height="min(72vh, 640px)" query={q} selected={open?.id ?? null} onSelect={setOpen} />
      <div className="pi-explore-top">
        <button type="button" className="pi-glass" onClick={onClose}>
          <Glyph d={ICON.back} size={13} /> Back
        </button>
        <label className="pi-explore-search">
          <Glyph d={ICON.search} size={14} />
          <input value={q} placeholder="Search your memory" onChange={(e) => setQ(e.target.value)} aria-label="Search your memory" />
        </label>
      </div>
      <div className="pi-legend">
        {groups.map(([name, n]) => (
          <span key={name}>
            <i style={{ background: colorOf(name) }} />
            {name} <small>{n}</small>
          </span>
        ))}
      </div>
      {open && (
        <Drawer
          api={api}
          node={open}
          onClose={() => setOpen(null)}
          onChanged={() => {
            setRev((r) => r + 1);
          }}
        />
      )}
    </div>
  );
}

const RELATIONS: Record<string, string> = {
  knows: "Knows",
  works_with: "Works with",
  works_at: "Works at",
  member_of: "Member of",
  part_of: "Part of",
  reports_to: "Reports to",
  family: "Family of",
  located_in: "In",
  related_to: "Linked to",
};
const relation = (kind: string) => RELATIONS[kind] ?? "Linked to";
const SOURCE_NAME: Record<string, string> = { mail: "Mail", messages: "Messages", notes: "Notes", calendar: "Calendar", folders: "Files", screenshots: "Screenshots" };

function Drawer({ api, node, onClose, onChanged }: { api: LocalApi; node: Placed; onClose(): void; onChanged(): void }) {
  const entityId = node.kind !== "item" ? Number(node.id.slice(1)) : null;
  const [e, setE] = useState<EntityDetail | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    if (entityId === null) return Promise.resolve();
    return api.entity(entityId).then(setE, () => setE(null));
  }, [api, entityId]);
  useEffect(() => {
    setE(null);
    setConfirm(false);
    void load();
  }, [load]);
  const act = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
      await load();
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const color = colorOf(node.group);
  return (
    <aside className="pi-drawer" aria-label={node.title}>
      <button type="button" className="pi-drawer-close" aria-label="Close" onClick={onClose}>
        <Glyph d={ICON.close} size={12} />
      </button>
      <span className="pi-drawer-group" style={{ color }}>
        {node.kind === "me" ? "You" : node.label}
      </span>
      <h3>{node.kind === "me" ? "You" : node.title}</h3>
      {node.kind === "item" ? (
        <>
          <p className="pi-drawer-meta">
            {node.source && SOURCE_ICON[node.source as SourceId] && <img src={SOURCE_ICON[node.source as SourceId]} width={16} height={16} alt="" />}
            {SOURCE_NAME[node.source ?? ""] ?? "Item"}
            {node.at ? ` · ${new Date(node.at * 1000).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}` : ""}
          </p>
          {node.snippet && <p className="pi-drawer-summary">{node.snippet}</p>}
        </>
      ) : !e ? (
        <p className="pi-drawer-meta">Reading…</p>
      ) : (
        <>
          {(e.org || e.emails.length > 0) && <p className="pi-drawer-meta">{[e.org, ...e.emails.slice(0, 2)].filter(Boolean).join(" · ")}</p>}
          {e.summary && <p className="pi-drawer-summary">{e.summary}</p>}
          {e.links.length > 0 && (
            <div className="pi-drawer-links">
              {e.links.map((l) => (
                <span key={l.id}>
                  <small>{relation(l.kind)}</small> {l.id === 1 ? "you" : l.name}
                </span>
              ))}
            </div>
          )}
          <h5>What Polly knows</h5>
          {e.facts.length === 0 ? (
            <p className="pi-drawer-meta">No facts yet.</p>
          ) : (
            <ul className="pi-facts">
              {e.facts.map((f) => (
                <li key={f.id}>
                  {editing === f.id ? (
                    <form
                      className="pi-fact-edit"
                      onSubmit={(ev) => {
                        ev.preventDefault();
                        setEditing(null);
                        void act(() => api.editFact(f.id, text));
                      }}
                    >
                      <input value={text} autoFocus onChange={(ev) => setText(ev.target.value)} aria-label="Fact" />
                      <button type="submit" className="pi-glass is-bright" disabled={busy || text.trim().length < 3}>
                        Save
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className="pi-fact-text">
                        {f.text}
                        <small>
                          {f.source && SOURCE_ICON[f.source.kind as SourceId] && <img src={SOURCE_ICON[f.source.kind as SourceId]} width={12} height={12} alt="" />}
                          {f.source ? f.source.title : f.edited ? "Edited by you" : ""}
                        </small>
                      </span>
                      <span className="pi-fact-actions">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditing(f.id);
                            setText(f.text);
                          }}
                        >
                          Edit
                        </button>
                        <button type="button" disabled={busy} onClick={() => void act(() => api.deleteFact(f.id))}>
                          Delete
                        </button>
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          {node.kind !== "me" && (
            <div className="pi-drawer-foot">
              {confirm ? (
                <>
                  <button
                    type="button"
                    className="pi-glass is-danger"
                    disabled={busy}
                    onClick={() =>
                      void api.forget(entityId!).then(() => {
                        onChanged();
                        onClose();
                      })
                    }
                  >
                    Yes, forget {e.name}
                  </button>
                  <button type="button" className="pi-glass" onClick={() => setConfirm(false)}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" className="pi-glass is-danger" onClick={() => setConfirm(true)}>
                  Forget {e.name}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}
