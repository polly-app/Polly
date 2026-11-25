import { describe, expect, it } from "vitest";
import { createDemoApi } from "../demo";
import { briefText, designTitle, keeps, makerOf, platformOf, versionsOf } from "../designs/designFiles";
import { type DepartmentsData, fromSnapshot, readDepartmentEvent, reduce, waitingCount } from "../departmentState";
import { designWall, mediaWall } from "../interior/screenLayout";
import { shownDesign } from "../interior/designScreen";
import type { Department, DepartmentKind, Item } from "../types";
import { GROUP_KIND, GROUP_WORD, GROUPS, groupOf, KIND_WORD, worksOf } from "../work";

const item = (over: Partial<Item>): Item => ({
  id: "i1",
  jobId: "j1",
  departmentId: "d1",
  kind: "design",
  brief: "Onboarding",
  group: "i1",
  version: 1,
  versionOf: null,
  file: "",
  state: "review",
  comment: "",
  reason: "",
  madeBy: "",
  createdAt: 0,
  updatedAt: 0,
  ...over,
});

describe("UI Studio work", () => {
  it("puts designs in their own group, outside the media wall's four", () => {
    expect(groupOf("design")).toBe("designs");
    expect(GROUPS).not.toContain("designs");
    expect(GROUP_KIND.designs).toBe("design");
    expect(GROUP_WORD.designs.many).toBe("designs");
    expect(KIND_WORD.design).toBe("design");
  });

  it("draws one 16:9 Designs screen as large as the spot allows", () => {
    const [s] = designWall(4.8, 2.7);
    expect(s.group).toBe("designs");
    expect(s.w / s.h).toBeCloseTo(16 / 9);
    expect(s.w).toBeCloseTo(4.8);
    const [low] = designWall(4.8, 2);
    expect(low.h).toBeCloseTo(2);
    expect(low.w).toBeLessThan(4.8);
    expect(mediaWall(4.8, 2.7)).toHaveLength(1);
  });

  it("titles a design by its brief's first line", () => {
    expect(designTitle("Checkout for a coffee app\n\nPlatform: iPhone")).toBe("Checkout for a coffee app");
    expect(designTitle("   ")).toBe("Untitled design");
    expect(designTitle("x".repeat(120)).length).toBeLessThanOrEqual(90);
  });

  it("lists every version of a design, newest first", () => {
    const items = {
      a: item({ id: "a", group: "a", version: 1 }),
      b: item({ id: "b", group: "a", version: 3 }),
      c: item({ id: "c", group: "a", version: 2 }),
      d: item({ id: "d", group: "d" }),
    };
    expect(versionsOf(items, items.c).map((i) => i.id)).toEqual(["b", "c", "a"]);
  });

  it("sends work back to its maker, else whoever owns its job", () => {
    const dept = { residentIds: ["nova", "mira"] } as Department;
    const kind = { residents: [{ name: "Nova" }, { name: "Mira" }] } as DepartmentKind;
    expect(makerOf(dept, kind, item({ madeBy: "mira" }), () => undefined)).toBe("Mira");
    expect(makerOf(dept, kind, item({ madeBy: "mira" }), () => "Mira B")).toBe("Mira B");
    expect(makerOf(dept, kind, item({ madeBy: "" }), () => undefined, "nova")).toBe("Nova");
    expect(makerOf(dept, kind, item({ madeBy: "" }), () => undefined)).toBe("the designer");
  });

  it("reads the platform a brief names and filters designs", () => {
    expect(platformOf("A screen\n\nPlatform: iPhone app (iOS), frames at 393 × 852.")).toBe("iPhone");
    expect(platformOf("Platform: website or web app")).toBe("Web");
    expect(platformOf("no platform")).toBe("");
    expect(briefText("Checkout\n\nPlatform: Android app")).toBe("Checkout");
    const one = item({ state: "review", brief: "Checkout flow" });
    expect(keeps("waiting", one, "")).toBe(true);
    expect(keeps("approved", one, "")).toBe(false);
    expect(keeps("all", one, "check")).toBe(true);
    expect(keeps("all", one, "pricing")).toBe(false);
    expect(keeps("making", item({ state: "commented" }), "")).toBe(true);
  });
});

describe("archived designs", () => {
  const dataOf = async () => {
    const demo = createDemoApi(0);
    let data: DepartmentsData = fromSnapshot(await demo.snapshot());
    demo.subscribe(
      (raw) => {
        const e = readDepartmentEvent(raw);
        if (e) data = reduce(data, e);
      },
      () => {},
      () => {},
    );
    const ui = Object.values(data.departments).find((d) => d.name === "UI Studio")!;
    return { demo, ui, data: () => data };
  };

  it("leaves archived results out of the lists and the wall, and lists them on their own", async () => {
    const { demo, ui, data } = await dataOf();
    const waiting = () => worksOf(data(), ui.id, "designs").filter((w) => w.newest.state === "review").map((w) => w.newest.id);
    expect(waiting().sort()).toEqual(["demo-design-1", "demo-design-2"]);
    const waitingBefore = waitingCount(data(), ui.id);
    // A sent-back design has two versions: archiving one archives the result.
    const v2 = await demo.comment("demo-design-1", "darker");
    expect(v2.state).toBe("making");
    await expect(demo.archive(v2.id)).rejects.toThrow(/still being made/);
    await new Promise((r) => setTimeout(r, 10));
    await demo.archive("demo-design-1");
    expect(Object.values(data().items).filter((i) => i.group === "demo-design-1").every((i) => i.archivedAt != null)).toBe(true);
    expect(worksOf(data(), ui.id, "designs").map((w) => w.group)).not.toContain("demo-design-1");
    expect(worksOf(data(), ui.id, "designs", null, "only").map((w) => w.group)).toEqual(["demo-design-1"]);
    expect(worksOf(data(), ui.id, "designs", null, "all")).toHaveLength(4);
    expect(waiting()).not.toContain("demo-design-1");
    expect(shownDesign(data(), ui.id)?.group).not.toBe("demo-design-1");
    expect(waitingCount(data(), ui.id)).toBeLessThanOrEqual(waitingBefore);

    await demo.unarchive("demo-design-1");
    expect(worksOf(data(), ui.id, "designs").map((w) => w.group)).toContain("demo-design-1");
  });

  it("deletes only archived results, every version, for good", async () => {
    const { demo, ui, data } = await dataOf();
    await expect(demo.deleteItem("demo-design-2")).rejects.toThrow(/Archive this first/);
    await demo.archive("demo-design-2");
    expect(await demo.deleteItem("demo-design-2")).toEqual(["demo-design-2"]);
    expect(data().items["demo-design-2"]).toBeUndefined();
    expect(worksOf(data(), ui.id, "designs", null, "all").map((w) => w.group)).not.toContain("demo-design-2");
    // Its job had nothing else, so it is cancelled.
    expect(Object.values(data().jobs).find((j) => j.brief.startsWith("A dashboard for a small SaaS"))?.status).toBe("cancelled");
  });

  it("reads and applies the removal event", () => {
    expect(readDepartmentEvent({ type: "item.removed", itemId: "i1" })).toEqual({ type: "item.removed", itemId: "i1" });
    expect(readDepartmentEvent({ type: "item.removed" })).toBeNull();
    const base = reduce(reduce(fromSnapshot({ kinds: [], departments: [], jobs: [], items: [item({})], images: { ready: true, provider: "", model: "", message: "" }, motion: false }), { type: "note.added", note: { id: "n1", itemId: "i1", at: null, x: 0, y: 0, element: null, still: "", text: "x", state: "open", createdAt: 0 } }), { type: "item.removed", itemId: "i1" });
    expect(base.items).toEqual({});
    expect(base.notes).toEqual({});
    expect(keeps("archived", item({ archivedAt: 5 }), "onb")).toBe(true);
  });
});
