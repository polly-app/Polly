// The DOM half of the perf tools, mounted next to the canvas: the ⌃⌥⌘P chord, and the overlay while
// it is enabled or a run is active. The in-canvas half is PerfProbe.
import { useEffect } from "react";
import { isPerfChord, togglePerf } from "./enabled";
import { PerfOverlay } from "./PerfOverlay";
import { refreshEnabled, usePerfActive } from "./state";

export function PerfRoot() {
  const active = usePerfActive();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPerfChord(e)) return;
      e.preventDefault();
      togglePerf();
      refreshEnabled();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return active ? <PerfOverlay /> : null;
}
