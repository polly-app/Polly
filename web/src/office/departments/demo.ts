// The built-in demo, for a plain browser with no backend: a studio kind, one studio already on a
// plot with a few pictures, and every action working in memory. The pictures are drawn here as
// small SVGs from the brief, so the demo needs no files.

import { brand } from "../../shared/brand";
import type { DepartmentApi } from "./departmentApi";
import type { Department, DepartmentKind, DepartmentsSnapshot, Item, Job } from "./types";

const KIND: DepartmentKind = {
  id: "demo-studio",
  name: "Design Studio",
  summary: "Pictures on request. An art director and an image maker turn a brief into pictures you approve, comment on or send back.",
  makesWhat: "pictures",
  look: {
    model: "studio",
    accent: "purple",
    sign: "Design Studio",
    // As the backend's config (kinds/design_studio.py).
    interior: {
      palette: { accentLobby: "#c8674e", accentMeeting: "#c8674e", sofa: "#d9a441", sofaAlt: "#c8674e", rug: "#c9a49a", rugAlt: "#e3cfc2", chair: "#3a3434", wall: "#f1ece4", core: "#ece4dc", booth: "#b07a5a" },
      halloween: { accentLobby: "#3e1a4a", accentMeeting: "#3e1a4a", sofa: "#6a2a1e", rug: "#2c1838" },
      furniture: { workplace: "desk", lounge: "sofa", table: "meetingTable", plant: "tallPlant", rug: "rugLarge", storage: "bookcase" },
    },
  },
  workspace: "demo-studio",
  allowedApps: [
    { app: "googledrive", level: "write", why: "save approved pictures" },
    { app: "notion", level: "read", why: "read briefs" },
  ],
  residents: [
    { name: "Iris", title: "Art director", takesJobs: true, makes: false, harness: "" },
    { name: "Theo", title: "Image maker", takesJobs: false, makes: true, harness: "" },
  ],
  tools: ["generate_image", "remake_image", "list_items"],
  trayActions: ["approve", "comment", "redo"],
  itemKind: "image",
  maxCount: 4,
};

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const SKIES: [string, string, string, string][] = [
  [brand.blue, "#f4f9ff", brand.purple, brand.yellow],
  ["#9e8cff", "#f6f4ff", brand.blue, "#ff9f1a"],
  ["#ffab52", "#ffecd2", "#7717ef", brand.white],
  ["#1c1640", "#4a3aa8", "#ff8a1f", "#f6f2ff"],
  ["#2fbf71", "#efff9c", brand.purple, brand.yellow],
];

/** A small landscape picture for a brief, as a data URL. */
export function demoPicture(seedText: string): string {
  const h = hash(seedText);
  const [top, bottom, hill, sun] = SKIES[h % SKIES.length];
  const sx = 60 + (h % 140);
  const sy = 40 + ((h >> 8) % 50);
  const wave = (k: number) => {
    const base = 150 + k * 22;
    const amp = 8 + ((h >> (k * 5)) % 14);
    return `M0 ${base} Q 64 ${base - amp} 128 ${base} T 256 ${base} V256 H0Z`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="256" height="256" fill="url(#s)"/><circle cx="${sx}" cy="${sy}" r="${18 + (h % 16)}" fill="${sun}"/>${[0, 1, 2].map((k) => `<path d="${wave(k)}" fill="${hill}" opacity="${0.55 + k * 0.2}"/>`).join("")}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type Listener = (event: { type: string } & Record<string, unknown>) => void;

/** The demo backend. `delay` is how long a picture takes to "make". */
export function createDemoApi(delay = 1400): DepartmentApi {
  const now = () => Date.now() / 1000;
  let n = 0;
  const id = (p: string) => `${p}-demo${++n}`;
  const departments = new Map<string, Department>();
  const jobs = new Map<string, Job>();
  const items = new Map<string, Item>();
  const listeners = new Set<Listener>();
  const emit = (e: { type: string } & Record<string, unknown>) => listeners.forEach((l) => l(e));

  const putItem = (item: Item) => {
    items.set(item.id, item);
    emit({ type: "item.state", item: { ...item } });
  };
  const putJob = (job: Job) => {
    jobs.set(job.id, job);
    emit({ type: "job.state", job: { ...job } });
  };
  const newest = (jobId: string) => {
    const best = new Map<string, Item>();
    for (const i of items.values()) if (i.jobId === jobId && (!best.get(i.group) || i.version > best.get(i.group)!.version)) best.set(i.group, i);
    return [...best.values()];
  };
  const refresh = (job: Job) => {
    if (job.status === "done" || job.status === "cancelled" || job.status === "waiting_approval") return;
    const list = newest(job.id);
    const made = [...items.values()].filter((i) => i.jobId === job.id && i.version === 1).length;
    let status: Job["status"] = "review";
    if (list.some((i) => i.state === "making") || made < job.count) status = "making";
    else if (job.takenAsIs || list.every((i) => i.state === "approved")) status = "done";
    else if (list.every((i) => i.state === "failed")) status = "failed";
    if (status !== job.status) putJob({ ...job, status, updatedAt: now() });
  };
  const make = (item: Item, brief: string) => {
    setTimeout(() => {
      const current = items.get(item.id);
      if (!current) return;
      const fail = /fail/i.test(brief);
      putItem({ ...current, brief, state: fail ? "failed" : "review", reason: fail ? "The picture service turned this brief down. Try other words." : "", file: fail ? "" : `${item.id}.svg`, updatedAt: now() });
      const job = jobs.get(item.jobId);
      if (job) refresh(job);
    }, delay);
  };
  const newItem = (job: Job, brief: string, of?: Item): Item => {
    const itemId = id("item");
    const versionOf = of ?? null;
    const version = of ? 1 + Math.max(...[...items.values()].filter((i) => i.group === of.group).map((i) => i.version)) : 1;
    return { id: itemId, jobId: job.id, departmentId: job.departmentId, kind: "image", brief, group: of ? of.group : itemId, version, versionOf: versionOf?.id ?? null, file: "", state: "making", comment: "", reason: "", madeBy: "", createdAt: now() + n * 1e-3, updatedAt: now() };
  };
  const startJob = (job: Job) => {
    for (let k = 0; k < job.count; k++) {
      const item = newItem(job, job.brief);
      putItem(item);
      make(item, job.brief);
    }
    refresh(job);
  };
  const sendBack = (item: Item, comment: string) => {
    putItem({ ...item, state: comment ? "commented" : "redo", comment, updatedAt: now() });
    const job = jobs.get(item.jobId)!;
    const version = newItem(job, item.brief, item);
    putItem(version);
    make(version, comment ? `${item.brief} (${comment})` : `${item.brief} again`);
    refresh(job);
    return version;
  };
  const must = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) throw new Error(`There is no such ${what}.`);
    return value;
  };

  // A studio already standing, with one job reviewed and one waiting.
  const studio: Department = { id: "dept-demo", kindId: KIND.id, plotId: "plot-tower-5", name: KIND.name, status: "ready", residentIds: ["agent-iris", "agent-theo"], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: now() - 3600 };
  departments.set(studio.id, studio);
  const seed = (brief: string, count: number, states: Item["state"][], from: Job["from"] = { kind: "user", id: "", name: "", agentId: "" }) => {
    const job: Job = { id: id("job"), departmentId: studio.id, from, brief, count, status: "review", reason: "", takenAsIs: false, createdAt: now() - 600 + n, updatedAt: now() };
    jobs.set(job.id, job);
    states.forEach((state) => {
      const item = { ...newItem(job, brief), state, file: `${n}.svg`, madeBy: "agent-theo" };
      items.set(item.id, item);
    });
    refresh(job);
    if (states.every((s) => s === "approved")) jobs.set(job.id, { ...jobs.get(job.id)!, status: "done" });
  };
  seed("A hand-drawn map of the island for the welcome page, soft morning light", 2, ["approved", "approved"]);
  seed("Hero picture for the spring launch: a paper kite over the bay, bright and simple", 3, ["review", "review", "review"], { kind: "team", id: "team-demo", name: "Launch team", agentId: "agent-ava" });

  const snapshot = (): DepartmentsSnapshot => ({
    kinds: [KIND],
    departments: [...departments.values()],
    jobs: [...jobs.values()],
    items: [...items.values()],
    images: { ready: true, provider: "demo", model: "demo pictures", message: "" },
    motion: false,
  });

  return {
    snapshot: async () => snapshot(),
    async place(kindId, plotId) {
      if ([...departments.values()].some((d) => d.plotId === plotId)) throw new Error("That plot already has a building on it. Pick a free plot.");
      if ([...departments.values()].some((d) => d.kindId === kindId)) throw new Error(`There is already a ${KIND.name} on the island.`);
      const dept: Department = { id: id("dept"), kindId, plotId, name: KIND.name, status: "ready", residentIds: ["agent-iris", "agent-theo"], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: now() };
      departments.set(dept.id, dept);
      emit({ type: "department.state", department: { ...dept } });
      return dept;
    },
    async remove(deptId) {
      departments.delete(deptId);
      for (const [k, j] of jobs) if (j.departmentId === deptId) jobs.delete(k);
      for (const [k, i] of items) if (i.departmentId === deptId) items.delete(k);
      emit({ type: "department.removed", id: deptId });
    },
    async setTeamsWithoutAsking(deptId, on) {
      const dept = { ...must(departments.get(deptId), "building"), settings: { teamsWithoutAsking: on } };
      departments.set(deptId, dept);
      emit({ type: "department.state", department: dept });
      return dept;
    },
    async newJob(deptId, brief, count) {
      must(departments.get(deptId), "building");
      const job: Job = { id: id("job"), departmentId: deptId, from: { kind: "user", id: "", name: "", agentId: "" }, brief, count, status: "making", reason: "", takenAsIs: false, createdAt: now(), updatedAt: now() };
      putJob(job);
      startJob(job);
      return job;
    },
    async finish(jobId) {
      const job = { ...must(jobs.get(jobId), "job"), takenAsIs: true };
      jobs.set(jobId, job);
      refresh(job);
      return jobs.get(jobId)!;
    },
    async answer(jobId, allow) {
      const job = { ...must(jobs.get(jobId), "job"), status: (allow ? "making" : "cancelled") as Job["status"] };
      putJob(job);
      if (allow) startJob(job);
      return job;
    },
    async approve(itemId) {
      const item = { ...must(items.get(itemId), "item"), state: "approved" as const, updatedAt: now() };
      putItem(item);
      refresh(jobs.get(item.jobId)!);
      return item;
    },
    comment: async (itemId, text) => sendBack(must(items.get(itemId), "item"), text),
    redo: async (itemId) => sendBack(must(items.get(itemId), "item"), ""),
    async retry(itemId) {
      const item = { ...must(items.get(itemId), "item"), state: "making" as const, reason: "" };
      putItem(item);
      make(item, item.brief.replace(/fail/gi, "sail"));
      refresh(jobs.get(item.jobId)!);
      return item;
    },
    async file(itemId) {
      const item = must(items.get(itemId), "item");
      return demoPicture(`${item.brief}#${item.group}#${item.version}`);
    },
    subscribe(onEvent, onOpen) {
      listeners.add(onEvent);
      onOpen();
      return () => void listeners.delete(onEvent);
    },
  };
}
