import { describe, expect, it } from "vitest";
import { briefText, designTitle, keeps, makerOf, platformOf, versionsOf } from "../designs/designFiles";
import { designWall, mediaWall } from "../interior/screenLayout";
import type { Department, DepartmentKind, Item } from "../types";
import { GROUP_KIND, GROUP_WORD, GROUPS, groupOf, KIND_WORD } from "../work";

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
    expect(mediaWall(4.8, 2.7)).toHaveLength(4);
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
