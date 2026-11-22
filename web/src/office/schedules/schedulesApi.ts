// HTTP calls for schedules. The same calls answered in memory, for the demo, are in schedulesDemo.ts.

import { api, BackendError, type BackendInfo } from "../agents/backend";
import type { NewSchedule, Schedule, SchedulePatch } from "./types";

const enc = encodeURIComponent;

export type SchedulesApi = {
  list(agentId?: string): Promise<Schedule[]>;
  create(agentId: string, body: NewSchedule): Promise<Schedule>;
  update(id: string, patch: SchedulePatch): Promise<Schedule>;
  remove(id: string): Promise<void>;
  /** Sends it now; the timing does not move. */
  run(id: string): Promise<Schedule>;
};

export function schedulesApi(info: BackendInfo): SchedulesApi {
  return {
    list: (agentId) => api<Schedule[]>(info, "GET", agentId ? `/schedules?agentId=${enc(agentId)}` : "/schedules"),
    create: (agentId, body) => api<Schedule>(info, "POST", "/schedules", { ...body, agentId }),
    update: (id, patch) => api<Schedule>(info, "PATCH", `/schedules/${enc(id)}`, patch),
    remove: async (id) => void (await api(info, "DELETE", `/schedules/${enc(id)}`)),
    run: (id) => api<Schedule>(info, "POST", `/schedules/${enc(id)}/run`),
  };
}

/** A failed call in words for the user: the backend's own sentence when it sent one. */
export function sayWhy(error: unknown): string {
  if (error instanceof BackendError && error.status === 422) return "Polly could not read that schedule. Check the timing and try again.";
  if (error instanceof BackendError && error.status !== 401 && error.message) return error.message;
  return "Could not reach Polly. Check that the app is running, then try again.";
}
