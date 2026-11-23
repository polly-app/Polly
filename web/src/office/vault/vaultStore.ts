// The page's copy of the Vault: names, kinds and rules from `/vault` and `vault.changed` events.
// Never a value. Nothing runs until something on the page shows the Vault (`start`).

import { useSyncExternalStore } from "react";
import { type BackendInfo, discoverBackend, openSocket, type Socket } from "../agents/backend";
import { sayWhy } from "../computers/computerApi";
import { onBackendConfig } from "../hub/connection";
import type { NewVaultItem, VaultItem, VaultPatch } from "./types";
import { type VaultApi, vaultApi } from "./vaultApi";

export type VaultState = {
  link: "connecting" | "backend" | "demo";
  items: VaultItem[];
  loaded: boolean;
};

let state: VaultState = { link: "connecting", items: [], loaded: false };
const listeners = new Set<() => void>();
let using: VaultApi | null = null;
let socket: Socket | null = null;
let started = false;
let address = "";

function set(next: Partial<VaultState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

async function load(client: VaultApi) {
  try {
    const items = await client.list();
    if (using === client) set({ link: "backend", items, loaded: true });
  } catch {
    // Not up yet: the socket calls this again when it opens.
  }
}

function connect(info: BackendInfo) {
  if (`${info.url} ${info.token}` === address) return;
  address = `${info.url} ${info.token}`;
  socket?.close();
  const client = (using = vaultApi(info));
  socket = openSocket(info, {
    onOpen: () => void load(client),
    onClose: () => undefined,
    onEvent: (event) => {
      const e = event as { type?: string; items?: VaultItem[] };
      if (using === client && e.type === "vault.changed" && Array.isArray(e.items)) set({ items: e.items, link: "backend", loaded: true });
    },
  });
}

/** Runs a call; resolves to an error sentence, or "" when it worked. */
async function attempt(call: (client: VaultApi) => Promise<unknown>): Promise<string> {
  if (!using) return "Polly's backend is not connected.";
  try {
    await call(using);
    await load(using);
    return "";
  } catch (error) {
    return sayWhy(error);
  }
}

export const vaultStore = {
  get: (): VaultState => state,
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
  create: (body: NewVaultItem) => attempt((c) => c.create(body)),
  update: (id: string, body: VaultPatch) => attempt((c) => c.update(id, body)),
  remove: (id: string) => attempt((c) => c.remove(id)),
  answer: (askId: string, body: { value?: string; hosts?: string[]; saveFor?: "agent" | "all"; decline?: boolean }) => attempt((c) => c.answer(askId, body)),
};

export function useVault(): VaultState {
  return useSyncExternalStore(vaultStore.subscribe, vaultStore.get);
}
