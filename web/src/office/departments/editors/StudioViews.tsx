// A studio's body, full screen and in the tablet alike. The UI Studio shows its designs view; the
// Media Studio its dashboard of videos and posters, or the editor of the piece open in it
// (`deptUi.work`, Back returns to the dashboard). Kinds that make one sort of work (no `workKinds`)
// show the jobs canvas alone.

import { useMemo } from "react";
import { useDepartments } from "../departmentStore";
import { kindOf } from "../departmentState";
import { deptUi, useDeptUi } from "../deptUi";
import { StudioCanvas } from "../StudioCanvas";
import { DesignsView } from "../designs/DesignsView";
import { MediaView } from "../media/MediaView";
import type { Department, MediaGroup } from "../types";
import { GROUPS, type Work, worksOf } from "../work";
import { EditorShell } from "./EditorShell";
import "./editors.css";
import "../media/editor.css";

/** Whether a kind makes design files (the UI Studio): it shows the designs view. */
export const makesDesigns = (workKinds: readonly string[] | undefined): boolean => !!workKinds?.includes("design");
/** Whether a kind makes videos and posters (the Media Studio): it shows the media dashboard. */
export const makesMedia = (workKinds: readonly string[] | undefined): boolean => !!workKinds?.some((k) => k === "video" || k === "poster");

/** The Media Studio piece with this result key, and its group (archived ones too: they open from Archived). */
export function findWork(data: ReturnType<typeof useDepartments>["data"], deptId: string, key: string | null): { work: Work; group: MediaGroup } | null {
  if (!key) return null;
  for (const group of GROUPS) {
    const work = worksOf(data, deptId, group, null, "all").find((w) => w.group === key);
    if (work) return { work, group };
  }
  return null;
}

type Props = {
  dept: Department;
  teamId?: string | null;
  /** The studio's (or team's) name for the sidebar, full screen only. */
  heading?: { title: string; sub: string } | null;
  onLeave?: (() => void) | null;
};

/** A studio's views: its whole work, or with `teamId` only that team's (the team floor's). */
export function StudioViews({ dept, teamId = null, heading = null, onLeave = null }: Props) {
  const { data } = useDepartments();
  const ui = useDeptUi();
  const kind = kindOf(data, dept);
  const open = useMemo(() => findWork(data, dept.id, ui.work), [data, dept.id, ui.work]);

  if (makesDesigns(kind?.workKinds)) return <DesignsView key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} heading={heading} onLeave={onLeave} />;
  if (!makesMedia(kind?.workKinds)) return <StudioCanvas key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} />;
  if (open)
    return (
      <EditorShell
        key={`${dept.id}:${open.work.group}`}
        dept={dept}
        work={open.work}
        group={open.group}
        backWord={heading?.title ?? dept.name}
        onBack={() => deptUi.openWork(null)}
      />
    );
  return <MediaView key={`${dept.id}:${teamId}`} dept={dept} teamId={teamId} heading={heading} onLeave={onLeave} />;
}

/** The key hints under a studio view: the jobs canvas's (the studios' own views show theirs). */
export function StudioKeys({ dept, leave }: { dept: Department; leave: string }) {
  const { data } = useDepartments();
  const kind = kindOf(data, dept);
  const k = (...keys: string[]) => keys.map((key) => <kbd key={key} className="hub-kbd">{key}</kbd>);
  if (makesDesigns(kind?.workKinds) || makesMedia(kind?.workKinds)) return null;
  return (
    <footer className="dpt-keys" aria-hidden>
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
}
