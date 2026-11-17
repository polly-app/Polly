// Starts the team feature in the page: the real backend when one answers, else the demo that
// lives in the page (a plain browser, or the app before its backend is up). The backend's
// address comes from the same place the agent store gets it (agents/backend.ts). While on the
// demo it keeps looking, and switches once the backend answers. Safe to call twice.

import { isNative } from "../../shared/bridge";
import { type BackendInfo, discoverBackend } from "../agents/backend";
import { HttpTeamsApi, type TeamsApi } from "./api";
import { createFakeTeams } from "./fake/fakeTeams";
import { teamsStore } from "./teamsStore";

let current: TeamsApi | null = null;
let stopCurrent: (() => void) | null = null;
let starting: Promise<TeamsApi> | null = null;

/** The api in use, once `connectTeams` has resolved. */
export const teamsApi = (): TeamsApi | null => current;

function use(api: TeamsApi): TeamsApi {
  stopCurrent?.();
  if (current) teamsStore.reset();
  current = api;
  const reload = () => {
    void Promise.all([api.snapshot(), api.agents()]).then(
      ([snap, agents]) => {
        if (current !== api) return;
        teamsStore.load(snap, api.kind);
        teamsStore.setAgents(agents);
      },
      (e) => console.warn("[teams] could not load the teams", e),
    );
  };
  // Events first, then the snapshot on every (re)connection, so nothing in between is missed.
  stopCurrent = api.subscribe((event) => current === api && teamsStore.apply(event), reload);
  return api;
}

function start(): Promise<TeamsApi> {
  return new Promise((resolve) => {
    let address: BackendInfo | null = null;
    let trying = false;
    const tryBackend = async () => {
      if (!address || trying || current?.kind === "backend") return;
      trying = true;
      const http = new HttpTeamsApi(address);
      try {
        await http.probe();
        resolve(use(http));
      } catch {
        // Not up (yet): the demo stays.
      } finally {
        trying = false;
      }
    };
    const demo = () => {
      if (current) return;
      console.info("[teams] no team backend reachable; using the in-page demo");
      resolve(use(createFakeTeams()));
      const timer = setInterval(() => (current?.kind === "backend" ? clearInterval(timer) : void tryBackend()), 3000);
    };
    discoverBackend((info) => {
      address = info;
      void tryBackend();
    });
    // The app answers a moment after the page loads; a browser with no address has none coming.
    if (!address && !isNative()) demo();
    else setTimeout(demo, 2000);
  });
}

export function connectTeams(): Promise<TeamsApi> {
  starting ??= start();
  return starting;
}
