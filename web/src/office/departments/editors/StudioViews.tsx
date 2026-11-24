// A studio's body, full screen and in the tablet alike: tabs for every job and for the four
// editors (Video, Posters, Audio, Games), each with how many pieces wait for the user, and the tab
// on screen. Kinds that make one sort of work (no `workKinds`) show the jobs canvas alone.
//
// Keys (no text box focused): 1 every job · 2 Video · 3 Posters · 4 Audio · 5 Games

import { useEffect, useMemo } from "react";
import { useDepartments } from "../departmentStore";
import { kindOf, waitingCount } from "../departmentState";
import { deptUi, type StudioTab, useDeptUi } from "../deptUi";
import { StudioCanvas } from "../StudioCanvas";
import { DesignsView } from "../designs/DesignsView";
import type { Department, MediaGroup } from "../types";
import { GROUP_WORD, GROUPS, waitingByGroup } from "../work";
import { EditorShell, GROUP_ICON } from "./EditorShell";
import { Icon } from "./icons";
import "./editors.css";

type MediaTab = "all" | MediaGroup;
const TABS: MediaTab[] = ["all", ...GROUPS];
const TAB_WORD = (tab: StudioTab) => (tab === "all" ? "Every job" : GROUP_WORD[tab].title);
/** Whether a kind makes design files (the UI Studio): it shows the designs view. */
export const makesDesigns = (workKinds: readonly string[] | undefined): boolean => !!workKinds?.includes("design");

/** A studio's views: its whole canvas, or with `teamId` only that team's work (the team floor's canvas). */
export function StudioViews({ dept, teamId = null }: { dept: Department; teamId?: string | null }) {
  const { data } = useDepartments();
  const ui = useDeptUi();
  const kind = kindOf(data, dept);
  const designs = makesDesigns(kind?.workKinds);
  const tabbed = !!kind?.workKinds?.length && !designs;
  const waiting = useMemo(() => waitingByGroup(data, dept.id), [data, dept.id]);
  const all = waitingCount(data, dept.id);
  const tab: MediaTab = ui.tab === "designs" ? "all" : ui.tab;

  useEffect(() => {
    if (!tabbed) return;
    deptUi.setTabKeys((e, editable) => {
      if (editable || e.metaKey || e.ctrlKey || e.altKey) return false;
      const n = Number(e.key);
      if (!Number.isInteger(n) || n < 1 || n > TABS.length || e.code.startsWith("Numpad")) return false;
      if (!e.repeat) deptUi.setTab(TABS[n - 1]);
      return true;
    });
    return () => deptUi.setTabKeys(null);
  }, [tabbed]);

  if (designs) return <DesignsView key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} />;
  if (!tabbed) return <StudioCanvas key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} />;
  return (
    <div className="med-views">
      <nav className="med-rail" role="tablist" aria-label={`${dept.name}: views`} aria-orientation="vertical">
        {TABS.map((t, i) => {
          const count = t === "all" ? all : waiting[t];
          return (
            <button key={t} type="button" role="tab" tabIndex={-1} aria-selected={t === tab} className="med-rail-btn" title={`${TAB_WORD(t)} (${i + 1})`} onClick={() => deptUi.setTab(t)}>
              <span className="med-rail-icon">
                <Icon name={t === "all" ? "jobs" : GROUP_ICON[t]} size={18} />
                {count > 0 && (
                  <span className="med-rail-count" aria-label={`${count} waiting for you`}>
                    {count}
                  </span>
                )}
              </span>
              <span className="med-rail-word">{t === "all" ? "Jobs" : TAB_WORD(t)}</span>
            </button>
          );
        })}
      </nav>
      <div className="med-view" role="tabpanel" aria-label={TAB_WORD(tab)}>
        {tab === "all" ? <StudioCanvas key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} /> : <EditorShell key={`${dept.id}:${tab}:${teamId}`} dept={dept} group={tab} teamId={teamId} />}
      </div>
    </div>
  );
}

/** The key hints under a studio view, for the tab on screen. */
export function StudioKeys({ dept, leave }: { dept: Department; leave: string }) {
  const { data } = useDepartments();
  const { tab: rawTab } = useDeptUi();
  const kind = kindOf(data, dept);
  const k = (...keys: string[]) => keys.map((key) => <kbd key={key} className="hub-kbd">{key}</kbd>);
  if (makesDesigns(kind?.workKinds))
    return (
      <footer className="dpt-keys" aria-hidden>
        <span>{k("←", "→", "↑", "↓")} choose</span>
        <span>{k("↵")} open in the editor</span>
        <span>{k("N")} new design</span>
        <span>{k("Esc")} {leave}</span>
      </footer>
    );
  const tabbed = !!kind?.workKinds?.length;
  const tab: MediaTab = rawTab === "designs" ? "all" : rawTab;
  if (!tabbed || tab === "all")
    return (
      <footer className="dpt-keys" aria-hidden>
        {tabbed && <span>{k("1", "5")} views</span>}
        <span>{k("←", "→", "↑", "↓")} choose</span>
        <span>{k("A")} approve</span>
        <span>{k("C")} comment</span>
        <span>{k("R")} redo</span>
        <span>{k("[", "]")} versions</span>
        <span>{k("↵")} compare</span>
        <span>{k("N")} new job</span>
        <span>{k("Esc")} {leave}</span>
      </footer>
    );
  const own: Record<MediaGroup, [string[], string][]> = {
    video: [
      [["Space"], "play"],
      [["←", "→"], "frame"],
      [["V", "D", "C"], "select, draw, comment"],
    ],
    posters: [
      [["+", "−"], "zoom"],
      [["W"], "whole job"],
    ],
    audio: [
      [["Space"], "play"],
      [["←", "→"], "move"],
    ],
    games: [
      [["↵"], "play"],
      [["C"], "note"],
    ],
  };
  return (
    <footer className="dpt-keys" aria-hidden>
      <span>{k("1", "5")} views</span>
      <span>{k("↑", "↓")} choose</span>
      {own[tab].map(([keys, word]) => (
        <span key={word}>
          {k(...keys)} {word}
        </span>
      ))}
      <span>{k("A")} approve</span>
      <span>{k("S")} send back</span>
      <span>{k("R")} redo</span>
      <span>{k(tab === "video" ? "B" : "V")} compare</span>
      <span>{k("Esc")} {leave}</span>
    </footer>
  );
}
