// HTTP calls for agent computers, and the address of the live-view socket. Everything goes to
// Polly's own backend with its token; nothing here knows about Daytona.

import { api, BackendError, type BackendInfo } from "../agents/backend";
import type { Computer, DaytonaKeyStatus, HandbackOutcome } from "./types";

const enc = encodeURIComponent;

export type ComputerApi = ReturnType<typeof computerApi>;

export function computerApi(info: BackendInfo) {
  const at = (agentId: string, rest = "") => `/agents/${enc(agentId)}/computer${rest}`;
  return {
    list: () => api<Computer[]>(info, "GET", "/computers"),
    get: (agentId: string) => api<Computer>(info, "GET", at(agentId)),
    start: (agentId: string) => api<Computer>(info, "POST", at(agentId, "/start")),
    stop: (agentId: string) => api<Computer>(info, "POST", at(agentId, "/stop")),
    takeover: (agentId: string) => api<Computer>(info, "POST", at(agentId, "/takeover")),
    handback: (agentId: string, outcome: HandbackOutcome = "handed_back", note = "") => api<Computer>(info, "POST", at(agentId, "/handback"), { outcome, note }),
    remove: (agentId: string) => api<Computer>(info, "DELETE", at(agentId)),
    keyStatus: () => api<DaytonaKeyStatus>(info, "GET", "/settings/daytona"),
    /** An empty key forgets the stored one. The key is never sent back. */
    saveKey: (apiKey: string) => api<DaytonaKeyStatus>(info, "PUT", "/settings/daytona", { apiKey }),
    streamUrl: (agentId: string) => `${info.url.replace(/^http/, "ws")}/computer/stream?token=${enc(info.token)}&agentId=${enc(agentId)}`,
  };
}

/** A failed call in words for the user: the backend's own sentence when it sent one. */
export function sayWhy(error: unknown): string {
  if (error instanceof BackendError && error.status !== 401 && error.message) return error.message;
  return "Could not reach Polly. Check that the app is running, then try again.";
}
