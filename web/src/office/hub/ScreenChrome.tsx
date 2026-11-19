// The tablet screen's own chrome: the sidebar (sections, with their number keys) and the page
// header (title, one line of context).

import type { ReactNode } from "react";
import { chiefOf } from "./hubState";
import { useHub } from "./hubStore";
import { HUB_TABS, type HubTab, hubUi, TAB_LABEL, useHubUi } from "./hubUi";

function greeting(hour: number): string {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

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
    title = greeting(new Date().getHours());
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
  } else if (ui.tab === "settings") {
    sub = "Voice and keys";
  }

  return (
    <div className="hub-title">
      <h1 className="hub-h1">{title}</h1>
      {sub && <p className="hub-sub">{sub}</p>}
    </div>
  );
}

const TAB_ICON: Record<HubTab, ReactNode> = {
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

/** The sidebar's section list. Keys 1 to 6 pick a section too. */
export function TabDock() {
  const ui = useHubUi();
  const { data } = useHub();
  const needs = data.approvals.length;
  return (
    <nav className="hub-tabs" role="tablist" aria-label="Tablet" aria-orientation="vertical">
      {HUB_TABS.map((tab, i) => (
        <button key={tab} type="button" role="tab" className="hub-tab" aria-selected={ui.tab === tab} tabIndex={-1} onClick={() => hubUi.setTab(tab)}>
          <TabIcon tab={tab} />
          <span className="hub-tab-label">{TAB_LABEL[tab]}</span>
          {tab === "needs" && needs > 0 && <span className="hub-badge">{needs}</span>}
          <kbd className="hub-kbd">{i + 1}</kbd>
        </button>
      ))}
    </nav>
  );
}
