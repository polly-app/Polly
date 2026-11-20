// A UI Studio's body, full screen and in the tablet alike: a New design panel on the left and the
// studio's design files on the right, like a design tool's file browser: a filter (all, waiting for
// you, in progress, approved) and a search over the briefs, then the files as cards (waiting for
// you first, then being made, then the rest), each with its first frame, its title, the platform,
// its state, version and who made it. A card opens the file in the design editor.
//
// Keys (no text box focused): arrows choose · Enter opens · N writes a new brief

import { useEffect, useMemo, useRef, useState } from "react";
import { useHub } from "../../hub/hubStore";
import { departmentStore, useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi } from "../deptUi";
import { ItemPicture } from "../ItemPicture";
import type { Department, Item } from "../types";
import { type Work, worksOf } from "../work";
import { briefText, type DesignFilter, designTitle, keeps, platformOf } from "./designFiles";
import "./designs.css";

/** What the new design is for: the brief says so to the design lead. */
const PLATFORMS = [
  { id: "ios", word: "iPhone", size: "393 × 852", line: "Platform: iPhone app (iOS), frames at 393 × 852." },
  { id: "android", word: "Android", size: "412 × 917", line: "Platform: Android app, frames at 412 × 917." },
  { id: "tablet", word: "iPad", size: "820 × 1180", line: "Platform: iPad app, frames at 820 × 1180." },
  { id: "web", word: "Web", size: "1440 wide", line: "Platform: website or web app, desktop frames at 1440 wide, with a mobile frame where it helps." },
] as const;
type Platform = (typeof PLATFORMS)[number]["id"];

/** Starting points for a brief, one click each. */
const EXAMPLES = [
  { title: "Fitness app home", brief: "Home screen for a fitness app: today's activity rings, a streak, the next workout and a quick start button." },
  { title: "SaaS pricing page", brief: "A pricing page for a team analytics product: three plans, a monthly and yearly switch, and a short FAQ." },
  { title: "Banking sign up", brief: "Sign up for a banking app in three steps: phone number, a one-time code, and choosing a passcode." },
];

const STATE_WORD: Record<Item["state"], string> = {
  making: "Being made",
  review: "Waiting for you",
  approved: "Approved",
  commented: "Sent back",
  redo: "Sent back",
  failed: "Failed",
};

const FILTERS: { id: DesignFilter; word: string }[] = [
  { id: "all", word: "All" },
  { id: "waiting", word: "Waiting for you" },
  { id: "making", word: "In progress" },
  { id: "approved", word: "Approved" },
];

export function DesignsView({ dept }: { dept: Department }) {
  const { data } = useDepartments();
  const hub = useHub();
  const kind = kindOf(data, dept);
  const all = useMemo(() => worksOf(data, dept.id, "designs"), [data, dept.id]);
  const [filter, setFilter] = useState<DesignFilter>("all");
  const [query, setQuery] = useState("");
  const works = useMemo(() => all.filter((w) => keeps(filter, w.newest, query)), [all, filter, query]);
  const [picked, setPicked] = useState(0);
  const briefRef = useRef<HTMLTextAreaElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const at = Math.min(picked, Math.max(0, works.length - 1));

  const makerName = (item: Item): string => {
    if (!item.madeBy) return "";
    const live = hub.data.agents.find((a) => a.id === item.madeBy)?.name;
    if (live) return live;
    const index = dept.residentIds.indexOf(item.madeBy);
    return index >= 0 ? (kind?.residents[index]?.name ?? "") : "";
  };

  // Keys: arrows choose a card, Enter opens it, N goes to the brief.
  const worksRef = useRef(works);
  worksRef.current = works;
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => {
      if (editable || e.metaKey || e.ctrlKey || e.altKey) return false;
      const list = worksRef.current;
      const first = grid.current?.querySelector<HTMLElement>(".dsg-card");
      const cols = Math.max(1, Math.round((grid.current?.querySelector(".dsg-grid")?.clientWidth ?? 600) / ((first?.offsetWidth ?? 280) + 14)));
      const move = (d: number) => setPicked((p) => Math.max(0, Math.min(list.length - 1, Math.min(p, list.length - 1) + d)));
      switch (e.code) {
        case "ArrowLeft":
          move(-1);
          return true;
        case "ArrowRight":
          move(1);
          return true;
        case "ArrowUp":
          move(-cols);
          return true;
        case "ArrowDown":
          move(cols);
          return true;
        case "Enter":
        case "NumpadEnter": {
          const w = list[Math.min(picked, list.length - 1)];
          if (w && !e.repeat) deptUi.openDesign(dept.id, w.newest.id);
          return true;
        }
        case "KeyN":
          if (!e.repeat) briefRef.current?.focus({ preventScroll: true });
          return true;
      }
      return false;
    });
    return () => deptUi.setViewKeys(null);
  }, [dept.id, picked]);

  useEffect(() => {
    grid.current?.querySelector<HTMLElement>(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const count = (f: DesignFilter) => all.filter((w) => keeps(f, w.newest, "")).length;
  const sections: { title: string; works: Work[] }[] =
    filter === "all" && !query.trim()
      ? [
          { title: "Waiting for you", works: works.filter((w) => w.newest.state === "review") },
          { title: "In progress", works: works.filter((w) => ["making", "commented", "redo"].includes(w.newest.state)) },
          { title: "Everything else", works: works.filter((w) => !["review", "making", "commented", "redo"].includes(w.newest.state)) },
        ].filter((s) => s.works.length)
      : [{ title: "", works }];

  return (
    <div className="dsg-views">
      <NewDesign dept={dept} briefRef={briefRef} lead={kind?.residents.find((r) => r.takesJobs)?.name ?? "The design lead"} maxCount={Math.min(3, kind?.maxCount ?? 3)} />
      <section className="dsg-files" aria-label={`${dept.name}: design files`}>
        <header className="dsg-bar">
          <div className="dsg-tabs" role="tablist" aria-label="Show">
            {FILTERS.map((f) => {
              const n = count(f.id);
              return (
                <button key={f.id} type="button" role="tab" tabIndex={-1} aria-selected={f.id === filter} onClick={() => setFilter(f.id)}>
                  {f.word}
                  <span className="dsg-tab-n">{n}</span>
                </button>
              );
            })}
          </div>
          <label className="dsg-search">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <input type="search" value={query} placeholder="Search designs" aria-label="Search designs" onChange={(e) => setQuery(e.target.value)} />
          </label>
        </header>
        <div className="dsg-scroll" ref={grid}>
          {all.length === 0 ? (
            <div className="dsg-empty">
              <EmptyArt />
              <h3>No designs yet</h3>
              <p>Describe the screens you need on the left. The design lead plans them and the designers build them on the canvas, where you can watch, edit and comment.</p>
            </div>
          ) : works.length === 0 ? (
            <div className="dsg-empty is-small">
              <h3>Nothing here</h3>
              <p>{query.trim() ? `No design matches “${query.trim()}”.` : "No designs in this view yet."}</p>
            </div>
          ) : (
            sections.map((s) => (
              <div key={s.title || "list"} className="dsg-section">
                {s.title && (
                  <h3 className="dsg-section-title">
                    {s.title} <span>{s.works.length}</span>
                  </h3>
                )}
                <div className="dsg-grid">
                  {s.works.map((w) => {
                    const index = works.indexOf(w);
                    const item = w.newest;
                    const maker = makerName(item);
                    const platform = platformOf(item.brief);
                    const title = designTitle(item.brief);
                    return (
                      <button
                        key={w.group}
                        type="button"
                        tabIndex={-1}
                        className="dsg-card"
                        data-index={index}
                        data-state={item.state}
                        aria-current={index === at || undefined}
                        title={briefText(item.brief)}
                        onClick={() => {
                          setPicked(index);
                          deptUi.openDesign(dept.id, item.id);
                        }}
                        onMouseEnter={() => setPicked(index)}
                      >
                        <span className="dsg-cover">
                          <ItemPicture item={item} label={title} />
                          {platform && <span className="dsg-platform">{platform}</span>}
                          <span className="dsg-open" aria-hidden>
                            {item.state === "making" ? "Watch" : "Open"}
                          </span>
                        </span>
                        <span className="dsg-card-body">
                          <span className="dsg-card-title">{title}</span>
                          <span className="dsg-card-meta">
                            <span className="dsg-state" data-state={item.state}>
                              {item.state === "making" && maker ? `${maker} is designing` : STATE_WORD[item.state]}
                            </span>
                            <span className="dsg-meta-rest">
                              v{item.version}
                              {maker && item.state !== "making" ? ` · ${maker}` : ""} · {ago(item.updatedAt)}
                            </span>
                          </span>
                          {item.state === "failed" && item.reason && <span className="dsg-reason">{item.reason}</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function NewDesign({ dept, briefRef, lead, maxCount }: { dept: Department; briefRef: React.RefObject<HTMLTextAreaElement | null>; lead: string; maxCount: number }) {
  const { busy } = useDepartments();
  const [brief, setBrief] = useState("");
  const [platform, setPlatform] = useState<Platform>("ios");
  const [count, setCount] = useState(1);
  const chosen = PLATFORMS.find((p) => p.id === platform)!;
  const send = async () => {
    const text = brief.trim();
    if (!text || busy.job) return;
    if (await departmentStore.newJob(dept.id, `${text}\n\n${chosen.line}`, count, { workKind: "design" })) setBrief("");
  };
  return (
    <form
      className="dsg-new"
      aria-label="New design"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="dsg-new-head">
        <h3>New design</h3>
        <p>{lead} plans the screens, the designers build them with you.</p>
      </div>
      <label className="dsg-field">
        <span>Brief</span>
        <textarea
          ref={briefRef}
          rows={6}
          value={brief}
          maxLength={1800}
          placeholder="The screens you need, who uses them, what each screen must do, the feel you want…"
          onChange={(e) => setBrief(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
      </label>
      {!brief.trim() && (
        <div className="dsg-examples" aria-label="Examples">
          {EXAMPLES.map((x) => (
            <button key={x.title} type="button" tabIndex={-1} onClick={() => setBrief(x.brief)}>
              {x.title}
            </button>
          ))}
        </div>
      )}
      <div className="dsg-field">
        <span>
          Platform <em>{chosen.size}</em>
        </span>
        <span className="dsg-seg" role="group" aria-label="Platform">
          {PLATFORMS.map((p) => (
            <button key={p.id} type="button" tabIndex={-1} aria-pressed={p.id === platform} onClick={() => setPlatform(p.id)}>
              {p.word}
            </button>
          ))}
        </span>
      </div>
      <div className="dsg-field">
        <span>Directions to explore</span>
        <span className="dsg-seg" role="group" aria-label="How many directions">
          {Array.from({ length: maxCount }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" tabIndex={-1} aria-pressed={n === count} onClick={() => setCount(n)}>
              {n}
            </button>
          ))}
        </span>
      </div>
      <button type="submit" className="dsg-btn is-dark" disabled={!brief.trim() || !!busy.job}>
        {busy.job ? "Starting…" : count === 1 ? "Start the design" : `Start ${count} directions`}
        <kbd>↵</kbd>
      </button>
    </form>
  );
}

/** Two phone frames and a desktop frame, drawn in the UI's own lines. */
function EmptyArt() {
  return (
    <svg className="dsg-empty-art" viewBox="0 0 160 96" aria-hidden>
      <rect x="6" y="18" width="92" height="64" rx="6" className="a-panel" />
      <rect x="12" y="26" width="30" height="5" rx="2.5" className="a-line" />
      <rect x="12" y="36" width="80" height="22" rx="4" className="a-fill" />
      <rect x="12" y="63" width="38" height="12" rx="3" className="a-line" />
      <rect x="104" y="8" width="44" height="80" rx="8" className="a-panel" />
      <rect x="110" y="18" width="24" height="4" rx="2" className="a-line" />
      <circle cx="126" cy="44" r="12" className="a-fill" />
      <rect x="110" y="70" width="32" height="9" rx="4.5" className="a-accent" />
    </svg>
  );
}

function ago(seconds: number): string {
  const s = Math.max(0, Date.now() / 1000 - seconds);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
