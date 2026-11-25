import { describe, expect, it } from "vitest";
import { layerRows, pageBox, pageBounds, previewCamera, previewPage } from "../../design/CanvasPreview";
import { SAMPLE_SELECTED, sampleCanvas } from "../../design/sampleCanvas";
import { type DepartmentsData, fromSnapshot } from "../departmentState";
import { DESIGN_STATE_WORD, shownDesign } from "../interior/designScreen";
import type { Department, Item, Job } from "../types";

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id,
  jobId: "j-own",
  departmentId: "ui",
  kind: "design",
  brief: id,
  group: id,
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

const job = (id: string, team: string | null): Job => ({
  id,
  departmentId: "ui",
  from: team ? { kind: "team", id: team, name: team, agentId: "" } : { kind: "user", id: "you", name: "You", agentId: "" },
  brief: "",
  count: 1,
  status: "done" as Job["status"],
  reason: "",
  takenAsIs: false,
  createdAt: 0,
  updatedAt: 0,
});

function dataWith(items: Item[]): DepartmentsData {
  const data = fromSnapshot({ kinds: [], departments: [], jobs: [], items, images: { ready: true, provider: "", model: "", message: "" }, motion: false });
  return {
    ...data,
    departments: { ui: { id: "ui" } as Department },
    jobs: { "j-own": job("j-own", null), "j-team": job("j-team", "launch"), "j-other": job("j-other", "growth") },
  };
}

describe("the Designs wall screen's canvas", () => {
  it("shows the most recently updated canvas on a studio floor, its newest version", () => {
    const data = dataWith([
      item("a", { updatedAt: 10 }),
      item("b", { updatedAt: 30, state: "making" }),
      item("b2", { group: "b", version: 2, updatedAt: 40, state: "approved" }),
      item("c", { updatedAt: 20 }),
    ]);
    expect(shownDesign(data, "ui")?.id).toBe("b2");
  });

  it("shows a team's own canvas on its floor, and the studio's own canvases elsewhere first", () => {
    const data = dataWith([item("own", { updatedAt: 10 }), item("team", { jobId: "j-team", updatedAt: 50 }), item("other", { jobId: "j-other", updatedAt: 60 })]);
    expect(shownDesign(data, "ui", "launch")?.id).toBe("team");
    expect(shownDesign(data, "ui", "growth")?.id).toBe("other");
    expect(shownDesign(data, "ui", null)?.id).toBe("own");
    // A studio floor with only teams' canvases still shows one.
    expect(shownDesign(dataWith([item("team", { jobId: "j-team", updatedAt: 5 })]), "ui")?.id).toBe("team");
  });

  it("has nothing to show on an empty floor (the sample shows, F opens the designs)", () => {
    expect(shownDesign(dataWith([]), "ui")).toBeNull();
    expect(shownDesign(dataWith([item("own")]), "ui", "launch")).toBeNull();
    expect(shownDesign(dataWith([item("own")]), "nowhere")).toBeNull();
  });

  it("passes over failed and archived files while there is anything else", () => {
    const data = dataWith([item("ok", { updatedAt: 1 }), item("failed", { state: "failed", updatedAt: 9 }), item("gone", { updatedAt: 99, archivedAt: 100 } as Partial<Item>)]);
    expect(shownDesign(data, "ui")?.id).toBe("ok");
    expect(shownDesign(dataWith([item("failed", { state: "failed" })]), "ui")?.id).toBe("failed");
    expect(shownDesign(dataWith([item("gone", { archivedAt: 1 } as Partial<Item>)]), "ui")).toBeNull();
  });

  it("says each state in words", () => {
    expect(DESIGN_STATE_WORD.review).toBe("Waiting for you");
    expect(DESIGN_STATE_WORD.making).toBe("Being made");
    expect(DESIGN_STATE_WORD.approved).toBe("Approved");
  });
});

describe("the staged sample canvas", () => {
  const doc = sampleCanvas();
  const page = previewPage(doc)!;

  it("is a few interface pieces with the primary button selected", () => {
    expect(page.children.map((id) => doc.nodes[id].name)).toEqual(["Weekly activity", "Buttons", "Text field", "Members"]);
    expect(doc.nodes[SAMPLE_SELECTED]?.name).toBe("Primary button");
    expect(pageBox(doc, SAMPLE_SELECTED)).toEqual({ x: 404, y: 24, w: 212, h: 44 });
  });

  it("fits the page into the screen's canvas with room for the frame names", () => {
    const box = pageBounds(doc, page)!;
    const cam = previewCamera(doc, page, 580, 512);
    expect(cam.zoom).toBeGreaterThan(0.5);
    expect(cam.zoom).toBeLessThanOrEqual(1);
    expect(box.x * cam.zoom + cam.x).toBeGreaterThanOrEqual(0);
    expect(box.y * cam.zoom + cam.y).toBeGreaterThanOrEqual(15);
    expect((box.x + box.w) * cam.zoom + cam.x).toBeLessThanOrEqual(580);
  });

  it("lists layers top of the stack first, opening the way to the selected one", () => {
    const rows = layerRows(doc, page, SAMPLE_SELECTED);
    expect(doc.nodes[rows[0].id].name).toBe("Members");
    const at = rows.findIndex((r) => r.id === SAMPLE_SELECTED);
    expect(at).toBeGreaterThan(0);
    expect(rows[at].depth).toBe(1);
    expect(layerRows(doc, page, null, 5)).toHaveLength(5);
  });
});
