// HTTP calls for the Vault. Values only ever travel from this page to Polly's own backend.

import { api, type BackendInfo } from "../agents/backend";
import type { NewVaultItem, VaultItem, VaultPatch } from "./types";

const enc = encodeURIComponent;

export type VaultApi = ReturnType<typeof vaultApi>;

export function vaultApi(info: BackendInfo) {
  return {
    list: () => api<VaultItem[]>(info, "GET", "/vault"),
    create: (body: NewVaultItem) => api<VaultItem>(info, "POST", "/vault", body),
    update: (id: string, body: VaultPatch) => api<VaultItem>(info, "PATCH", `/vault/${enc(id)}`, body),
    remove: (id: string) => api<{ ok: boolean }>(info, "DELETE", `/vault/${enc(id)}`),
    /** The user's answer to an agent's key request: the key, or a decline. */
    answer: (askId: string, body: { value?: string; hosts?: string[]; saveFor?: "agent" | "all"; decline?: boolean }) =>
      api<{ ok: boolean }>(info, "POST", `/vault/requests/${enc(askId)}`, body),
  };
}
