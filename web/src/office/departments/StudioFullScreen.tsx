// A department full screen over the 3D, opened from a wall screen indoors (F) on that screen's tab.
// The same views as in the tablet: every job, and the Video, Posters, Audio and Games editors.
// Esc closes it. While it is open the mouse is free and the world hears no keys
// (`deptUi.departmentKey`).

import { useEffect, useRef } from "react";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { useTheme } from "../interior/themeStore";
import { departmentStore, useDepartments } from "./departmentStore";
import { kindOf, waitingCount } from "./departmentState";
import { deptUi, useDeptUi } from "./deptUi";
import { makesDesigns, makesMedia, StudioKeys, StudioViews } from "./editors/StudioViews";
import { useTeams } from "../teams/teamsStore";
import "../hub/hub.css";
import "../ui/puffy.css";
import "./departments.css";

export function StudioFullScreen() {
  const { fullScreen, fullTeam } = useDeptUi();
  const { teams } = useTeams();
  const team = fullTeam ? teams.find((t) => t.id === fullTeam) : undefined;
  const { data, notice } = useDepartments();
  const theme = useTheme();
  const root = useRef<HTMLElement>(null);
  const dept = fullScreen ? data.departments[fullScreen] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;

  useEffect(() => {
    if (!fullScreen) return;
    exploreInput.reset();
    releaseMouse(true);
    root.current?.focus({ preventScroll: true });
    return () => {
      if (modeStore.get() === "explore") armMouseLook();
    };
  }, [fullScreen]);
  // The department moved out while it was open.
  useEffect(() => {
    if (fullScreen && !dept && departmentStore.get().status === "ready") deptUi.closeFullScreen();
  }, [fullScreen, dept]);

  if (!dept || !kind) return null;
  const waiting = waitingCount(data, dept.id);
  const sub = `${team ? `The team's canvas in the ${dept.name}` : `${kind.residents.length} ${kind.residents[0]?.title.toLowerCase() ?? "maker"}s, each on their own jobs`}${waiting ? ` · ${waiting} waiting for you` : ""}`;
  // The studios' own views (the UI Studio's designs, the Media Studio's dashboard and editors) bring
  // their own header (the studio in their sidebar, the way back beside the search) and key hints, so
  // they fill the whole window.
  const designs = makesDesigns(kind.workKinds);
  if (designs || makesMedia(kind.workKinds))
    return (
      <div className="hub-root dpt-full-root" data-theme={theme}>
        <section className={`pf hub-screen dpt-layer dpt-full ${designs ? "is-designs" : "is-media"}`} ref={root} tabIndex={-1} aria-label={`${dept.name}, full screen`} data-accent={kind.look.accent}>
          <StudioViews
            dept={dept}
            teamId={team ? team.id : null}
            heading={{
              title: team ? team.name : dept.name,
              sub: team ? `The team's ${designs ? "designs" : "videos and posters"} in the ${dept.name}` : `${kind.residents.length} ${designs ? "product designers" : "media makers"}`,
            }}
            onLeave={() => deptUi.closeFullScreen()}
          />
          {notice && (
            <div className="dpt-notice" role="alert">
              {notice}
              <button type="button" className="dpt-link" tabIndex={-1} onClick={() => departmentStore.clearNotice()}>
                OK
              </button>
            </div>
          )}
        </section>
      </div>
    );
  return (
    <div className="hub-root dpt-full-root" data-theme={theme}>
      <section className="pf hub-screen dpt-layer dpt-full" ref={root} tabIndex={-1} aria-label={`${dept.name}, full screen`} data-accent={kind.look.accent}>
        <header className="dpt-head">
          <div className="dpt-title">
            <h2 className="pf-title">{team ? team.name : dept.name}</h2>
            <p className="dpt-sub">{sub}</p>
          </div>
          <nav className="dpt-switch-bar" aria-label="Full screen">
            <button type="button" tabIndex={-1} className="dpt-link dpt-back" onClick={() => deptUi.closeFullScreen()}>
              Back to the office <kbd className="hub-kbd">Esc</kbd>
            </button>
          </nav>
        </header>
        <div className="dpt-main">
          <StudioViews dept={dept} teamId={team ? team.id : null} />
        </div>
        {notice && (
          <div className="dpt-notice" role="alert">
            {notice}
            <button type="button" className="dpt-link" tabIndex={-1} onClick={() => departmentStore.clearNotice()}>
              OK
            </button>
          </div>
        )}
        <StudioKeys dept={dept} leave="back to the office" />
      </section>
    </div>
  );
}
