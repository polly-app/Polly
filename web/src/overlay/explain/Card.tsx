import { lazy, Suspense, useRef, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import "./explain.css";
import { Infographic } from "./Infographic";
import { visible } from "./builder";
import type { ControlLine } from "./guards";
import type { ExplainStore } from "./store";

// Three.js loads only when a 3D card opens. A closed explainer, and a 2D one, never load it.
const Scene3D = lazy(() => import("./Scene3D"));

function Control({ c, store, value }: { c: ControlLine; store: ExplainStore; value: unknown }) {
  return (
    <label className="cp-ex-control">
      <span>{c.label}</span>
      {c.type === "slider" && <input type="range" tabIndex={-1} min={c.min} max={c.max} step={(c.max - c.min) / 100} value={Number(value)} onChange={(e) => store.control(c, Number(e.target.value))} />}
      {c.type === "toggle" && <button type="button" tabIndex={-1} className="pf-btn-soft" aria-pressed={value === true} onClick={() => store.control(c, value !== true)}>{value === true ? "On" : "Off"}</button>}
      {c.type === "choice" && (
        <span className="cp-ex-choices">
          {c.options.map((o, i) => (
            <button key={i} type="button" tabIndex={-1} className="pf-btn-soft" aria-pressed={value === o.value} onClick={() => store.control(c, o.value)}>{o.label}</button>
          ))}
        </span>
      )}
    </label>
  );
}

/** The card: a white sticker over the screen. Drag the header, Esc or × closes. It never asks for focus. */
export function Card({ store }: { store: ExplainStore }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const scene = view.card?.builder.scene;

  const onDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    drag.current = { px: e.clientX, py: e.clientY, x: view.at.x, y: view.at.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    store.setDragging(true);
  };
  const onMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (d) store.moveTo(d.x + e.clientX - d.px, d.y + e.clientY - d.py);
  };
  const onUp = () => {
    drag.current = null;
    store.setDragging(false);
  };

  const max = scene?.maxStep ?? 0;
  const say = scene?.says.get(view.shown) ?? "";
  const has3d = !!scene && scene.kind === "3d" && scene.parts.length > 0;
  return (
    <div className="cp-ex-card" data-hit style={{ translate: `${view.at.x}px ${view.at.y}px` }} role="dialog" aria-label={scene?.title ?? "Explainer"}>
      <header className="cp-ex-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <h2>{scene?.title ?? "Explainer"}</h2>
        {max > 1 && <span className="cp-ex-step">Step {Math.min(view.shown, max)} of {max}</span>}
        <button type="button" tabIndex={-1} className="cp-ex-close" aria-label="Close" onClick={() => store.close()}>×</button>
      </header>
      {scene && (
        <div className="cp-ex-body">
          {has3d && <Suspense fallback={<div className="cp-ex-stage" />}><Scene3D store={store} /></Suspense>}
          <Infographic cards={scene.cards} arrows={scene.arrows} shown={view.shown} />
          {view.selected && <div className="cp-ex-chip">{scene.labels.find((l) => l.part === view.selected)?.text ?? view.selected}</div>}
          {say && <p className="cp-ex-say">{say}</p>}
          {scene.controls.length > 0 && (
            <div className="cp-ex-controls">{scene.controls.filter((c) => c.bind.parts.some((id) => scene.parts.some((p) => p.id === id && visible(p, view.shown)))).map((c) => <Control key={c.id} c={c} store={store} value={view.values.get(c.id) ?? c.value} />)}</div>
          )}
        </div>
      )}
      <footer className="cp-ex-foot">
        <span className="cp-ex-status">{view.building ? "Building" : view.note}</span>
        {!view.building && !!scene && max > 1 && (
          <span className="cp-ex-nav">
            <button type="button" tabIndex={-1} className="pf-btn-soft" disabled={view.shown <= 1} onClick={() => store.goStep(view.shown - 1)}>Back</button>
            <button type="button" tabIndex={-1} className="pf-btn-soft" disabled={view.shown >= max} onClick={() => store.goStep(view.shown + 1)}>Next</button>
          </span>
        )}
        {view.building && view.note && <span className="cp-ex-status">{view.note}</span>}
      </footer>
    </div>
  );
}
