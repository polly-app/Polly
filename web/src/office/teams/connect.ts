// Starts the team feature in the page: the real backend when one answers, else the fake that
// lives in the page (a plain browser, or the app before its backend is up). Safe to call twice.

import { HttpTeamsApi, type TeamsApi } from "./api";
import { createFakeTeams } from "./fake/fakeTeams";
import { teamsStore } from "./teamsStore";

let current: TeamsApi | null = null;
let starting: Promise<TeamsApi> | null = null;

/** The api in use, once `connectTeams` has resolved. */
export const teamsApi = (): TeamsApi | null => current;

async function start(): Promise<TeamsApi> {
  const http = new HttpTeamsApi();
  let api: TeamsApi;
  try {
    await http.probe();
    api = http;
  } catch {
    console.info("[teams] no team backend reachable; using the in-page demo");
    api = createFakeTeams();
  }
  const reload = () => {
    void Promise.all([api.snapshot(), api.agents()]).then(
      ([snap, agents]) => {
        teamsStore.load(snap, api.kind);
        teamsStore.setAgents(agents);
      },
      (e) => console.warn("[teams] could not load the teams", e),
    );
  };
  // Events first, then the snapshot on every (re)connection, so nothing in between is missed.
  api.subscribe((event) => teamsStore.apply(event), reload);
  current = api;
  return api;
}

export function connectTeams(): Promise<TeamsApi> {
  starting ??= start();
  return starting;
}
