// A temporary way into the Teams view until the user's tablet (Stage 2) mounts it as its Teams
// tab: a "Teams" button and the T key open it over the scene. It also starts the team feature
// (the connection and the floor sync), so the building shows teams even while the panel is shut.
//
// Merge point: Stage 2's tablet mounts <TeamsView /> itself; keep the two `useEffect`s somewhere
// that always runs and drop the button and the panel.

import { useEffect, useState } from "react";
import { armMouseLook, releaseMouse } from "../explore/input";
import { connectTeams } from "./connect";
import { startFloorSync } from "./floorSync";
import { TeamsView } from "./TeamsView";
import { useTeams } from "./teamsStore";

const isEditable = (el: Element | null): boolean => !!el && ((el as HTMLElement).isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export function TeamsPanel() {
  const [open, setOpen] = useState(false);
  const { teams, proposals } = useTeams();
  const waiting = proposals.length + teams.filter((t) => t.status === "needs_you" || t.status === "delivered" || t.status === "stuck").length;

  useEffect(() => void connectTeams(), []);
  useEffect(() => startFloorSync(), []);

  // The cursor is free while the panel is open and mouse look is armed again when it closes.
  useEffect(() => {
    if (!open) return;
    releaseMouse(true);
    return () => armMouseLook();
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === "Escape" && open) {
        setOpen(false);
        e.stopPropagation();
      } else if (e.code === "KeyT" && !isEditable(e.target as Element | null) && !isEditable(document.activeElement)) {
        setOpen((o) => !o);
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  return (
    <>
      <button type="button" className="teams-launch" tabIndex={-1} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Teams
        {waiting > 0 && (
          <span className="teams-launch-count" aria-label={`${waiting} waiting for you`}>
            {waiting}
          </span>
        )}
        <kbd>T</kbd>
      </button>
      {open && (
        <aside className="teams-panel" role="dialog" aria-label="Teams">
          <header className="teams-panel-head">
            <h2>Teams</h2>
            <button type="button" className="teams-btn teams-btn-quiet" onClick={() => setOpen(false)}>
              Close
            </button>
          </header>
          <TeamsView />
        </aside>
      )}
    </>
  );
}
