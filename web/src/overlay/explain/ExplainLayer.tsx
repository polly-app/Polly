import { useSyncExternalStore, type ReactNode } from "react";
import "./explain.css";
import { Card } from "./Card";
import type { ExplainStore } from "./store";

/** Nothing is mounted while no card is open, so nothing renders and no GL context exists. */
export function ExplainLayer({ store }: { store: ExplainStore }): ReactNode {
  const view = useSyncExternalStore(store.subscribe, store.get, store.get);
  return view.open ? <Card store={store} /> : null;
}
