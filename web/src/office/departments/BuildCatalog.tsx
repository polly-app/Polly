// New department: the kinds of department, a free tower to move one into, and a confirm step
// that says what will start. Arrow keys move through the choices, Enter takes one.

import { useEffect, useMemo, useRef, useState } from "react";
import { playerControl } from "../explore/Explorer";
import { modeStore } from "../explore/mode";
import { hubUi } from "../hub/hubUi";
import { interiorSession } from "../interior/interiorStore";
import { mapUi } from "../map/mapUi";
import { appName } from "./appNames";
import { departmentStore, useDepartments } from "./departmentStore";
import { deptUi } from "./deptUi";
import { KindPicture } from "./KindPicture";
import { freeTowers, OFFERED_PLOTS, PLOTS, plotById } from "./plots";
import type { DepartmentKind } from "./types";

export function BuildCatalog({ plotId }: { plotId: string | null }) {
  const { data, busy, status } = useDepartments();
  const built = useMemo(() => Object.values(data.departments), [data.departments]);
  const free = useMemo(() => freeTowers(built), [built]);
  const builtKinds = new Set(built.map((d) => d.kindId));
  const [kindIndex, setKindIndex] = useState(0);
  const [plot, setPlot] = useState<string | null>(plotId && free.some((p) => p.id === plotId) ? plotId : (free[0]?.id ?? null));
  const [confirming, setConfirming] = useState(false);
  const kinds = data.kinds;
  const kind: DepartmentKind | undefined = kinds[kindIndex];
  const kindBuilt = kind ? builtKinds.has(kind.id) : false;
  const chosenPlot = plot ? plotById(plot) : undefined;
  const canBuild = !!kind && !kindBuilt && !!chosenPlot && status !== "offline";

  // The dust that goes with a new building: get its shader ready now, not at the moment.
  useEffect(() => mapUi.warmUp(), []);
  useEffect(() => {
    if (plot && !free.some((p) => p.id === plot)) setPlot(free[0]?.id ?? null);
  }, [free, plot]);

  const place = async () => {
    if (!kind || !plot || !canBuild) return;
    const dept = await departmentStore.place(kind.id, plot);
    if (dept) watchItRise(dept.name, plot);
  };

  const keys = useRef<(e: KeyboardEvent, editable: boolean) => boolean>(() => false);
  keys.current = (e, editable) => {
    if (editable) return false;
    if (confirming) {
      if (e.code === "Enter" || e.code === "NumpadEnter" || e.code === "KeyY") {
        if (!e.repeat) void place();
        return true;
      }
      if (e.code === "Escape" || e.code === "KeyN") {
        setConfirming(false);
        return true;
      }
      return false;
    }
    const plots = free.map((p) => p.id);
    switch (e.code) {
      case "ArrowLeft":
      case "ArrowRight":
        if (kinds.length) setKindIndex((kindIndex + (e.code === "ArrowRight" ? 1 : kinds.length - 1)) % kinds.length);
        return true;
      case "ArrowUp":
      case "ArrowDown": {
        if (!plots.length) return true;
        const at = plot ? plots.indexOf(plot) : -1;
        setPlot(plots[(at + (e.code === "ArrowDown" ? 1 : plots.length - 1) + plots.length) % plots.length]);
        return true;
      }
      case "Enter":
      case "NumpadEnter":
        if (canBuild && !e.repeat) setConfirming(true);
        return true;
      default:
        return false;
    }
  };
  useEffect(() => {
    deptUi.setViewKeys((e, editable) => keys.current(e, editable));
    return () => deptUi.setViewKeys(null);
  }, []);

  if (status === "connecting") return <p className="dpt-empty">Loading the catalog…</p>;
  if (status === "offline") return <p className="dpt-empty">Polly's backend is not running, so nothing can be built right now. It comes back by itself.</p>;
  if (status === "error") return <ErrorNote />;
  if (!kinds.length) return <p className="dpt-empty">There is nothing to build in this version of Polly.</p>;

  return (
    <div className="dpt-build">
      <div className="dpt-kinds" role="listbox" aria-label="Kinds of department">
        {kinds.map((k, i) => {
          const isBuilt = builtKinds.has(k.id);
          return (
            <button
              key={k.id}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === kindIndex}
              className="dpt-kind"
              data-accent={k.look.accent}
              data-built={isBuilt || undefined}
              onClick={() => {
                setKindIndex(i);
                setConfirming(false);
              }}
            >
              <KindPicture look={k.look.model} sign={k.look.sign} />
              <span className="dpt-kind-text">
                <b>{k.name}</b>
                <span>{k.summary}</span>
                {isBuilt && <em>Already in a tower</em>}
              </span>
            </button>
          );
        })}
        <div className="dpt-kind is-soon" aria-hidden>
          <span className="dpt-kind-text">
            <b>More departments later</b>
            <span>A video studio, a social desk and others will move into the same towers.</span>
          </span>
        </div>
      </div>

      {kind && (
        <section className="dpt-place" aria-label="Where and what">
          <div className="dpt-plots">
            <h3>Which tower</h3>
            <IslandPlots chosen={plot} onPick={(id) => setPlot(id)} />
            {free.length === 0 ? (
              <p className="dpt-notset">Every tower has a department in it. Move one out to make room.</p>
            ) : chosenPlot ? (
              <p className="dpt-chosen" aria-live="polite">
                <b>{chosenPlot.name.split(" · ")[0]}</b>
                <em>
                  {chosenPlot.name.split(" · ")[1]} · free · {free.length} of {OFFERED_PLOTS.length} towers free
                </em>
                <span className="dpt-quiet">
                  <kbd className="hub-kbd">↑</kbd>
                  <kbd className="hub-kbd">↓</kbd> or click the map for another
                </span>
              </p>
            ) : null}
          </div>
          <div className="dpt-starts">
            <h3>What it starts</h3>
            <ul>
              {kind.residents.map((r) => (
                <li key={r.name}>
                  <b>{r.name}</b>, {r.title.toLowerCase()}: joins your staff and works in the tower.
                </li>
              ))}
              {kind.allowedApps.length > 0 && (
                <li>
                  May use {kind.allowedApps.map((a) => `${appName(a.app)} to ${a.why}`).join(" and ")}, only if you have connected them. Sending and deleting still ask you.
                </li>
              )}
              <li>Files go in its own folder in Polly's data folder and stay there if you remove it.</li>
            </ul>
            <div className="dpt-go">
              {confirming ? (
                <div className="dpt-confirm" role="alertdialog" aria-label="Move it in?">
                  <p>
                    Move the {kind.name} into the {chosenPlot ? chosenPlot.name.split(" · ")[0].toLowerCase() : "tower"}? {kind.residents.map((r) => r.name).join(" and ")} start work right away. The tower gets its banners and sign.
                  </p>
                  <div className="dpt-actions">
                    <button type="button" className="pf-btn" disabled={!!busy.place} onClick={() => void place()}>
                      {busy.place ? "Moving in…" : "Move it in"} <kbd className="hub-kbd">↵</kbd>
                    </button>
                    <button type="button" className="dpt-link" onClick={() => setConfirming(false)}>
                      Not now <kbd className="hub-kbd">Esc</kbd>
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="pf-btn dpt-build-btn" disabled={!canBuild} onClick={() => setConfirming(true)}>
                  {kindBuilt ? `The ${kind.name} is already in a tower` : free.length === 0 ? "No free tower" : `Move the ${kind.name} in…`}
                  {canBuild && <kbd className="hub-kbd">↵</kbd>}
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Moving in is a moment: the tablet closes, the player stands in front of the tower (when outdoors
 * on foot), and its banners unfurl (`world/DepartmentTower.tsx` waits for the tablet).
 */
function watchItRise(name: string, plotId: string) {
  deptUi.close();
  hubUi.close();
  const p = plotById(plotId);
  if (p && modeStore.get() === "explore" && !interiorSession.active) {
    const fx = Math.sin(p.ry);
    const fz = Math.cos(p.ry);
    const away = p.lot.d / 2 + p.lot.front + 16;
    playerControl.place = { x: p.x + fx * away, z: p.z + fz * away, yaw: Math.atan2(-fx, -fz) };
  }
  mapUi.say(`The ${name} has moved in. Walk up to its door and press E to go in.`);
}

/** The island from above (north up, the HQ in the middle): the towers a department can take, the taken ones, and the rest dimmed. */
function IslandPlots({ chosen, onPick }: { chosen: string | null; onPick(id: string): void }) {
  const { data } = useDepartments();
  const taken = new Map(Object.values(data.departments).map((d) => [d.plotId, d.name]));
  return (
    <svg className="dpt-island" viewBox="-150 -150 300 300" role="img" aria-label="The towers on the island">
      <circle r="148" className="di-sea" />
      <circle r="150" className="di-ring" />
      <circle r="50" className="di-plaza" />
      <rect x="-15" y="-15" width="30" height="30" rx="5" className="di-hq" transform="rotate(70)" />
      <text y="4" className="di-label">HQ</text>
      {PLOTS.map((p) => (
        <g
          key={p.id}
          transform={`translate(${p.x} ${p.z})`}
          className="di-plot"
          data-chosen={p.id === chosen || undefined}
          data-taken={taken.has(p.id) || undefined}
          data-off={(!p.interior && !taken.has(p.id)) || undefined}
          onClick={() => !taken.has(p.id) && p.interior && onPick(p.id)}
        >
          <rect x="-16" y="-16" width="32" height="32" rx="6" transform={`rotate(${(-p.ry * 180) / Math.PI})`} />
          {taken.has(p.id) ? <path d="M-8 6v-8l8-7 8 7v8z" className="di-house" /> : p.interior ? <path d="M-7 0h14M0 -7v14" className="di-plus" /> : null}
        </g>
      ))}
    </svg>
  );
}

function ErrorNote() {
  const { error } = useDepartments();
  return (
    <div className="dpt-empty">
      <p>{error || "The buildings could not be read."}</p>
      <button type="button" className="pf-btn-soft" onClick={() => departmentStore.retry()}>
        Try again
      </button>
    </div>
  );
}
