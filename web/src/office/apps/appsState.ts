// What the tablet knows about connected apps, and how `/ws` events change it. Pure: no React,
// no network, no bridge.

import type { App, AppAsk, AppsEvent, AppsSettings, Grant, OnceUse, Subject, TeamLite } from "./types";

export type AppsData = {
  settings: AppsSettings | null;
  apps: App[];
  grants: Grant[];
  once: OnceUse[];
  /** App asks by approval id. */
  asks: Record<string, AppAsk>;
  teams: TeamLite[];
};

export const EMPTY_APPS: AppsData = { settings: null, apps: [], grants: [], once: [], asks: {}, teams: [] };

const sameSubject = (a: Subject, b: Subject) => a.kind === b.kind && a.id === b.id;

/** How one `/ws` event changes the data. Pure. */
export function reduce(data: AppsData, e: AppsEvent): AppsData {
  switch (e.type) {
    case "app.state": {
      const known = data.apps.some((a) => a.slug === e.app.slug);
      return { ...data, apps: known ? data.apps.map((a) => (a.slug === e.app.slug ? e.app : a)) : [...data.apps, e.app] };
    }
    case "app.ask":
      return { ...data, asks: { ...data.asks, [e.ask.id]: e.ask } };
    case "approval.resolved": {
      if (!(e.id in data.asks)) return data;
      const { [e.id]: _gone, ...asks } = data.asks;
      return { ...data, asks };
    }
    case "grant.added": {
      // One grant per subject and app: a new one takes the old one's place.
      const rest = data.grants.filter((g) => g.id !== e.grant.id && !(sameSubject(g.subject, e.grant.subject) && g.app === e.grant.app));
      return { ...data, grants: [...rest, e.grant] };
    }
    case "grant.removed":
      return data.grants.some((g) => g.id === e.id) ? { ...data, grants: data.grants.filter((g) => g.id !== e.id) } : data;
    case "grant.once": {
      const rest = data.once.filter((o) => o.id !== e.once.id);
      return { ...data, once: [...rest, e.once] };
    }
    default:
      return data;
  }
}

/** One raw `/ws` message as an event these screens read, or null. */
export function readAppsEvent(raw: { type: string; [key: string]: unknown }): AppsEvent | null {
  switch (raw.type) {
    case "app.state":
    case "app.ask":
    case "grant.added":
    case "grant.once":
      return raw as unknown as AppsEvent;
    case "grant.removed":
      return typeof raw.id === "string" ? { type: "grant.removed", id: raw.id } : null;
    case "approval.resolved": {
      const id = typeof raw.approvalId === "string" ? raw.approvalId : raw.id;
      return typeof id === "string" ? { type: "approval.resolved", id } : null;
    }
    default:
      return null;
  }
}
