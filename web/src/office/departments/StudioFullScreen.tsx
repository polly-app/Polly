// A department's canvas full screen over the 3D, opened from its wall screen indoors (F). The same
// canvas as in the tablet: approve, comment, redo, compare, new jobs. Esc closes it. While it is
// open the mouse is free and the world hears no keys (`deptUi.departmentKey`).

import { useEffect, useRef } from "react";
import { armMouseLook, exploreInput, releaseMouse } from "../explore/input";
import { modeStore } from "../explore/mode";
import { useTheme } from "../interior/themeStore";
import { departmentStore, useDepartments } from "./departmentStore";
import { kindOf, waitingCount } from "./departmentState";
import { deptUi, useDeptUi } from "./deptUi";
import { StudioCanvas } from "./StudioCanvas";
import "../hub/hub.css";
import "../ui/puffy.css";
import "./departments.css";

export function StudioFullScreen() {
  const { fullScreen } = useDeptUi();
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
  return (
    <div className="hub-root dpt-full-root" data-theme={theme}>
      <section className="pf hub-screen dpt-layer dpt-full" ref={root} tabIndex={-1} aria-label={`${dept.name}, full screen`} data-accent={kind.look.accent}>
        <header className="dpt-head">
          <div className="dpt-title">
            <h2 className="pf-title">{dept.name}</h2>
            <p className="dpt-sub">
              {kind.residents.map((r) => `${r.name}, ${r.title.toLowerCase()}`).join(" · ")}
              {waiting ? ` · ${waiting} waiting for you` : ""}
            </p>
          </div>
          <nav className="dpt-switch-bar" aria-label="Full screen">
            <button type="button" tabIndex={-1} className="dpt-link dpt-back" onClick={() => deptUi.closeFullScreen()}>
              Back to the office <kbd className="hub-kbd">Esc</kbd>
            </button>
          </nav>
        </header>
        <div className="dpt-main">
          <StudioCanvas key={dept.id} dept={dept} />
        </div>
        {notice && (
          <div className="dpt-notice" role="alert">
            {notice}
            <button type="button" className="dpt-link" tabIndex={-1} onClick={() => departmentStore.clearNotice()}>
              OK
            </button>
          </div>
        )}
        <footer className="dpt-keys" aria-hidden>
          <span><kbd className="hub-kbd">←</kbd><kbd className="hub-kbd">→</kbd><kbd className="hub-kbd">↑</kbd><kbd className="hub-kbd">↓</kbd> choose</span>
          <span><kbd className="hub-kbd">A</kbd> approve</span>
          <span><kbd className="hub-kbd">C</kbd> comment</span>
          <span><kbd className="hub-kbd">R</kbd> redo</span>
          <span><kbd className="hub-kbd">[</kbd><kbd className="hub-kbd">]</kbd> versions</span>
          <span><kbd className="hub-kbd">↵</kbd> compare</span>
          <span><kbd className="hub-kbd">N</kbd> new job</span>
          <span><kbd className="hub-kbd">Esc</kbd> back to the office</span>
        </footer>
      </section>
    </div>
  );
}
