// HTTP calls for phone calls. Keys and tokens go from this page to Polly's own backend only, and
// never come back.

import { api, type BackendInfo } from "../agents/backend";
import type { Brief, Call, PhoneSetup, SetupUpdate, Voice } from "./types";

const enc = encodeURIComponent;

export type CallsApi = ReturnType<typeof callsApi>;

export function callsApi(info: BackendInfo) {
  return {
    setup: () => api<PhoneSetup>(info, "GET", "/calls/setup"),
    saveSetup: (body: SetupUpdate) => api<PhoneSetup>(info, "PUT", "/calls/setup", body),
    forgetSetup: () => api<PhoneSetup>(info, "DELETE", "/calls/setup"),
    voices: () => api<Voice[]>(info, "GET", "/calls/voices"),
    test: (to = "") => api<Call>(info, "POST", "/calls/test", { to }),
    list: () => api<Call[]>(info, "GET", "/calls"),
    edit: (id: string, brief: Partial<Brief>) => api<Call>(info, "PATCH", `/calls/${enc(id)}`, brief),
    approve: (id: string, brief?: Partial<Brief>) => api<Call>(info, "POST", `/calls/${enc(id)}/approve`, brief ? { brief } : {}),
    cancel: (id: string) => api<Call>(info, "POST", `/calls/${enc(id)}/cancel`),
    end: (id: string) => api<Call>(info, "POST", `/calls/${enc(id)}/end`),
    takeOver: (id: string) => api<Call>(info, "POST", `/calls/${enc(id)}/takeover`),
    retry: (id: string) => api<Call>(info, "POST", `/calls/${enc(id)}/retry`),
  };
}
