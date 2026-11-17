// How the page talks to the department kit's backend: plain HTTP, plus the shared `/ws` stream.
// Pictures are fetched with the token header and shown from blob URLs (an <img> cannot send the
// header, and a token in a URL would end up in the server's log).

import { api, type BackendInfo, openSocket } from "../agents/backend";
import type { Department, DepartmentsSnapshot, Item, Job } from "./types";

export interface DepartmentApi {
  snapshot(): Promise<DepartmentsSnapshot>;
  place(kindId: string, plotId: string): Promise<Department>;
  remove(deptId: string): Promise<void>;
  setTeamsWithoutAsking(deptId: string, on: boolean): Promise<Department>;
  newJob(deptId: string, brief: string, count: number): Promise<Job>;
  finish(jobId: string): Promise<Job>;
  answer(jobId: string, allow: boolean): Promise<Job>;
  approve(itemId: string): Promise<Item>;
  comment(itemId: string, text: string): Promise<Item>;
  redo(itemId: string): Promise<Item>;
  retry(itemId: string): Promise<Item>;
  /** The item's file as a blob URL. The caller revokes it. */
  file(itemId: string): Promise<string>;
  subscribe(onEvent: (event: { type: string } & Record<string, unknown>) => void, onOpen: () => void, onClose: () => void): () => void;
}

const enc = encodeURIComponent;

export function createDepartmentApi(info: BackendInfo): DepartmentApi {
  const call = <T>(method: string, path: string, body?: unknown) => api<T>(info, method, path, body);
  return {
    snapshot: () => call<DepartmentsSnapshot>("GET", "/departments/snapshot"),
    place: (kindId, plotId) => call<Department>("POST", "/departments", { kindId, plotId }),
    remove: async (deptId) => void (await call("DELETE", `/departments/${enc(deptId)}`)),
    setTeamsWithoutAsking: (deptId, on) => call<Department>("PUT", `/departments/${enc(deptId)}/settings`, { teamsWithoutAsking: on }),
    newJob: (deptId, brief, count) => call<Job>("POST", `/departments/${enc(deptId)}/jobs`, { brief, count }),
    finish: (jobId) => call<Job>("POST", `/jobs/${enc(jobId)}/finish`),
    answer: (jobId, allow) => call<Job>("POST", `/jobs/${enc(jobId)}/answer`, { allow }),
    approve: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/approve`),
    comment: (itemId, text) => call<Item>("POST", `/items/${enc(itemId)}/comment`, { text }),
    redo: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/redo`),
    retry: (itemId) => call<Item>("POST", `/items/${enc(itemId)}/retry`),
    async file(itemId) {
      const res = await fetch(`${info.url}/items/${enc(itemId)}/file`, { headers: { Authorization: `Bearer ${info.token}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return URL.createObjectURL(await res.blob());
    },
    subscribe(onEvent, onOpen, onClose) {
      const socket = openSocket(info, { onEvent: (e) => onEvent(e as { type: string } & Record<string, unknown>), onOpen, onClose });
      return () => socket.close();
    },
  };
}
