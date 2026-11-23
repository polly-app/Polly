// The one registry of overlay features. Every `./<folder>/register.ts` is loaded here with a glob,
// so adding a feature adds a file in its own folder and no line in this one. A `register.ts`
// default-exports a `Feature`. Nothing else in this file changes per feature.

import type { ComponentType } from "react";
import type { BridgeMessage } from "../shared/bridge";
import type { NotchEvent } from "./notch/reducer";

/** What the page gives a feature when it starts. */
export type FeatureContext = {
  /** Feed the notch's state (a Live event, a step line). */
  dispatch(event: NotchEvent): void;
  /** Page to app. */
  send(msg: BridgeMessage): void;
  /** App to page. Returns the unsubscribe. */
  subscribe(listener: (msg: BridgeMessage) => void): () => void;
};

export type Feature = {
  id: string;
  /** Called once when the overlay mounts. Return a cleanup. */
  start?(ctx: FeatureContext): void | (() => void);
  /** Drawn inside the overlay root. Mark each clickable part `data-hit` so it gets a hit rect. */
  View?: ComponentType;
};

type Module = { default?: Feature };

/** Picks the features out of loaded modules, in path order. A module with no default is skipped. */
export function collectFeatures(modules: Record<string, unknown>): Feature[] {
  return Object.keys(modules)
    .sort()
    .map((path) => (modules[path] as Module).default)
    .filter((f): f is Feature => Boolean(f && typeof f.id === "string"));
}

export const features: Feature[] = collectFeatures(
  import.meta.glob("./*/register.ts", { eager: true }) as Record<string, unknown>,
);
