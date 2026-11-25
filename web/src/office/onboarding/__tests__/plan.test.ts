import { describe, expect, it } from "vitest";
import raw from "../../marketplace/catalog.json";
import type { Catalog } from "../../marketplace/types";
import { FOCUSES, WORKS, addRule, firstAsks, firstName, hasRule, joinNames, suggestedApps, suggestedHires } from "../plan";

const templates = (raw as unknown as Catalog).templates;

describe("office setup suggestions", () => {
  it("names only templates the catalog has, and every work's focus exists", () => {
    const ids = new Set(templates.map((t) => t.id));
    for (const f of FOCUSES) for (const id of f.hires) expect(ids.has(id), id).toBe(true);
    const focus = new Set(FOCUSES.map((f) => f.id));
    for (const w of WORKS) for (const id of w.focus) expect(focus.has(id), id).toBe(true);
  });

  it("takes each area's best agent first, then the seconds, without repeats or hires already made", () => {
    expect(suggestedHires(["code", "inbox"], templates)).toEqual(["software-engineer", "inbox-manager", "qa-engineer", "daily-briefing", "product-manager"]);
    expect(suggestedHires(["code", "inbox"], templates, new Set(["software-engineer"]))[0]).toBe("inbox-manager");
    // Studio work has its own people: no hires for it.
    expect(suggestedHires(["design", "video"], templates)).toEqual([]);
  });

  it("orders the apps by how many picked agents use them", () => {
    const apps = suggestedApps(["software-engineer", "qa-engineer", "product-manager"], templates);
    // Linear: all three. GitHub: two.
    expect(apps.slice(0, 2)).toEqual(["linear", "github"]);
    expect(new Set(apps).size).toBe(apps.length);
  });

  it("adds a rule once, as its own line", () => {
    const one = addRule("", "Use British English.");
    expect(one).toBe("Use British English.");
    expect(addRule(one, "Use British English.")).toBe(one);
    expect(addRule(`${one}\n\n`, "Ask first.")).toBe("Use British English.\nAsk first.");
    expect(hasRule("a\n Ask first. ", "Ask first.")).toBe(true);
  });

  it("suggests first asks from the hires and the focus", () => {
    const asks = firstAsks(["writer"], ["design"], templates);
    expect(asks[0]).toBe(templates.find((t) => t.id === "writer")?.starters[0]);
    expect(asks.some((a) => a.includes("UI Studio"))).toBe(true);
    expect(asks.length).toBeLessThanOrEqual(4);
  });

  it("says names the way people do", () => {
    expect(firstName("  Adithya Vardhan ")).toBe("Adithya");
    expect(joinNames(["Leo"])).toBe("Leo");
    expect(joinNames(["Leo", "Amy"])).toBe("Leo and Amy");
    expect(joinNames(["Leo", "Amy", "Sage"])).toBe("Leo, Amy and Sage");
  });
});
