// The built-in demo, for a plain browser with no backend: the Media Studio kind, one studio already
// in a tower with videos and posters, and every action working in memory (jobs, approve, notes,
// send back, cancel, archive). The media are made in the page (`demoMedia.ts`).

import type { DepartmentApi } from "./departmentApi";
import { demoFrameStill, demoPicture, demoPoster, demoVideoReport } from "./demoMedia";
import type { Department, DepartmentKind, DepartmentsSnapshot, Format, Item, ItemKind, Job, Note, RenderProgress } from "./types";
import { elementAt } from "./editors/notes";
import { groupOf } from "./work";
import { OFFERED_PLOTS } from "./plots";
import { demoDesignApi } from "../design/demoDesignApi";

export { demoPicture };

/** A demo video's address: the player draws it frame by frame (`DemoVideo`). */
export const DEMO_VIDEO = "demo-video:";
export const demoVideoUrl = (seed: string, title: string, seconds: number) => `${DEMO_VIDEO}${encodeURIComponent(JSON.stringify({ seed, title, seconds }))}`;
export function readDemoVideo(url: string): { seed: string; title: string; seconds: number } | null {
  if (!url.startsWith(DEMO_VIDEO)) return null;
  try {
    return JSON.parse(decodeURIComponent(url.slice(DEMO_VIDEO.length)));
  } catch {
    return null;
  }
}

const FORMATS = [
  { id: "square", name: "Square", width: 1080, height: 1080 },
  { id: "story", name: "Story", width: 1080, height: 1920 },
  { id: "landscape", name: "Landscape", width: 1920, height: 1080 },
];

const KIND: DepartmentKind = {
  id: "demo-studio",
  name: "Media Studio",
  summary: "Videos, clips and posters on request. Media makers each take a brief, make it start to finish and bring it to you to watch, comment on and approve.",
  makesWhat: "pieces",
  look: {
    model: "studio",
    accent: "purple",
    sign: "Media Studio",
    // As the backend's config (kinds/media_studio.py).
    interior: {
      palette: { accentLobby: "#c8674e", accentMeeting: "#c8674e", sofa: "#d9a441", sofaAlt: "#c8674e", rug: "#c9a49a", rugAlt: "#e3cfc2", chair: "#3a3434", wall: "#f1ece4", core: "#ece4dc", booth: "#b07a5a" },
      halloween: { accentLobby: "#3e1a4a", accentMeeting: "#3e1a4a", sofa: "#6a2a1e", rug: "#2c1838" },
      furniture: { workplace: "desk", lounge: "sofa", table: "meetingTable", plant: "tallPlant", rug: "rugLarge", storage: "bookcase" },
    },
  },
  workspace: "demo-studio",
  allowedApps: [
    { app: "googledrive", level: "write", why: "save approved work" },
    { app: "notion", level: "read", why: "read briefs" },
  ],
  residents: [
    { name: "Mira", title: "Media maker", harness: "" },
    { name: "Theo", title: "Media maker", harness: "" },
    { name: "Kai", title: "Media maker", harness: "" },
  ],
  tools: ["write_plan", "new_composition", "check", "stills", "render", "generate_image", "voice_over", "captions"],
  trayActions: ["approve", "comment", "redo"],
  itemKind: "poster",
  builtIn: true,
  maxCount: 4,
  workKinds: ["poster", "video", "clip"],
  formats: FORMATS,
};

const RESIDENTS = ["agent-mira", "agent-theo", "agent-kai"];

/** The UI Studio, as the backend's config (kinds/ui_studio.py). */
const UI_KIND: DepartmentKind = {
  id: "demo-ui-studio",
  name: "UI Studio",
  summary: "Screens for web and mobile apps, designed on a shared canvas. Product designers each take a brief and build the screens with you: edit, comment and send back.",
  makesWhat: "designs",
  look: {
    model: "studio",
    accent: "blue",
    sign: "UI Studio",
    wall: "designs",
    interior: {
      palette: { accentLobby: "#4f6d8f", accentMeeting: "#4f6d8f", sofa: "#8fa3b8", sofaAlt: "#4f6d8f", rug: "#d6dde5", rugAlt: "#e8edf2", chair: "#2f3a46", wall: "#f6f7f8", core: "#eceff2", booth: "#c9b18f" },
      halloween: { accentLobby: "#1f2d4a", accentMeeting: "#1f2d4a", sofa: "#2a3550", rug: "#1c2236" },
      furniture: { workplace: "desk", lounge: "sofa", table: "meetingTable", plant: "tallPlant", rug: "rugLarge", storage: "shelf" },
    },
  },
  workspace: "demo-ui-studio",
  allowedApps: [{ app: "figma", level: "read", why: "read existing files" }],
  residents: [
    { name: "Nova", title: "Product designer", harness: "" },
    { name: "Mira", title: "Product designer", harness: "" },
    { name: "Kai", title: "Product designer", harness: "" },
  ],
  tools: ["write_plan", "new_design", "read_design", "edit_design", "design_from_html", "inspect_design", "look", "finish_design"],
  trayActions: ["approve", "comment", "redo"],
  itemKind: "design",
  builtIn: true,
  maxCount: 3,
  workKinds: ["design"],
  formats: [],
};
const UI_RESIDENTS = ["agent-nova", "agent-mira-ui", "agent-kai-ui"];

const makerOf = (kind: ItemKind, brief = "") =>
  groupOf(kind) === "designs" ? (/web|desktop|dashboard/i.test(brief) ? "agent-kai-ui" : "agent-mira-ui") : groupOf(kind) === "posters" ? (/square|community/i.test(brief) ? "agent-mira" : "agent-theo") : /recap|launch/i.test(brief) ? "agent-kai" : "agent-theo";
const UI_NAMES: Record<string, string> = { "agent-mira-ui": "Mira", "agent-kai-ui": "Kai" };

type Listener = (event: { type: string } & Record<string, unknown>) => void;

/** The demo backend. `delay` is how long a piece takes to "make" (motion takes three times as long). */
export function createDemoApi(delay = 1400): DepartmentApi {
  const now = () => Date.now() / 1000;
  let n = 0;
  const id = (p: string) => `${p}-demo${++n}`;
  const departments = new Map<string, Department>();
  const jobs = new Map<string, Job>();
  const items = new Map<string, Item>();
  const notes = new Map<string, Note>();
  const stills = new Map<string, string>();
  const progress = new Map<string, RenderProgress>();
  const timers = new Map<string, ReturnType<typeof setTimeout>[]>();
  const listeners = new Set<Listener>();
  const emit = (e: { type: string } & Record<string, unknown>) => listeners.forEach((l) => l(e));

  const putItem = (item: Item) => {
    items.set(item.id, item);
    if (item.state !== "making") progress.delete(item.id);
    emit({ type: "item.state", item: { ...item } });
  };
  const putJob = (job: Job) => {
    jobs.set(job.id, job);
    emit({ type: "job.state", job: { ...job } });
  };
  const putNote = (note: Note, type: "note.added" | "note.updated") => {
    notes.set(note.id, note);
    emit({ type, note: { ...note } });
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
  /** Every version of the result `item` belongs to. */
  const versionsOf = (item: Item) => [...items.values()].filter((i) => i.jobId === item.jobId && (i.group || i.id) === (item.group || item.id));
  const seedOf = (item: Item) => `${item.brief}#${item.group}#${item.version}`;
  const secondsOf = (item: Item) => jobs.get(item.jobId)?.format?.seconds ?? 8;
  const finished = (item: Item, brief: string): Item => {
    const fail = /fail/i.test(brief);
    const group = groupOf(item.kind);
    const ext = group === "posters" ? "svg" : group === "designs" ? "json" : "mp4";
    return {
      ...item,
      brief,
      state: fail ? "failed" : "review",
      reason: fail ? (group === "designs" ? "REFUSED Sign in / Title: text overflows its frame by 24 px. Fix: let it wrap or shorten it." : "REFUSED title: text cut off at 0:04 (element #title). Fix: shorten it or lower the font size.") : "",
      file: fail ? "" : `${item.id}.${ext}`,
      cover: fail || group === "posters" ? "" : `${item.id}.cover.png`,
      report: fail || group !== "video" ? "" : `${item.id}.report.json`,
      help: "",
      updatedAt: now(),
    };
  };
  const make = (item: Item, brief: string) => {
    const designs = groupOf(item.kind) === "designs";
    const motion = groupOf(item.kind) !== "posters" && !designs;
    // A design stays "being made" while the demo's designers build it live (about 12 s).
    const total = designs ? Math.max(delay * 4, delay > 0 ? 14000 : 0) : motion ? delay * 3 : delay;
    // A designer builds the file live, as a real agent would, while it is being made.
    if (designs) demoDesignApi.simulateAgent(item.id, UI_NAMES[item.madeBy] ?? "Mira");
    const list: ReturnType<typeof setTimeout>[] = [];
    if (motion) {
      const stages: RenderProgress["stage"][] = ["check", "stills", "render", "render", "render", "file_checks"];
      stages.forEach((stage, k) =>
        list.push(
          setTimeout(() => {
            if (items.get(item.id)?.state !== "making") return;
            const p = { itemId: item.id, done: (k + 1) / (stages.length + 1), stage };
            progress.set(item.id, p);
            emit({ type: "render.progress", progress: p });
          }, (total * k) / stages.length),
        ),
      );
    }
    list.push(
      setTimeout(() => {
        timers.delete(item.id);
        const current = items.get(item.id);
        if (!current || current.state !== "making") return;
        putItem(finished(current, brief));
        // The maker marks the notes it was sent back with.
        if (current.versionOf) for (const note of notes.values()) if (note.itemId === current.versionOf && note.state === "open") putNote({ ...note, state: "dealt" }, "note.updated");
        const job = jobs.get(item.jobId);
        if (job) refresh(job);
      }, total),
    );
    timers.set(item.id, list);
  };
  const newItem = (job: Job, brief: string, of?: Item): Item => {
    const itemId = id("item");
    const version = of ? 1 + Math.max(...[...items.values()].filter((i) => i.group === of.group).map((i) => i.version)) : 1;
    const kind = of?.kind ?? job.workKind ?? "poster";
    return { id: itemId, jobId: job.id, departmentId: job.departmentId, kind, brief, group: of ? of.group : itemId, version, versionOf: of?.id ?? null, file: "", state: "making", comment: "", reason: "", madeBy: of?.madeBy || makerOf(kind, brief), report: "", cover: "", notes: [], help: "", createdAt: now() + n * 1e-3, updatedAt: now() };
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
    const open = [...notes.values()].filter((x) => x.itemId === item.id && x.state === "open" && !x.versionId);
    const said = comment || (open.length ? `${open.length === 1 ? "One note" : `${open.length} notes`} on the picture` : "");
    putItem({ ...item, state: said ? "commented" : "redo", comment: said, updatedAt: now() });
    const job = jobs.get(item.jobId)!;
    const version = newItem(job, item.brief, item);
    // A new version of a design starts as a copy of the one sent back.
    if (groupOf(item.kind) === "designs") demoDesignApi.copy(item.id, version.id);
    putItem(version);
    for (const note of open) putNote({ ...note, versionId: version.id }, "note.updated");
    make(version, item.brief);
    refresh(job);
    return version;
  };
  const must = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) throw new Error(`There is no such ${what}.`);
    return value;
  };
  const noteStill = (item: Item, at: number | null): string => {
    if (groupOf(item.kind) === "video") return demoFrameStill(seedOf(item), item.brief, at ?? 0, demoVideoReport(seedOf(item), secondsOf(item)));
    const f = jobs.get(item.jobId)?.format;
    return demoPoster(seedOf(item), item.brief, f?.width ?? 1080, f?.height ?? 1080);
  };

  // A studio already standing, with work in every group.
  const studio: Department = { id: "dept-demo", kindId: KIND.id, plotId: "plot-tower-5", name: KIND.name, status: "ready", residentIds: RESIDENTS, grantIds: [], settings: { teamsWithoutAsking: false, maxSeconds: 60 }, createdAt: now() - 3600 };
  departments.set(studio.id, studio);
  const user: Job["from"] = { kind: "user", id: "", name: "", agentId: "" };
  const seed = (brief: string, workKind: ItemKind, format: Format, states: Item["state"][][], from: Job["from"] = user): Item[][] => {
    const job: Job = { id: id("job"), departmentId: studio.id, from, brief, count: states.length, status: "review", reason: "", takenAsIs: false, workKind, format, plan: "", inputs: [], createdAt: now() - 900 + n, updatedAt: now() } as Job;
    jobs.set(job.id, job);
    const out = states.map((versions) => {
      let prev: Item | undefined;
      return versions.map((state) => {
        const base = newItem(job, brief, prev);
        const item = { ...finished(base, brief), state, comment: prev ? "" : "", createdAt: now() - 600 + n };
        items.set(item.id, item);
        prev = item;
        return item;
      });
    });
    const list = newest(job.id);
    jobs.set(job.id, { ...job, status: list.every((i) => i.state === "approved") ? "done" : "review" });
    return out;
  };
  const story = { width: 1080, height: 1920, seconds: null };
  seed("Launch poster for the spring release: bold headline, the island at dawn", "poster", story, [["review"], ["review"]], { kind: "team", id: "team-demo", name: "Launch team", agentId: "agent-ava" });
  const [[v1, v2]] = seed("A 8 second teaser for the app: title card, the phone, an end card", "video", { width: 1920, height: 1080, seconds: 8 }, [["commented", "review"]]);
  // The first cut had a note at the title; the second version dealt with it.
  items.set(v1.id, { ...v1, comment: "One note on the picture" });
  const note: Note = { id: id("note"), itemId: v1.id, at: 1.2, x: 0.3, y: 0.45, element: "title", still: `${v1.id}.note.png`, text: "Make the title bigger and hold it a little longer.", state: "dealt", reply: "Title is 30% bigger and holds 0.6 s longer.", versionId: v2.id, createdAt: now() - 500 };
  notes.set(note.id, note);
  stills.set(note.id, "");
  seed("Square post for the community, a friendly hello", "poster", { width: 1080, height: 1080, seconds: null }, [["approved"]]);
  seed("Product recap for the monthly update: three features, 15 seconds", "video", { width: 1920, height: 1080, seconds: 15 }, [["approved"]]);
  seed("Feature spotlight: the new canvas, upbeat, with captions", "video", { width: 1920, height: 1080, seconds: 8 }, [["approved"]]);
  seed("Banner for the newsletter header: calm, wide, the island", "poster", { width: 1920, height: 1080, seconds: null }, [["approved"]]);

  // A UI Studio in another tower, with three design files (their documents are the design demo's
  // samples, `design/demoDesignApi.ts`, under the same item ids).
  // On the Media Studio's right, as the backend places it (departments/rules.py `RIGHT_OF`).
  const uiPlot = OFFERED_PLOTS.find((p) => p.id === "plot-tower-9")?.id ?? OFFERED_PLOTS.find((p) => p.id !== studio.plotId)?.id ?? "plot-tower-1";
  const ui: Department = { id: "dept-demo-ui", kindId: UI_KIND.id, plotId: uiPlot, name: UI_KIND.name, status: "ready", residentIds: UI_RESIDENTS, grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: now() - 3000 };
  departments.set(ui.id, ui);
  const seedDesign = (itemId: string, brief: string, state: Item["state"], madeBy: string, ago: number) => {
    const job: Job = { id: id("job"), departmentId: ui.id, from: user, brief, count: 1, status: state === "approved" ? "done" : "review", reason: "", takenAsIs: false, workKind: "design", format: null, plan: "", createdAt: now() - ago, updatedAt: now() - ago };
    jobs.set(job.id, job);
    const item: Item = { ...finished({ ...newItem(job, brief), id: itemId, group: itemId, madeBy }, brief), state, createdAt: now() - ago, updatedAt: now() - ago / 2 };
    items.set(item.id, item);
  };
  seedDesign("demo-design-1", "Onboarding for a meditation app: three calm screens that end in sign up\n\nPlatform: iPhone app (iOS), frames at 393 × 852.", "review", "agent-mira-ui", 1800);
  seedDesign("demo-design-2", "A dashboard for a small SaaS team: revenue, active users and recent sign-ups at a glance\n\nPlatform: website or web app, desktop frames at 1440 wide.", "review", "agent-kai-ui", 2400);
  seedDesign("demo-design-3", "Checkout for a coffee shop app: cart, delivery and pay\n\nPlatform: iPhone app (iOS), frames at 393 × 852.", "approved", "agent-mira-ui", 5400);
  // One that was cut short, as after a restart mid-design.
  seedDesign("demo-design-4", "Settings for a podcast app: account, downloads and playback\n\nPlatform: iPhone app (iOS), frames at 393 × 852.", "failed", "agent-nova", 3000);
  items.set("demo-design-4", { ...items.get("demo-design-4")!, cover: "", reason: "Polly was closed while this was being made." });

  const snapshot = (): DepartmentsSnapshot => ({
    kinds: [KIND, UI_KIND],
    departments: [...departments.values()],
    jobs: [...jobs.values()],
    items: [...items.values()],
    images: { ready: true, provider: "demo", model: "demo pictures", message: "" },
    motion: false,
    engine: { ready: true, message: "" },
    notes: [...notes.values()],
    progress: [...progress.values()],
  });

  return {
    snapshot: async () => snapshot(),
    async place(kindId, plotId) {
      if ([...departments.values()].some((d) => d.plotId === plotId)) throw new Error("That plot already has a building on it. Pick a free plot.");
      const kind = kindId === UI_KIND.id ? UI_KIND : KIND;
      if ([...departments.values()].some((d) => d.kindId === kind.id)) throw new Error(`There is already a ${kind.name} on the island.`);
      const dept: Department = { id: id("dept"), kindId: kind.id, plotId, name: kind.name, status: "ready", residentIds: kind === UI_KIND ? UI_RESIDENTS : RESIDENTS, grantIds: [], settings: { teamsWithoutAsking: false, maxSeconds: 60 }, createdAt: now() };
      departments.set(dept.id, dept);
      emit({ type: "department.state", department: { ...dept } });
      return dept;
    },
    async remove(deptId) {
      const dept = must(departments.get(deptId), "building");
      const kind = dept.kindId === UI_KIND.id ? UI_KIND : KIND;
      if (kind.builtIn) throw new Error(`The ${kind.name} is part of the office, so it stays.`);
      departments.delete(deptId);
      for (const [k, j] of jobs) if (j.departmentId === deptId) jobs.delete(k);
      for (const [k, i] of items) if (i.departmentId === deptId) items.delete(k);
      emit({ type: "department.removed", id: deptId });
    },
    async setTeamsWithoutAsking(deptId, on) {
      const was = must(departments.get(deptId), "building");
      const dept = { ...was, settings: { ...was.settings, teamsWithoutAsking: on } };
      departments.set(deptId, dept);
      emit({ type: "department.state", department: dept });
      return dept;
    },
    async newJob(deptId, brief, count, options) {
      const dept = must(departments.get(deptId), "building");
      const job: Job = { id: id("job"), departmentId: deptId, from: user, brief, count, status: "making", reason: "", takenAsIs: false, workKind: options?.workKind ?? (dept.kindId === UI_KIND.id ? "design" : "poster"), format: options?.format ?? null, plan: "", createdAt: now(), updatedAt: now() };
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
    async cancel(itemId) {
      const was = must(items.get(itemId), "item");
      if (was.state !== "making") return was;
      timers.get(itemId)?.forEach(clearTimeout);
      timers.delete(itemId);
      const item = { ...was, state: "failed" as const, reason: "Stopped. Nothing was rendered.", updatedAt: now() };
      putItem(item);
      refresh(jobs.get(item.jobId)!);
      return item;
    },
    async archive(itemId) {
      const item = must(items.get(itemId), "item");
      const group = versionsOf(item);
      if (group.some((i) => i.state === "making")) throw new Error("This is still being made. Archive it once it is ready, or stop it first.");
      const at = now();
      for (const i of group) if (i.archivedAt == null) putItem({ ...i, archivedAt: at });
      return items.get(itemId)!;
    },
    async unarchive(itemId) {
      const item = must(items.get(itemId), "item");
      for (const i of versionsOf(item)) if (i.archivedAt != null) putItem({ ...i, archivedAt: null });
      return items.get(itemId)!;
    },
    async deleteItem(itemId) {
      const item = must(items.get(itemId), "item");
      const group = versionsOf(item);
      if (group.some((i) => i.archivedAt == null)) throw new Error("Archive this first. Only archived work can be deleted.");
      for (const i of group) {
        items.delete(i.id);
        progress.delete(i.id);
        for (const [k, note] of notes) if (note.itemId === i.id) (notes.delete(k), stills.delete(k));
        emit({ type: "item.removed", itemId: i.id, departmentId: i.departmentId });
      }
      const job = jobs.get(item.jobId);
      if (job && job.status !== "done" && job.status !== "cancelled") {
        const left = [...items.values()].some((i) => i.jobId === job.id);
        if (!left) putJob({ ...job, status: "cancelled", reason: "Its work was deleted.", updatedAt: now() });
        else {
          jobs.set(job.id, { ...job, count: Math.max(1, job.count - 1) });
          refresh(jobs.get(job.id)!);
        }
      }
      return group.map((i) => i.id);
    },
    async addNote(itemId, draft) {
      const item = must(items.get(itemId), "item");
      const noteId = id("note");
      const report = groupOf(item.kind) === "video" ? demoVideoReport(seedOf(item), secondsOf(item)) : null;
      const known = new Set([...(report?.elements ?? []).map((e) => e.id), ...(report?.scenes ?? []).flatMap((s) => s.elements.map((e) => e.id))]);
      const picked = draft.edit?.element ?? (draft.element && known.has(draft.element) ? draft.element : null);
      const to = draft.to != null && draft.at != null && draft.to - draft.at >= 0.05 ? draft.to : null;
      const element = picked ?? (draft.at !== null && to === null ? (elementAt(report, draft.at, draft)?.id ?? null) : null);
      stills.set(noteId, draft.still || noteStill(item, to != null && draft.at != null ? (draft.at + to) / 2 : draft.at));
      const note: Note = { id: noteId, itemId, at: draft.at, to, x: draft.x, y: draft.y, element, marks: draft.marks ?? [], edit: draft.edit ?? null, reopens: "", still: `${noteId}.png`, text: draft.text, state: "open", createdAt: now() };
      putNote(note, "note.added");
      putItem({ ...item, notes: [...(item.notes ?? []), noteId] });
      return note;
    },
    async changeNote(_itemId, noteId, text) {
      const note = must(notes.get(noteId), "note");
      if (note.versionId || note.state !== "open") throw new Error("This note was already sent back, so it can no longer be changed.");
      const next = { ...note, text: text.trim() };
      putNote(next, "note.updated");
      return next;
    },
    async removeNote(itemId, noteId) {
      const note = must(notes.get(noteId), "note");
      if (note.versionId || note.state !== "open") throw new Error("This note was already sent back, so it can no longer be changed.");
      notes.delete(noteId);
      stills.delete(noteId);
      emit({ type: "note.removed", noteId, itemId });
      const item = items.get(itemId);
      if (item) putItem({ ...item, notes: (item.notes ?? []).filter((n) => n !== noteId) });
    },
    async reopenNote(itemId, noteId) {
      const old = must(notes.get(noteId), "note");
      const item = must(items.get(itemId), "item");
      const target = [...items.values()].filter((i) => i.group === item.group).sort((a, b) => b.version - a.version)[0] ?? item;
      if ([...notes.values()].some((n) => n.reopens === old.id && n.itemId === target.id)) throw new Error("This note is already reopened on the newest version.");
      if (target.state !== "review" && target.state !== "approved") throw new Error("The newest version is still being made. Reopen it once it is ready.");
      const reopened = await this.addNote(target.id, { text: old.text, at: old.at, to: old.to, x: old.x, y: old.y, element: old.element, marks: old.marks, edit: old.edit });
      const next = { ...reopened, reopens: old.id };
      putNote(next, "note.updated");
      return next;
    },
    async file(itemId, part = "main") {
      const item = must(items.get(itemId), "item");
      const s = seedOf(item);
      const group = groupOf(item.kind);
      if (part.startsWith("still:")) {
        const noteId = part.slice("still:".length);
        const made = stills.get(noteId);
        if (made) return made;
        const note = notes.get(noteId);
        const still = note ? noteStill(must(items.get(note.itemId), "item"), note.at) : "";
        stills.set(noteId, still);
        return still;
      }
      const f = jobs.get(item.jobId)?.format;
      if (group === "designs") {
        if (part === "main") throw new Error("A design opens in the design editor.");
        const cover = await demoDesignApi.cover(item.id);
        if (!cover) throw new Error("This design has nothing to show yet.");
        return cover;
      }
      if (group === "posters") return item.kind === "image" ? demoPicture(s) : demoPoster(s, item.brief, f?.width || 1080, f?.height || 1080);
      if (group === "video") return part === "cover" ? demoFrameStill(s, item.brief, 0.9, demoVideoReport(s, secondsOf(item))) : demoVideoUrl(s, item.brief, secondsOf(item));
      throw new Error("This kind of work is no longer made.");
    },
    async report(itemId) {
      const item = must(items.get(itemId), "item");
      return groupOf(item.kind) === "video" && item.file ? demoVideoReport(seedOf(item), secondsOf(item)) : null;
    },
    async signed(itemId) {
      must(items.get(itemId), "item");
      throw new Error("Nothing here opens in a frame.");
    },
    subscribe(onEvent, onOpen) {
      listeners.add(onEvent);
      onOpen();
      return () => void listeners.delete(onEvent);
    },
  };
}
