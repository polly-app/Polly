import { describe, expect, it } from "vitest";
import { cardsOf, focusOrder, layoutCanvas, trayOf } from "../canvasLayout";
import { createDemoApi, demoPicture } from "../demo";
import { departmentParts, EMPTY_DEPARTMENTS, fromSnapshot, readDepartmentEvent, reduce, waitingCount } from "../departmentState";
import { latestOf } from "../latest";
import { freePlots, freeTowers, nearestPlot, OFFERED_PLOTS, PLOTS, plotById } from "../plots";
import { interiorLook, towerBuildingAt } from "../interior/towerBuilding";
import { isDeptAskId, type Item, type Job } from "../types";
import { MEDIA_STATE_WORD, mediaTitle, shownMedia } from "../interior/mediaScreen";
import { worksOf } from "../work";
import { LOTS } from "../../world/city";
import { bannerSpots, buildDressing, buildVacancy, landmarkSpot, PENCIL, pencilParts, totemSpot } from "../world/departmentGeometry";

const job = (id: string, patch: Partial<Job> = {}): Job => ({
  id,
  departmentId: "d1",
  from: { kind: "user", id: "", name: "", agentId: "" },
  brief: `brief ${id}`,
  count: 2,
  status: "review",
  reason: "",
  takenAsIs: false,
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});

const item = (id: string, jobId: string, patch: Partial<Item> = {}): Item => ({
  id,
  jobId,
  departmentId: "d1",
  kind: "image",
  brief: "b",
  group: id,
  version: 1,
  versionOf: null,
  file: `${id}.png`,
  state: "review",
  comment: "",
  reason: "",
  madeBy: "",
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});

describe("plots", () => {
  it("are the towers around the HQ, with stable ids and plain names", () => {
    expect(PLOTS.length).toBe(LOTS.length - 1);
    expect(PLOTS.some((p) => p.lot.style === "hq")).toBe(false);
    expect(new Set(PLOTS.map((p) => p.id)).size).toBe(PLOTS.length);
    for (const p of PLOTS) {
      expect(p.id).toMatch(/^plot-tower-\d+$/);
      expect(p.name).toMatch(/tower, (north|south|east|west|north-east|north-west|south-east|south-west) · \d+ m$/);
      // The door is in front of the tower, on its entrance plaza.
      const ahead = (p.door.x - p.x) * Math.sin(p.ry) + (p.door.z - p.z) * Math.cos(p.ry);
      expect(ahead).toBeGreaterThan(p.lot.d / 2);
    }
  });

  it("are free until a department moves in", () => {
    expect(freePlots([]).map((p) => p.id)).toEqual(PLOTS.map((p) => p.id));
    expect(freePlots([{ plotId: "plot-tower-1" }]).map((p) => p.id)).not.toContain("plot-tower-1");
    expect(freePlots(PLOTS.map((p) => ({ plotId: p.id })))).toEqual([]);
    expect(plotById("plot-nope")).toBeUndefined();
  });

  it("finds the tower whose door the player stands at", () => {
    const one = PLOTS[0];
    expect(nearestPlot(one.door.x + 2, one.door.z - 1, 11)?.id).toBe(one.id);
    expect(nearestPlot(0, 0, 11)).toBeNull();
  });
});

describe("canvas layout", () => {
  it("groups versions of one result into a card, newest first", () => {
    const a = item("a", "j1", { state: "commented", createdAt: 1 });
    const a2 = item("a2", "j1", { group: "a", version: 2, versionOf: "a", createdAt: 3 });
    const b = item("b", "j1", { createdAt: 2 });
    const cards = cardsOf([a2, b, a]);
    expect(cards.map((c) => c.group)).toEqual(["a", "b"]);
    expect(cards[0].versions.map((v) => v.id)).toEqual(["a2", "a"]);
    expect(cards[0].newest.id).toBe("a2");
    expect(latestOf([a, a2, b]).map((i) => i.id)).toEqual(["a2", "b"]);
  });

  it("puts open jobs first, newest first, with ghosts for results not started", () => {
    const done = job("done", { status: "done", createdAt: 5 });
    const making = job("making", { status: "making", count: 3, createdAt: 2 });
    const review = job("review", { createdAt: 3 });
    const items = [item("m1", "making", { state: "making" }), item("r1", "review"), item("r2", "review", { state: "approved" }), item("d1", "done", { state: "approved" })];
    const rows = layoutCanvas([done, making, review], items);
    expect(rows.map((r) => r.job.id)).toEqual(["review", "making", "done"]);
    expect(rows[1].ghosts).toBe(2);
    expect(rows[0].waiting).toBe(1);
    expect(focusOrder(rows).map((c) => c.group)).toEqual(["r1", "r2", "m1", "d1"]);
  });

  it("lists the review tray oldest first", () => {
    const rows = layoutCanvas([job("j")], [item("x", "j", { updatedAt: 9 }), item("y", "j", { updatedAt: 4 }), item("z", "j", { state: "approved" })]);
    expect(trayOf(rows).map((t) => t.card.group)).toEqual(["y", "x"]);
  });
});

describe("department state", () => {
  const snap = {
    kinds: [],
    departments: [{ id: "d1", kindId: "k", plotId: "plot-west", name: "Studio", status: "ready" as const, residentIds: [], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 1 }],
    jobs: [job("j1")],
    items: [item("i1", "j1"), item("i2", "j1", { state: "approved" })],
    images: { ready: true, provider: "fake", model: "m", message: "" },
    motion: false,
  };

  it("reads only its own, well-formed events", () => {
    expect(readDepartmentEvent({ type: "agent.updated" })).toBeNull();
    expect(readDepartmentEvent({ type: "item.state" })).toBeNull();
    expect(readDepartmentEvent({ type: "item.state", item: { id: "x" } })).not.toBeNull();
    expect(readDepartmentEvent({ type: "department.removed", id: "d1" })).not.toBeNull();
  });

  it("applies events and drops a removed department's jobs and items", () => {
    let data = fromSnapshot(snap);
    expect(waitingCount(data, "d1")).toBe(1);
    data = reduce(data, { type: "item.state", item: item("i1", "j1", { state: "approved" }) });
    expect(waitingCount(data, "d1")).toBe(0);
    data = reduce(data, { type: "department.removed", id: "d1" });
    expect(data.departments).toEqual({});
    expect(departmentParts(data, "d1")).toEqual({ jobs: [], items: [] });
    expect(reduce(EMPTY_DEPARTMENTS, { type: "job.state", job: job("j9") }).jobs.j9.id).toBe("j9");
  });

  it("knows the studio's asks in Needs you", () => {
    expect(isDeptAskId("deptreview-job-1")).toBe(true);
    expect(isDeptAskId("deptjob-job-1")).toBe(true);
    expect(isDeptAskId("appask-1")).toBe(false);
  });
});

describe("demo", () => {
  it("runs a job, a comment and an approval in memory", async () => {
    const demo = createDemoApi(0);
    const events: string[] = [];
    demo.subscribe((e) => events.push(e.type), () => {}, () => {});
    const snap = await demo.snapshot();
    // The Media Studio and the UI Studio.
    expect(snap.departments.map((d) => d.name).sort()).toEqual(["Media Studio", "UI Studio"]);
    expect(snap.items.filter((i) => i.kind === "design").map((i) => i.id).sort()).toEqual(["demo-design-1", "demo-design-2", "demo-design-3", "demo-design-4"]);
    const dept = snap.departments.find((d) => d.name === "Media Studio")!;
    const made = await demo.newJob(dept.id, "a kite", 2);
    await new Promise((r) => setTimeout(r, 10));
    const items = (await demo.snapshot()).items.filter((i) => i.jobId === made.id);
    expect(items.map((i) => i.state)).toEqual(["review", "review"]);
    const v2 = await demo.comment(items[0].id, "bluer");
    expect(v2.versionOf).toBe(items[0].id);
    expect(v2.version).toBe(2);
    await expect(demo.place("demo-studio", "plot-north")).rejects.toThrow(/already a Media Studio/);
    expect(events).toContain("item.state");
    expect(demoPicture("x")).toMatch(/^data:image\/svg\+xml/);
  });

  it("makes a design job in the UI Studio and sends a design back as a copied version", async () => {
    const demo = createDemoApi(0);
    const ui = (await demo.snapshot()).departments.find((d) => d.name === "UI Studio")!;
    const job = await demo.newJob(ui.id, "a settings screen", 1);
    expect(job.workKind).toBe("design");
    const v2 = await demo.comment("demo-design-1", "make the buttons bigger");
    expect(v2.kind).toBe("design");
    expect(v2.versionOf).toBe("demo-design-1");
    await expect(demo.place("demo-ui-studio", "plot-north")).rejects.toThrow(/already a UI Studio/);
  });
});

describe("geometry", () => {
  it("keeps a dressing and every vacancy sign inside the triangle budget", () => {
    let vacancies = 0;
    for (const p of PLOTS) {
      const studio = buildDressing("studio", "purple", p.lot);
      const workshop = buildDressing("workshop", "yellow", p.lot);
      expect(studio.triangles).toBeLessThan(3000);
      expect(workshop.triangles).toBeLessThan(3000);
      if (p === PLOTS[0]) console.info(`[budget] studio dressing ${studio.triangles} triangles, workshop ${workshop.triangles}`);
      vacancies += buildVacancy(p.lot).triangles;
    }
    console.info(`[budget] ${PLOTS.length} vacancy signs ${vacancies} triangles`);
    expect(vacancies).toBeLessThan(3000);
  });

  it("hangs banners on the facade, beside the canopy, and keeps the sign and landmark off the tower", () => {
    for (const p of PLOTS) {
      const spots = bannerSpots(p.lot);
      expect(spots).toHaveLength(2);
      for (const s of spots) expect(Math.abs(s.x)).toBeGreaterThan(3);
      const t = totemSpot(p.lot);
      expect(t.z).toBeGreaterThan(p.lot.d / 2 + 4);
      const l = landmarkSpot(p.lot);
      expect(Math.abs(l.x)).toBeGreaterThan(p.lot.w / 2 + 4);
    }
  });
});

describe("the studio's pencil", () => {
  it("is a real pencil's shape: slender, upright, every face turned outwards, paint scalloped at the cut", () => {
    const { paint, wood, lead } = pencilParts();
    // About 18 times as long as it is wide across the flats.
    const width = PENCIL.R * 2 * Math.cos(Math.PI / 6);
    expect((PENCIL.eraser + PENCIL.ferrule + PENCIL.body + PENCIL.cone) / width).toBeGreaterThan(15);
    for (const g of [paint, wood, lead]) {
      const pos = g.attributes.position.array;
      for (let i = 0; i < pos.length; i += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from(pos.slice(i, i + 9));
        const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
        const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const c = [(ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3];
        // Facing away from the axis (or up, at the very tip).
        expect(n[0] * c[0] + n[2] * c[2] + (Math.hypot(c[0], c[2]) < 0.02 ? n[1] : 0)).toBeGreaterThan(-1e-9);
      }
    }
    // The paint reaches higher at a flat's middle than at its corners.
    const ys = Array.from(paint.attributes.position.array).filter((_, i) => i % 3 === 1);
    const top = Math.max(...ys);
    expect(top).toBeGreaterThan(PENCIL.body + 0.2);
    expect(Math.min(...ys.filter((y) => y > 1))).toBeCloseTo(PENCIL.body, 3);
  });
});

describe("the kit in the web", () => {
  it("never names a kind of department", () => {
    // Requirement 1.2: the web draws and runs departments from config only.
    const sources = import.meta.glob("../../../**/*.{ts,tsx,css}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const hits = Object.entries(sources)
      .filter(([path, text]) => !path.includes("__tests__") && text.includes("design" + "-studio"))
      .map(([path]) => path);
    expect(hits).toEqual([]);
  });
});

describe("the media wall's screens", () => {
  it("show the piece updated last, the studio's own before a team's, and the team's on its floor", () => {
    const at = (id: string, job: string, over: Partial<Item> = {}) => item(id, job, { group: id, ...over });
    const data = fromSnapshot({
      kinds: [],
      departments: [{ id: "d1", kindId: "k", plotId: "plot-tower-1", name: "Studio", status: "ready", residentIds: [], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 1 }],
      jobs: [job("j1", { status: "review" }), job("j2", { status: "review", from: { kind: "team", id: "t1", name: "Launch", agentId: "lead" } })],
      items: [
        at("old", "j1", { updatedAt: 2 }),
        at("new", "j1", { updatedAt: 5 }),
        at("gone", "j1", { updatedAt: 9, archivedAt: 9 }),
        at("broke", "j1", { updatedAt: 8, state: "failed", file: "" }),
        at("team", "j2", { updatedAt: 7 }),
        at("v", "j1", { kind: "video", updatedAt: 3 }),
        at("song", "j1", { kind: "audio", updatedAt: 20 }),
      ],
      images: { ready: true, provider: "fake", model: "m", message: "" },
      motion: false,
    });
    // Archived and failed ones are passed over; a team's work only on its own floor.
    expect(shownMedia(data, "d1", "posters")?.id).toBe("new");
    expect(shownMedia(data, "d1", "posters", "t1")?.id).toBe("team");
    expect(shownMedia(data, "d1", "video")?.id).toBe("v");
    expect(shownMedia(data, "d1", "video", "t1")).toBeNull();
    expect(shownMedia(data, "nope", "posters")).toBeNull();
    // An old sound is in no group, so no screen or list shows it.
    expect(worksOf(data, "d1", "video").map((w) => w.group)).toEqual(["v"]);
    expect(mediaTitle("Launch poster for the spring release: bold headline, the island at dawn")).toBe("Launch poster for the spring release");
    expect(MEDIA_STATE_WORD.review).toBe("Waiting for you");
  });
});

describe("a department's tower inside", () => {
  it("offers only towers that can be walked into, and keeps every tower on the island", () => {
    expect(OFFERED_PLOTS.length).toBeGreaterThanOrEqual(6);
    expect(OFFERED_PLOTS.every((p) => p.interior && (p.lot.style === "chamfer" || p.lot.style === "setback"))).toBe(true);
    expect(PLOTS.filter((p) => p.lot.style === "round" || p.lot.style === "tiers").every((p) => !p.interior)).toBe(true);
    expect(freeTowers([{ plotId: OFFERED_PLOTS[0].id }]).map((p) => p.id)).not.toContain(OFFERED_PLOTS[0].id);
  });

  it("reads a kind's interior look from its config, leaving out what it does not know", () => {
    const look = interiorLook({ id: "k", look: { model: "studio", accent: "purple", sign: "S", interior: { palette: { sofa: "#c8674e", wall: "plaster" }, furniture: { storage: "bookcase", lounge: "throne" } } } });
    expect(look.palette).toEqual({ sofa: "#c8674e" });
    expect(look.furniture.storage).toBe("bookcase");
    expect(look.furniture.lounge).toBe("sofa");
    expect(interiorLook({ id: "k", look: { model: "studio", accent: "purple", sign: "S" } }).palette).toEqual({});
    // The wall screens: the Media Studio's unless the kind says Designs (no posters wall then).
    expect(look.wall).toBe("media");
    expect(interiorLook({ id: "k", look: { model: "studio", accent: "purple", sign: "S", wall: "designs" } }).wall).toBe("designs");
  });

  it("gives a taken tower a building only when it can be walked into, the same one each time", () => {
    const kind = { id: "k", look: { model: "studio" as const, accent: "purple" as const, sign: "S" } } as never;
    const dept = (plotId: string) => ({ id: "d1", kindId: "k", plotId, name: "Studio", status: "ready" as const, residentIds: [], grantIds: [], settings: { teamsWithoutAsking: false }, createdAt: 1 });
    const data = (plotId: string) => ({ kinds: [kind], departments: { d1: dept(plotId) }, jobs: {}, items: {}, images: { ready: true, provider: "", model: "", message: "" }, motion: false }) as never;
    const inside = OFFERED_PLOTS[0].id;
    const b = towerBuildingAt(data(inside), inside);
    expect(b?.deptId).toBe("d1");
    expect(towerBuildingAt(data(inside), inside)).toBe(b);
    const round = PLOTS.find((p) => !p.interior)!.id;
    expect(towerBuildingAt(data(round), round)).toBeNull();
  });
});
