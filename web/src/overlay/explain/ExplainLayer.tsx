import { useSyncExternalStore, type ReactNode } from "react";
import "./explain.css";
import { LessonWindow } from "./LessonWindow";
import type { ExplainStore } from "./store";

/** Nothing is mounted while no lesson is open, so no frame and no GL context exist. */
export function ExplainLayer({ store, copy }: { store: ExplainStore; copy(text: string): void }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  return view.open ? <LessonWindow store={store} copy={copy} /> : null;
}
