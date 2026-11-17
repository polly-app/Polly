// How the page talks to the connected-apps backend: plain HTTP, plus the shared `/ws` stream
// while one of the apps views is on screen. Only the backend talks to Composio.

import { api, type BackendInfo, openSocket } from "../agents/backend";
import type { App, AppAsk, AppsSettings, Grant, Level, OnceUse, Scope, Subject, TeamLite } from "./types";

export type GrantList = { grants: Grant[]; once: OnceUse[] };

export interface AppsApi {
  apps(): Promise<App[]>;
  settings(): Promise<AppsSettings>;
  /** `""` forgets the saved key. The key is never sent back. */
  saveKey(apiKey: string): Promise<AppsSettings>;
  asks(): Promise<AppAsk[]>;
  link(slug: string): Promise<App>;
  cancelLink(slug: string): Promise<App>;
  unlink(slug: string): Promise<App>;
  grants(): Promise<GrantList>;
  addGrant(subject: Subject, app: string, level: Level, scope: Scope): Promise<Grant>;
  /** Removes a grant or an unused "once". Takes effect on the agent's very next call. */
  removeGrant(id: string): Promise<void>;
  teams(): Promise<TeamLite[]>;
  /** Every `/ws` event until the returned function is called. `onOpen` runs on each (re)connection. */
  subscribe(onEvent: (event: { type: string }) => void, onOpen: () => void, onClose: () => void): () => void;
}

const enc = encodeURIComponent;

export function createAppsApi(info: BackendInfo): AppsApi {
  const call = <T>(method: string, path: string, body?: unknown) => api<T>(info, method, path, body);
  return {
    apps: () => call<App[]>("GET", "/apps"),
    settings: () => call<AppsSettings>("GET", "/apps/settings"),
    saveKey: (apiKey) => call<AppsSettings>("PUT", "/apps/settings", { apiKey }),
    asks: () => call<AppAsk[]>("GET", "/apps/asks"),
    link: (slug) => call<App>("POST", `/apps/${enc(slug)}/link`),
    cancelLink: (slug) => call<App>("POST", `/apps/${enc(slug)}/cancel-link`),
    unlink: (slug) => call<App>("POST", `/apps/${enc(slug)}/unlink`),
    grants: () => call<GrantList>("GET", "/grants"),
    addGrant: (subject, app, level, scope) => call<Grant>("POST", "/grants", { subject, app, level, scope }),
    removeGrant: async (id) => void (await call("DELETE", `/grants/${enc(id)}`)),
    teams: async () => (await call<TeamLite[]>("GET", "/teams")).map((t) => ({ id: t.id, name: t.name })),
    subscribe(onEvent, onOpen, onClose) {
      const socket = openSocket(info, { onEvent, onOpen, onClose });
      return () => socket.close();
    },
  };
}
