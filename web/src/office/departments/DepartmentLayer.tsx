// "Buildings": a layer over the whole tablet screen with the Build catalog or one building's
// canvas. Mounted once in the tablet (`hub/Hub.tsx`); draws nothing until a view is open, and
// closes when the tablet closes or its tab changes.

import { useEffect, useRef } from "react";
import { useHubUi } from "../hub/hubUi";
import { BuildCatalog } from "./BuildCatalog";
import { departmentStore, useDepartments } from "./departmentStore";
import { kindOf, waitingCount } from "./departmentState";
import { deptUi, useDeptUi } from "./deptUi";
import { StudioCanvas } from "./StudioCanvas";
import "./departments.css";

export function DepartmentLayer() {
  const ui = useDeptUi();
  const hub = useHubUi();
  const opened = useRef<{ tab: string } | null>(null);

  // The layer belongs to the tablet as it was when it opened: closing it or moving to another
  // tab closes the layer too.
  useEffect(() => {
    if (!ui.view) {
      opened.current = null;
      return;
    }
    if (!opened.current) opened.current = { tab: hub.tab };
    if (!hub.open || hub.tab !== opened.current.tab) deptUi.close();
  }, [ui.view, hub.open, hub.tab]);

  if (!ui.view || !hub.open) return null;
  return <Layer />;
}

function Layer() {
  const ui = useDeptUi();
  const { data, status, notice } = useDepartments();
  const root = useRef<HTMLElement>(null);
  const view = ui.view!;
  const depts = Object.values(data.departments).sort((a, b) => a.createdAt - b.createdAt);
  const dept = view.kind === "studio" ? data.departments[view.deptId] : undefined;
  const kind = dept ? kindOf(data, dept) : undefined;

  useEffect(() => root.current?.focus({ preventScroll: true }), [view.kind]);
  // A building removed elsewhere (or never there): show Build instead.
  useEffect(() => {
    if (view.kind === "studio" && status !== "connecting" && !dept) deptUi.open({ kind: "build", plotId: null });
  }, [view, dept, status]);

  const waiting = dept ? waitingCount(data, dept.id) : 0;
  const sub =
    view.kind === "build"
      ? "Pick a kind of department and a free tower for it."
      : dept && kind
        ? `${kind.residents.map((r) => `${r.name}, ${r.title.toLowerCase()}`).join(" · ")}${waiting ? ` · ${waiting} waiting for you` : ""}`
        : "";

  return (
    <section className="dpt-layer" ref={root} tabIndex={-1} aria-label={view.kind === "build" ? "New department" : (dept?.name ?? "Department")} data-accent={kind?.look.accent}>
      <header className="dpt-head">
        <div className="dpt-title">
          <h2 className="pf-title">{view.kind === "build" ? "New department" : (dept?.name ?? "")}</h2>
          {sub && <p className="dpt-sub">{sub}</p>}
        </div>
        <nav className="dpt-switch-bar" aria-label="Departments">
          {depts.map((d) => {
            const n = waitingCount(data, d.id);
            return (
              <button key={d.id} type="button" tabIndex={-1} className="dpt-chip" aria-current={dept?.id === d.id || undefined} data-accent={kindOf(data, d)?.look.accent} onClick={() => deptUi.open({ kind: "studio", deptId: d.id })}>
                <i className="dpt-chip-dot" aria-hidden />
                {d.name}
                {n > 0 && <span className="pf-count">{n}</span>}
              </button>
            );
          })}
          <button type="button" tabIndex={-1} className="dpt-chip is-build" aria-current={view.kind === "build" || undefined} onClick={() => deptUi.open({ kind: "build", plotId: null })}>
            + New department
          </button>
          {status === "demo" && <span className="hub-chip" title="No backend answered, so this is built-in sample data.">Demo</span>}
          <button type="button" tabIndex={-1} className="dpt-link dpt-back" onClick={() => deptUi.close()}>
            Back <kbd className="hub-kbd">Esc</kbd>
          </button>
        </nav>
      </header>
      <div className="dpt-main">
        {status === "offline" && view.kind === "studio" ? (
          <p className="dpt-empty">Polly's backend is not running, so the studio cannot be opened. It comes back by itself.</p>
        ) : view.kind === "build" ? (
          <BuildCatalog key={view.plotId ?? "any"} plotId={view.plotId} />
        ) : dept && dept.status !== "ready" ? (
          <p className="dpt-empty">{dept.status === "removing" ? `The ${dept.name} is moving out…` : `The ${dept.name} is moving in…`}</p>
        ) : dept ? (
          <StudioCanvas key={dept.id} dept={dept} />
        ) : (
          <p className="dpt-empty">Loading…</p>
        )}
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
        {view.kind === "build" ? (
          <>
            <span><kbd className="hub-kbd">←</kbd><kbd className="hub-kbd">→</kbd> kind</span>
            <span><kbd className="hub-kbd">↑</kbd><kbd className="hub-kbd">↓</kbd> tower</span>
            <span><kbd className="hub-kbd">↵</kbd> move in</span>
          </>
        ) : (
          <>
            <span><kbd className="hub-kbd">←</kbd><kbd className="hub-kbd">→</kbd><kbd className="hub-kbd">↑</kbd><kbd className="hub-kbd">↓</kbd> choose</span>
            <span><kbd className="hub-kbd">A</kbd> approve</span>
            <span><kbd className="hub-kbd">C</kbd> comment</span>
            <span><kbd className="hub-kbd">R</kbd> redo</span>
            <span><kbd className="hub-kbd">[</kbd><kbd className="hub-kbd">]</kbd> versions</span>
            <span><kbd className="hub-kbd">↵</kbd> compare</span>
            <span><kbd className="hub-kbd">N</kbd> new job</span>
          </>
        )}
        <span><kbd className="hub-kbd">B</kbd> close</span>
      </footer>
    </section>
  );
}
