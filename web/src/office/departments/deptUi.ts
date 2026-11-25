// Which Buildings view is open over the tablet, which plot the player stands at, and what the
// keyboard does. The tablet owns the window's key listener (`hub/Hub.tsx`) and asks
// `departmentKey` first. No listener of its own.
//
//   B            open the departments from anywhere (a department's canvas, or New department)
//   E            at a tower's door outdoors: open the department inside a tower that can't be
//                walked into (a walk-in studio has no E: it's entered through its doorway, as the
//                HQ is; a free tower has none either)
//   Esc          leave a view (close an open picture first)
// The canvas and the catalog register their own keys while mounted (`setViewKeys`).

import { isRiding } from "../explore/ride/rideController";
import { useSyncExternalStore } from "react";
import { hubStore } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { selectedNeed } from "../hub/actions";
import { departmentStore } from "./departmentStore";
import { waitingCount } from "./departmentState";
import { shownDesign } from "./interior/designScreen";
import { shownMedia } from "./interior/mediaScreen";
import { REVIEW_ASK, type WorkGroup } from "./types";

/** A studio view's tabs: every job, or one kind of work's editor. */
export type StudioTab = "all" | WorkGroup;

export type DeptView = { kind: "build"; plotId: string | null } | { kind: "studio"; deptId: string };

type State = {
  view: DeptView | null;
  /** A department's canvas full screen over the 3D (from its wall screen), or null. */
  fullScreen: string | null;
  /** The plot the player stands at outdoors (within reach), or null. */
  nearPlot: string | null;
  /** The department whose wall screen the player stands at (indoors), or null. */
  nearScreen: string | null;
  /** Which of its wall screens (the group it shows), when `nearScreen` is set. */
  nearGroup: WorkGroup | null;
  /** The team whose floor that wall is on (its screens show the team's work), or null. */
  nearTeam: string | null;
  /** The team whose work the full screen shows, or null for the whole studio. */
  fullTeam: string | null;
  /** The tab a studio view shows (full screen and in the tablet). */
  tab: StudioTab;
  /** A design file open in the design editor (full screen over everything), or null. */
  design: OpenDesign | null;
  /** The Media Studio piece open in its editor (its result's group key), inside the studio view on
   * screen (full screen or the tablet); null shows the studio's dashboard. */
  work: string | null;
};

/**
 * Which design is open, and where the editor goes back to when it closes: the tablet's or the full
 * screen's designs it was picked in, the world, or (opened from the UI Studio's wall screen) that
 * floor's designs full screen, the team's on a team's floor (`teamId`).
 */
export type OpenDesign = { deptId: string; itemId: string; from: "tablet" | "full" | "world" | "screen"; teamId?: string | null };

let state: State = { view: null, fullScreen: null, nearPlot: null, nearScreen: null, nearGroup: null, nearTeam: null, fullTeam: null, tab: "all", design: null, work: null };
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
/** The studio's tab keys (1 to 5), asked before the view's own. */
let tabKeys: ViewKeys | null = null;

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
    set({ view, work: null });
  },
  close() {
    set({ view: null, work: null });
  },
  setNearPlot(nearPlot: string | null) {
    set({ nearPlot });
  },
  setNearScreen(nearScreen: string | null, nearGroup: WorkGroup | null = null, nearTeam: string | null = null) {
    set({ nearScreen, nearGroup: nearScreen ? nearGroup : null, nearTeam: nearScreen ? nearTeam : null });
  },
  /**
   * Opens a department full screen over the 3D (the tablet stays closed), on a tab when given; with
   * `teamId`, only that team's work (its floor's). `work` opens one Media Studio piece straight in
   * its editor (Back then goes to the studio's dashboard).
   */
  openFullScreen(deptId: string, tab?: StudioTab, teamId: string | null = null, work: string | null = null) {
    if (hubUi.get().open) hubUi.close();
    set({ fullScreen: deptId, fullTeam: teamId, work, ...(tab ? { tab } : {}) });
  },
  /** Opens a Media Studio piece in its editor in the view on screen, or (null) goes back to the dashboard. */
  openWork(work: string | null) {
    set({ work });
  },
  setTab(tab: StudioTab) {
    set({ tab });
  },
  setTabKeys(keys: ViewKeys | null) {
    tabKeys = keys;
  },
  closeFullScreen() {
    set({ fullScreen: null, fullTeam: null, work: null });
  },
  setViewKeys(keys: ViewKeys | null) {
    viewKeys = keys;
  },
  /** Opens a design in the editor, over the tablet or the full screen it was picked in. */
  openDesign(deptId: string, itemId: string) {
    const from: OpenDesign["from"] = state.design ? state.design.from : hubUi.get().open ? "tablet" : state.fullScreen ? "full" : "world";
    if (hubUi.get().open) hubUi.close();
    set({ design: { deptId, itemId, from, teamId: state.design?.teamId ?? null } });
  },
  /** Opens the design a UI Studio wall screen shows; the editor goes back to that floor's designs. */
  openDesignFromScreen(deptId: string, itemId: string, teamId: string | null = null) {
    if (hubUi.get().open) hubUi.close();
    set({ design: { deptId, itemId, from: "screen", teamId } });
  },
  /** Closes the editor and goes back to the designs it was opened from. */
  closeDesign() {
    const was = state.design;
    if (!was) return;
    // In one change, so the world never sees a moment with nothing open (it would take the mouse).
    if (was.from === "screen") return set({ design: null, fullScreen: was.deptId, fullTeam: was.teamId ?? null, tab: "designs" });
    set({ design: null });
    if (was.from === "tablet") {
      hubUi.open();
      set({ view: { kind: "studio", deptId: was.deptId }, tab: "designs" });
    }
  },
};

const take = (e: KeyboardEvent) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

/** True when the key was the Buildings layer's: the tablet then leaves it alone. */
/**
 * While a design is open the editor owns every key, modifiers included; the tablet asks this before
 * anything else. Keys aimed inside the editor go on to it (it stops them at its root, so the world
 * never hears them); keys aimed elsewhere are dropped and the editor takes the focus back.
 */
export function designKey(e: KeyboardEvent): boolean {
  if (!state.design) return false;
  const host = document.querySelector<HTMLElement>(".dsn-host");
  const editor = host?.querySelector<HTMLElement>(".de-root") ?? null;
  const inside = !!editor && e.target instanceof Node && editor.contains(e.target);
  if (!inside) {
    // Aimed at the host or elsewhere: dropped, and the editor takes the focus for the next key.
    take(e);
    (editor ?? host)?.focus({ preventScroll: true });
  }
  return true;
}

export function departmentKey(e: KeyboardEvent, editable: boolean): boolean {
  if (designKey(e)) return true;
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  const hub = hubUi.get();
  // Full screen: every key is the canvas's (or closes it); the world hears none.
  if (state.fullScreen) {
    if (tabKeys?.(e, editable) || viewKeys?.(e, editable)) {
      take(e);
      return true;
    }
    if (e.code === "Escape" && !e.repeat) {
      take(e);
      deptUi.closeFullScreen();
      return true;
    }
    // In a text box the key must reach the box (this listener runs first, in the capture phase,
    // so stopping it here would stop it everywhere); the world's own listeners skip text boxes.
    if (editable) return true;
    take(e);
    return true;
  }
  if (state.view && hub.open) {
    if (tabKeys?.(e, editable) || viewKeys?.(e, editable)) {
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
    // A screen opens what it shows straight in its editor: the Designs screen its canvas, the Video
    // and Posters screens their piece. With nothing shown yet, the studio's dashboard.
    const data = departmentStore.get().data;
    const group = state.nearGroup;
    if (group === "designs") {
      const shown = shownDesign(data, state.nearScreen, state.nearTeam);
      if (shown) deptUi.openDesignFromScreen(state.nearScreen, shown.id, state.nearTeam);
      else deptUi.openFullScreen(state.nearScreen, "designs", state.nearTeam);
    } else {
      const shown = group ? shownMedia(data, state.nearScreen, group, state.nearTeam) : null;
      deptUi.openFullScreen(state.nearScreen, "all", state.nearTeam, shown ? shown.group || shown.id : null);
    }
    return true;
  }
  if (e.code === "KeyE" && !hub.open && state.nearPlot && !e.repeat && !isRiding()) {
    take(e);
    // A taken tower opens its department (a walk-in one is walked into through its doorway).
    deptUi.open(plotView(state.nearPlot));
    return true;
  }
  return false;
}

export const useDeptUi = (): State => useSyncExternalStore(deptUi.subscribe, deptUi.get);

// Dev only: lets the console open views and read the store (like `__map`, `__explore`).
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __departments?: unknown }).__departments = { deptUi, departmentStore };
