// The page's copy of phone calls: the setup (never a key), every call, and the voices to pick
// from. Loaded from `/calls` and kept current by `call.updated` and `calls.setup` events. Nothing
// runs until something on the page shows a call or the setup (`start`).

import { useSyncExternalStore } from "react";
import { type BackendInfo, discoverBackend, openSocket, type Socket } from "../agents/backend";
import { sayWhy } from "../computers/computerApi";
import { onBackendConfig } from "../hub/connection";
import { type CallsApi, callsApi } from "./callsApi";
import type { Brief, Call, PhoneSetup, SetupUpdate, Voice } from "./types";

export type CallsState = {
  link: "connecting" | "backend" | "demo";
  setup: PhoneSetup | null;
  calls: Record<string, Call>;
  voices: Voice[] | null;
  /** Why the voices could not be listed, in words. */
  voicesError: string;
};

let state: CallsState = { link: "connecting", setup: null, calls: {}, voices: null, voicesError: "" };
const listeners = new Set<() => void>();
let using: CallsApi | null = null;
let socket: Socket | null = null;
let started = false;
let address = "";

function set(next: Partial<CallsState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function put(call: Call) {
  set({ calls: { ...state.calls, [call.id]: call } });
}

async function load(client: CallsApi) {
  try {
    const [setup, calls] = await Promise.all([client.setup(), client.list()]);
    if (using !== client) return;
    set({ link: "backend", setup, calls: Object.fromEntries(calls.map((c) => [c.id, c])) });
  } catch {
    // Not up yet: the socket calls this again when it opens.
  }
}

function connect(info: BackendInfo) {
  if (`${info.url} ${info.token}` === address) return;
  address = `${info.url} ${info.token}`;
  socket?.close();
  const client = (using = callsApi(info));
  socket = openSocket(info, {
    onOpen: () => void load(client),
    onClose: () => undefined,
    onEvent: (event) => {
      if (using !== client) return;
      const e = event as { type?: string; call?: Call; setup?: PhoneSetup };
      if (e.type === "call.updated" && e.call?.id) put(e.call);
      else if (e.type === "calls.setup" && e.setup) set({ setup: e.setup, link: "backend" });
    },
  });
}

/** Runs a call; resolves to an error sentence, or "" when it worked. */
async function attempt<T>(call: (client: CallsApi) => Promise<T>, then?: (value: T) => void): Promise<string> {
  if (!using) return "Polly's backend is not connected.";
  try {
    const value = await call(using);
    then?.(value);
    return "";
  } catch (error) {
    return sayWhy(error);
  }
}

const keepCall = (call: Call) => put(call);

export const callsStore = {
  get: (): CallsState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  start(): void {
    if (started) return;
    started = true;
    discoverBackend(connect);
    onBackendConfig(connect);
    setTimeout(() => state.link === "connecting" && using === null && set({ link: "demo" }), 2500);
  },
  saveSetup: (body: SetupUpdate) => attempt((c) => c.saveSetup(body), (setup) => set({ setup })),
  forgetSetup: () => attempt((c) => c.forgetSetup(), (setup) => set({ setup, voices: null })),
  async loadVoices(): Promise<void> {
    const error = await attempt(
      (c) => c.voices(),
      (voices) => set({ voices, voicesError: "" }),
    );
    if (error) set({ voicesError: error });
  },
  test: (to = "") => attempt((c) => c.test(to), keepCall),
  edit: (id: string, brief: Partial<Brief>) => attempt((c) => c.edit(id, brief), keepCall),
  approve: (id: string, brief?: Partial<Brief>) => attempt((c) => c.approve(id, brief), keepCall),
  cancel: (id: string) => attempt((c) => c.cancel(id), keepCall),
  end: (id: string) => attempt((c) => c.end(id), keepCall),
  takeOver: (id: string) => attempt((c) => c.takeOver(id), keepCall),
  retry: (id: string) => attempt((c) => c.retry(id), keepCall),
};

export function useCalls(): CallsState {
  return useSyncExternalStore(callsStore.subscribe, callsStore.get);
}
