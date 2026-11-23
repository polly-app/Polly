// Starts a benchmark run wired to the real scene: the player, the input, the interior store.
import type { WebGLRenderer } from "three";
import { playerControl } from "../explore/Explorer";
import { exploreInput } from "../explore/input";
import { modeStore } from "../explore/mode";
import { surfaceHeight } from "../explore/walkable";
import { amenityStore } from "../interior/amenityStore";
import { localToWorld, localYawToWorld } from "../interior/hqFrame";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { entryLevels } from "../interior/tabletEntries";
import { themeStore } from "../interior/themeStore";
import { BenchmarkRun } from "./benchmarkRun";
import { departmentStore } from "../departments/departmentStore";
import { towerBuildingAt } from "../departments/interior/towerBuilding";
import { plotById } from "../departments/plots";
import { towerVisit } from "../interior/towerVisit";
import { displayRate, frameBudget } from "./frameStats";
import { notifyPerf, perfState } from "./state";

const surface = (): "release" | "dev" | "browser" => {
  if (location.protocol === "polly:") return "release";
  const native = (window as { webkit?: { messageHandlers?: { polly?: unknown } } }).webkit?.messageHandlers?.polly;
  return import.meta.env.DEV || native ? "dev" : "browser";
};

/** The floors the lift serves, the lobby excluded, as the tablet lists them now. */
export function activeFloors(): number[] {
  return entryLevels(interiorStore.get().floors, amenityStore.get(), 0).filter((l) => l !== 0);
}

/** Starts a run, or explains why it can't (returns false). */
export function startBenchmark(seed: number, gl: WebGLRenderer): boolean {
  if (perfState.run) return false;
  if (interiorSession.active) {
    perfState.message = "Start the benchmark from outdoors (leave the HQ first).";
    notifyPerf();
    return false;
  }
  if (modeStore.availability() !== "ready") {
    perfState.message = "Explore mode is not ready yet.";
    notifyPerf();
    return false;
  }
  // A department's tower instead of the HQ: E at its door, then one ride per floor of the tower.
  const plot = perfState.tower ? plotById(perfState.tower) : undefined;
  const tower = plot ? towerBuildingAt(departmentStore.get().data, plot.id) : null;
  if (perfState.tower && !tower) {
    perfState.message = "That tower has no department you can walk into.";
    notifyPerf();
    return false;
  }
  modeStore.set("explore");
  perfState.message = "";
  perfState.result = null;
  const floors = tower ? Array.from({ length: tower.maxLevel }, (_, i) => i + 1) : activeFloors();
  const enter =
    tower && plot
      ? () => {
          playerControl.place = { x: plot.door.x, z: plot.door.z, yaw: plot.ry + Math.PI };
          // A frame later, so the move lands before the visit checks where the player is.
          requestAnimationFrame(() => void towerVisit.enter(tower));
        }
      : undefined;
  perfState.run = new BenchmarkRun(seed, floors, {
    player: playerControl,
    input: exploreInput,
    interior: {
      active: () => interiorSession.active,
      level: () => interiorStore.get().level,
      riding: () => interiorStore.get().ride !== null,
      startRide: (l) => interiorStore.startRide(l),
    },
    keys: window as unknown as ConstructorParameters<typeof BenchmarkRun>[2]["keys"],
    frame: { localToWorld, localYawToWorld, ground: (x, z) => surfaceHeight(x, z) },
    enter,
    header: () => {
      const ft = perfState.frames.values();
      const rate = perfState.refreshRate || displayRate(ft);
      const theme = themeStore.get();
      return {
        theme: theme === "halloween" ? "halloween" : "default",
        window: { width: gl.domElement.clientWidth, height: gl.domElement.clientHeight, dpr: gl.getPixelRatio() },
        displayRate: Math.round(rate * 10) / 10,
        frameBudget: frameBudget(rate),
        surface: surface(),
        ...(tower ? { building: tower.name } : {}),
      };
    },
    onEnd: (report, partial) => {
      perfState.run = null;
      perfState.result = { report, partial };
      notifyPerf();
    },
  });
  notifyPerf();
  return true;
}
