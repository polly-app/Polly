// The tablet screen's own chrome: the sidebar (workspace, search, sections with their number
// keys, staff, you) and the page header (title, one line of context).

import { type ReactNode, useRef, useState } from "react";
import type { HubStatus } from "./hubStore";
import { useAgentAvatars } from "./avatars";
import type { Agent } from "./contract";
import { bannerOf } from "../agents/banner/pattern";
import { Face } from "./Face";
import { chiefOf, sortPeople } from "./hubState";
import { useHub } from "./hubStore";
import { HUB_TABS, type HubTab, hubUi, TAB_LABEL, tabKey, useHubUi } from "./hubUi";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ScreenTitle() {
  const ui = useHubUi();
  const { data } = useHub();
  const needs = data.approvals.length;
  const working = data.agents.filter((a) => a.state === "working").length;
  const chief = chiefOf(data.agents);

  let title: string = TAB_LABEL[ui.tab];
  let sub = "";
  if (ui.tab === "people") {
    sub = `${plural(data.agents.length, "person", "people")} in the office · ${working} working${needs ? ` · ${needs} waiting for you` : ""}`;
  } else if (ui.tab === "needs") {
    sub = needs ? `${plural(needs, "request", "requests")} waiting for your answer` : "All clear";
  } else if (ui.tab === "chief") {
    title = "Chief of Staff";
    sub = chief && chief.name !== title ? `${chief.name} runs the office for you` : "Runs the office for you";
  } else if (ui.tab === "map") {
    sub = "The island and every floor of the HQ";
  } else if (ui.tab === "teams") {
    sub = "Who works with whom, and where";
  } else if (ui.tab === "spaces") {
    sub = "Pages your agents keep for you, and what the office's screens show";
  } else if (ui.tab === "market") {
    sub = "Ready-made agents set up by Polly. Hire one, change anything later";
  } else if (ui.tab === "settings") {
    sub = "Connections, voice, computers and keys";
  } else if (ui.tab === "meetings") {
    sub = "Gather people at the round table on the Meeting floor";
  }

  return (
    <div className="hub-title">
      <span className="hub-title-icon" aria-hidden>
        <TabIcon tab={ui.tab} />
      </span>
      <div className="hub-title-text">
        <h1 className="hub-h1">{title}</h1>
        {sub && <p className="hub-sub">{sub}</p>}
      </div>
    </div>
  );
}

const TAB_ICON: Record<HubTab, ReactNode> = {
  home: (
    <>
      <path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1v-8.5z" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.6.7 2.7 2.3 3 4.7" />
    </>
  ),
  needs: (
    <>
      <path d="M4 13.5 6.5 5h11l2.5 8.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5.5z" />
      <path d="M4 13.5h4.5l1 2.5h5l1-2.5H20" />
    </>
  ),
  chief: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12.5h17" />
    </>
  ),
  map: (
    <>
      <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z" />
      <path d="M9 4v14M15 6v14" />
    </>
  ),
  teams: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  spaces: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
      <path d="M3.5 9h17M9 9v11" />
      <path d="M12.5 13h5M12.5 16.5h3.5" />
    </>
  ),
  market: (
    <>
      <path d="M4 9.5 5.5 4.5h13L20 9.5" />
      <path d="M4 9.5c0 1.4 1.1 2.5 2.7 2.5s2.6-1.1 2.6-2.5c0 1.4 1.1 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1 2.5 2.6 2.5S20 10.9 20 9.5" />
      <path d="M5.5 12v7.5h13V12M10 19.5v-4.5h4v4.5" />
    </>
  ),
  meetings: (
    <>
      <circle cx="12" cy="12.5" r="4.2" />
      <circle cx="12" cy="4.6" r="1.6" />
      <circle cx="19.4" cy="15.6" r="1.6" />
      <circle cx="4.6" cy="15.6" r="1.6" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </>
  ),
};

export function TabIcon({ tab }: { tab: HubTab }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {TAB_ICON[tab]}
    </svg>
  );
}

/** The left card (after the owner's Nolito reference): the logo and a fold button, search, the
 *  office's sections, the staff, then Settings and a card with how the office is doing. Folded, it
 *  is an icon rail; hovering an icon shows its name in a tip. A narrow window is always folded. */
export function Sidebar({ status, collapsed, narrow }: { status: HubStatus; collapsed: boolean; narrow: boolean }) {
  const [query, setQuery] = useState("");
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const side = useRef<HTMLElement>(null);
  // The tip is drawn on the screen itself (not in the sidebar, which clips), at the hovered icon.
  const showTip = (target: EventTarget | null) => {
    const el = (target as Element | null)?.closest<HTMLElement>("[data-tip]");
    const screen = side.current?.closest<HTMLElement>(".hub-screen");
    if (!collapsed || !el || !screen || !side.current?.contains(el)) return setTip(null);
    const box = screen.getBoundingClientRect();
    const scale = box.width / screen.offsetWidth || 1; // the tablet is drawn scaled in 3D
    const r = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip ?? "", top: (r.top + r.height / 2 - box.top) / scale, left: (r.right - box.left) / scale + 10 });
  };
  const toggle = () => {
    setTip(null);
    hubUi.setSideCollapsed(!collapsed);
  };
  return (
    <>
      <aside
        className="hub-side"
        ref={side}
        data-collapsed={collapsed || undefined}
        onPointerOver={(e) => showTip(e.target)}
        onPointerLeave={() => setTip(null)}
        onPointerDown={() => setTip(null)}
      >
        <div className="hub-side-head">
          <span className="hub-logo">
            <img src="./brand/app-icon.png" alt="" draggable={false} />
            <b>Polly</b>
          </span>
          {!narrow && (
            <button type="button" className="hub-fold" tabIndex={-1} onClick={toggle} aria-label={collapsed ? "Open the sidebar" : "Fold the sidebar"} data-tip="Open the sidebar">
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
                <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d={collapsed ? "M8 3.75v12.5" : "M12 3.75v12.5"} stroke="currentColor" strokeWidth="1.5" />
                <path d={collapsed ? "M11.5 8.25 13.25 10l-1.75 1.75" : "M7.5 8.25 5.75 10l1.75 1.75"} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        {collapsed ? (
          <button
            type="button"
            className="hub-search-btn"
            tabIndex={-1}
            data-tip="Find someone  /"
            aria-label="Find someone"
            onClick={() => {
              setTip(null);
              if (!narrow) hubUi.setSideCollapsed(false);
              requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".hub-search input")?.focus());
            }}
          >
            <SearchGlyph />
          </button>
        ) : (
          <Search query={query} onQuery={setQuery} />
        )}
        <div className="hub-side-scroll">
          {!query && (
            <>
              <span className="hub-label">Office</span>
              <TabDock group="office" />
              <hr className="hub-rule" />
            </>
          )}
          <StaffList query={collapsed ? "" : query} />
        </div>
        <div className="hub-side-foot">
          <TabDock group="app" />
          {!collapsed && <OfficeCard status={status} />}
        </div>
      </aside>
      {tip && (
        <span className="hub-tip" style={{ top: tip.top, left: tip.left }} role="tooltip">
          {tip.text}
        </span>
      )}
    </>
  );
}

/** How the office is doing today, and the two things you most often do next. */
function OfficeCard({ status }: { status: HubStatus }) {
  const { data } = useHub();
  const ui = useHubUi();
  const people = data.agents.length;
  const working = data.agents.filter((a) => a.state === "working").length;
  const needs = data.approvals.length;
  const source =
    status.source === "fake" ? "Demo data" : status.source === "backend" && !status.online ? "Reconnecting…" : status.source === "connecting" ? "Connecting…" : "";
  return (
    <div className="hub-office">
      <div className="hub-office-head">
        <span className="hub-office-icon">
          <img src="./brand/app-icon.png" alt="" draggable={false} />
        </span>
        <span>
          <b>Polly HQ today</b>
          <span className="hub-office-line" data-warn={source === "Reconnecting…" || undefined}>
            {working}/{people} working{needs ? ` · ${needs} need you` : ""}
            {source && ` · ${source}`}
          </span>
        </span>
      </div>
      <span className="hub-office-bar" aria-hidden>
        <span style={{ width: `${people ? (working / people) * 100 : 0}%` }} />
      </span>
      <div className="hub-office-actions">
        {needs > 0 ? (
          <button type="button" className="hub-office-btn" tabIndex={-1} onClick={() => hubUi.setTab("needs")}>
            Review {needs}
          </button>
        ) : (
          <button type="button" className="hub-office-btn" tabIndex={-1} onClick={() => hubUi.setTab("map")}>
            Map
          </button>
        )}
        <button type="button" className="hub-office-go" tabIndex={-1} aria-current={ui.tab === "chief" || undefined} onClick={() => hubUi.setTab("chief")}>
          Chief
          <span aria-hidden>
            <svg viewBox="0 0 16 16" width="12" height="12">
              <path d="m6 3.5 4.5 4.5L6 12.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </button>
      </div>
    </div>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Finds someone on the staff. / focuses it from anywhere in the tablet; Enter opens the first match. */
function Search({ query, onQuery }: { query: string; onQuery(q: string): void }) {
  const { data } = useHub();
  const input = useRef<HTMLInputElement>(null);
  const first = () => matches(data.agents, query)[0];
  return (
    <label className="hub-search">
      <SearchGlyph />
      <input
        ref={input}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          const hit = first();
          if (e.key === "Enter" && hit) {
            onQuery("");
            input.current?.blur();
            hubUi.openChat(hit.id, hit.role === "chief");
          }
        }}
        placeholder="Find someone"
        aria-label="Find someone on the staff"
        tabIndex={-1}
      />
      <kbd className="hub-kbd">/</kbd>
    </label>
  );
}

const matches = (agents: readonly Agent[], query: string): Agent[] => {
  const q = query.trim().toLowerCase();
  return q ? sortPeople(agents).filter((a) => a.name.toLowerCase().includes(q)) : [];
};

/** The sidebar's sections: the office ones up top, the app's own (Settings) by the footer. Number keys pick a section too (Settings 9, Meetings 0). */
export function TabDock({ group = "office" }: { group?: "office" | "app" }) {
  const ui = useHubUi();
  const { data } = useHub();
  const needs = data.approvals.length;
  const tabs = HUB_TABS.filter((t) => (group === "app") === (t === "settings"));
  return (
    <nav className="hub-tabs" data-group={group} role="tablist" aria-label={group === "app" ? "App" : "Office"} aria-orientation="vertical">
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" className="hub-tab" data-tab={t} data-tip={`${TAB_LABEL[t]}  ${tabKey(t)}`} aria-selected={ui.tab === t && !(t === "people" && ui.chatAgentId)} tabIndex={-1} onClick={() => hubUi.setTab(t)}>
          <span className="hub-tab-icon">
            <TabIcon tab={t} />
          </span>
          <span className="hub-tab-label">{TAB_LABEL[t]}</span>
          {t === "needs" && needs > 0 && <span className="hub-badge">{needs}</span>}
          <kbd className="hub-kbd">{tabKey(t)}</kbd>
        </button>
      ))}
    </nav>
  );
}

/** How many of the staff the sidebar lists; the rest are a click away in People. */
const STAFF_SHOWN = 6;
const STAFF_WORD: Partial<Record<string, string>> = { working: "Working", needs_you: "Needs you", stuck: "Stuck", offline: "Offline" };

/** The sidebar's staff: who needs you and who is working first, one click from their chat. With a
 *  search, everyone whose name matches (the Chief too). */
export function StaffList({ query = "" }: { query?: string }) {
  const ui = useHubUi();
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const [folded, setFolded] = useState(false);
  const searching = query.trim() !== "";
  const staff = searching ? matches(data.agents, query) : sortPeople(data.agents.filter((a) => a.role !== "chief"));
  if (staff.length === 0) return searching ? <p className="hub-staff-none">Nobody called “{query.trim()}”.</p> : null;
  const shown = searching ? staff : staff.slice(0, STAFF_SHOWN);
  return (
    <nav className="hub-staff" aria-label="Staff">
      <button type="button" className="hub-group" tabIndex={-1} aria-expanded={searching || !folded} onClick={() => setFolded((f) => !f)} disabled={searching}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {searching ? "Results" : "Staff"}
        <span className="hub-tabs-count">{staff.length}</span>
      </button>
      {(searching || !folded) &&
        shown.map((a) => (
          <button
            key={a.id}
            type="button"
            className="hub-staff-row"
            data-state={a.state}
            aria-current={(ui.tab === "people" && ui.chatAgentId === a.id) || (a.role === "chief" && ui.tab === "chief") ? "true" : undefined}
            tabIndex={-1}
            onClick={() => hubUi.openChat(a.id, a.role === "chief")}
            data-tip={STAFF_WORD[a.state] ? `${a.name} · ${STAFF_WORD[a.state]}` : a.name}
          >
            <Face avatar={avatarOf(a)} size="sm" banner={bannerOf(a)} seed={a.id} />
            <span className="hub-staff-who">
              <span className="hub-staff-name">{a.name}</span>
              {a.title && <span className="hub-staff-title">{a.title}</span>}
            </span>
            {STAFF_WORD[a.state] && <span className="hub-staff-state">{STAFF_WORD[a.state]}</span>}
          </button>
        ))}
      {!searching && !folded && staff.length > shown.length && (
        <button type="button" className="hub-staff-more" tabIndex={-1} onClick={() => hubUi.setTab("people")}>
          See all {staff.length}
        </button>
      )}
    </nav>
  );
}
