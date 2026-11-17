// The tablet screen's own chrome: the big title at the top and the tab dock at the bottom.

import { chiefOf } from "./hubState";
import { useHub } from "./hubStore";
import { HUB_TABS, hubUi, TAB_LABEL, useHubUi } from "./hubUi";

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
    sub = `${plural(data.agents.length, "person", "people")} here, ${working} working${needs ? `, ${needs} waiting for you` : ""}`;
  } else if (ui.tab === "needs") {
    sub = needs ? `${plural(needs, "request", "requests")} waiting for your answer` : "All clear";
  } else if (ui.tab === "chief") {
    title = "Chief of Staff";
    sub = chief && chief.name !== title ? `${chief.name} runs the office for you` : "Runs the office for you";
  } else if (ui.tab === "settings") {
    sub = "Voice and keys";
  }

  return (
    <div className="hub-title">
      <h1 className="pf-mega hub-mega">{title}</h1>
      {sub && <p className="hub-sub">{sub}</p>}
    </div>
  );
}

export function TabDock() {
  const ui = useHubUi();
  const { data } = useHub();
  const needs = data.approvals.length;
  return (
    <nav className="hub-tabs" role="tablist" aria-label="Tablet">
      {HUB_TABS.map((tab, i) => (
        <button key={tab} type="button" role="tab" className="hub-tab" aria-selected={ui.tab === tab} tabIndex={-1} onClick={() => hubUi.setTab(tab)}>
          {TAB_LABEL[tab]}
          {tab === "needs" && needs > 0 && <span className="hub-badge">{needs}</span>}
          <kbd className="hub-kbd">{i + 1}</kbd>
        </button>
      ))}
    </nav>
  );
}
