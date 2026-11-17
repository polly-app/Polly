// Which Buildings view is open over the tablet, which plot the player stands at, and what the
// keyboard does. The tablet owns the window's key listener (`hub/Hub.tsx`) and asks
// `departmentKey` first. No listener of its own.
//
//   B            open the departments from anywhere (a department's canvas, or New department)
//   E            at a tower's door outdoors: move a department in, go into the one inside (or open
//                its canvas when its tower cannot be walked into)
//   Esc          leave a view (close an open picture first)
// The canvas and the catalog register their own keys while mounted (`setViewKeys`).

import { useSyncExternalStore } from "react";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { selectedNeed } from "../hub/actions";
import { departmentStore } from "./departmentStore";
import { waitingCount } from "./departmentState";
import { REVIEW_ASK } from "./types";
import { towerBuildingAt } from "./interior/towerBuilding";
import { towerVisit } from "../interior/towerVisit";

export type DeptView = { kind: "build"; plotId: string | null } | { kind: "studio"; deptId: string };

type State = {
  view: DeptView | null;
  /** A department's canvas full screen over the 3D (from its wall screen), or null. */
  fullScreen: string | null;
  /** The plot the player stands at outdoors (within reach), or null. */
  nearPlot: string | null;
  /** The department whose wall screen the player stands at (indoors), or null. */
  nearScreen: string | null;
};

let state: State = { view: null, fullScreen: null, nearPlot: null, nearScreen: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  const next = { ...state, ...patch };
  if ((Object.keys(next) as (keyof State)[]).every((k) => next[k] === state[k])) return;
  state = next;
  listeners.forEach((l) => l());
};

/** The keys of the view on screen: return true when the key was taken. */
type ViewKeys = (e: KeyboardEvent, editable: boolean) => boolean;
let viewKeys: ViewKeys | null = null;

/** The view B opens: the building with the most waiting for the user, else the first, else Build. */
export function homeView(): DeptView {
  const { data } = departmentStore.get();
  const depts = Object.values(data.departments).filter((d) => d.status === "ready");
  if (!depts.length) return { kind: "build", plotId: null };
  const best = [...depts].sort((a, b) => waitingCount(data, b.id) - waitingCount(data, a.id) || a.createdAt - b.createdAt)[0];
  return { kind: "studio", deptId: best.id };
}

/** What E at a plot opens: its building's canvas, or Build on it. */
export function plotView(plotId: string): DeptView {
  const dept = Object.values(departmentStore.get().data.departments).find((d) => d.plotId === plotId);
  return dept ? { kind: "studio", deptId: dept.id } : { kind: "build", plotId };
}

export const deptUi = {
  get: (): State => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  /** Opens a view over the tablet (and the tablet, when it is closed). */
  open(view: DeptView) {
    if (!hubUi.get().open) hubUi.open();
    set({ view });
  },
  close() {
    set({ view: null });
  },
  setNearPlot(nearPlot: string | null) {
    set({ nearPlot });
  },
  setNearScreen(nearScreen: string | null) {
    set({ nearScreen });
  },
  /** Opens a department's canvas full screen over the 3D (the tablet stays closed). */
  openFullScreen(deptId: string) {
    if (hubUi.get().open) hubUi.close();
    set({ fullScreen: deptId });
  },
  closeFullScreen() {
    set({ fullScreen: null });
  },
  setViewKeys(keys: ViewKeys | null) {
    viewKeys = keys;
  },
};

const take = (e: KeyboardEvent) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

/** True when the key was the Buildings layer's: the tablet then leaves it alone. */
export function departmentKey(e: KeyboardEvent, editable: boolean): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const hub = hubUi.get();
  // Full screen: every key is the canvas's (or closes it); the world hears none.
  if (state.fullScreen) {
    if (viewKeys?.(e, editable)) {
      take(e);
      return true;
    }
    if (e.code === "Escape" && !e.repeat) {
      take(e);
      deptUi.closeFullScreen();
      return true;
    }
    if (!editable) take(e);
    else e.stopImmediatePropagation();
    return !editable;
  }
  if (state.view && hub.open) {
    if (viewKeys?.(e, editable)) {
      take(e);
      return true;
    }
    if ((e.code === "Escape" || (e.code === "KeyB" && !editable)) && !e.repeat) {
      take(e);
      deptUi.close();
      return true;
    }
    return false;
  }
  if (editable) return false;
  // Needs you: Enter on a review's "Open the canvas" opens it.
  if (hub.open && hub.tab === "needs" && (e.code === "Enter" || e.code === "NumpadEnter")) {
    const need = selectedNeed(hubStore.get().data.approvals, hub.needsIndex);
    const option = need?.options[hub.optionIndex];
    if (need?.id.startsWith(REVIEW_ASK) && option?.id === "open") {
      const ask = need.id.slice(REVIEW_ASK.length);
      const job = departmentStore.get().data.jobs[ask];
      take(e);
      if (!e.repeat && job) deptUi.open({ kind: "studio", deptId: job.departmentId });
      return true;
    }
  }
  if (e.code === "KeyB" && !e.repeat) {
    take(e);
    deptUi.open(homeView());
    return true;
  }
  if (e.code === "KeyF" && !hub.open && state.nearScreen && !e.repeat) {
    take(e);
    deptUi.openFullScreen(state.nearScreen);
    return true;
  }
  if (e.code === "KeyE" && !hub.open && state.nearPlot && !e.repeat) {
    take(e);
    // A department that can be walked into: E goes in (its canvas is on B and on its wall screens).
    const building = towerBuildingAt(departmentStore.get().data, state.nearPlot);
    if (building) void towerVisit.enter(building);
    else deptUi.open(plotView(state.nearPlot));
    return true;
  }
  return false;
}

export const useDeptUi = (): State => useSyncExternalStore(deptUi.subscribe, deptUi.get);

// Dev only: lets the console open views and read the store (like `__map`, `__explore`).
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __departments?: unknown }).__departments = { deptUi, departmentStore };
