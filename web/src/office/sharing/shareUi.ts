// A share link the Mac app was asked to open (`polly://agent/<id>`, bridge message `share.open`),
// waiting for the Marketplace's "Add from link" to take it. Opening one shows the tablet on the
// Marketplace.

import { useSyncExternalStore } from "react";
import { subscribe as onBridge } from "../../shared/bridge";
import { hubUi } from "../hub/hubUi";
import { shareIdOf } from "./types";

let pending: string | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const shareUi = {
  pending: (): string | null => pending,
  /** Opens "Add from link" with this link. */
  open(link: string) {
    if (!shareIdOf(link)) return;
    pending = link.trim();
    changed();
    hubUi.open("market");
  },
  /** The sheet took the link. */
  take(): string | null {
    const link = pending;
    if (link !== null) {
      pending = null;
      changed();
    }
    return link;
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

onBridge((msg) => {
  if (msg.type === "share.open" && typeof msg.link === "string") shareUi.open(msg.link);
});

export const usePendingShare = (): string | null => useSyncExternalStore(shareUi.subscribe, shareUi.pending, shareUi.pending);
