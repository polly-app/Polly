import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { requireWebkit, webkitGpu } from "../src/page/browser.ts";
import { pageNote } from "../src/page/tools.ts";
import { PROMPTS } from "../src/resources/prompts.ts";
import { devAreasIn, newestFiles, newestRun, placeForms, runListing, scanDevAreas, spotIds } from "../src/resources/read.ts";
import { REPO_ROOT } from "../src/run.ts";

const temps: string[] = [];
afterEach(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "polly-dev-res-"));
  temps.push(d);
  return d;
};

describe("resource readers", () => {
  it("reads place ids from mapModel.ts", () => {
    const src = readFileSync(join(REPO_ROOT, "web/src/office/map/mapModel.ts"), "utf8");
    expect(spotIds(src)).toEqual(["spawn", "plaza", "scooter"]);
    expect(placeForms(src)).toEqual(["entrance:hq", "entrance:<plotId>", "floor:<level>", "tower:<plotId>:<level>"]);
    expect(spotIds("nothing here")).toEqual([]);
  });

  it("finds dev areas, skipping comments", () => {
    expect(devAreasIn('// registerDevArea("no", f)\nregisterDevArea("yes", () => 1);\n * registerDevArea("doc")')).toEqual(["yes"]);
    const areas = scanDevAreas(join(REPO_ROOT, "web", "src")).map((a) => a.area);
    expect(areas).toEqual(expect.arrayContaining(["player", "map", "meeting", "multiplayer", "people", "agents"]));
    expect(areas).not.toContain("test-a");
  });

  it("lists the newest run without making one", () => {
    const root = temp();
    expect(newestRun(root)).toBeNull();
    for (const id of ["20261129-101010", "20261130-090000", "20261130-090000-2", "not-a-run"]) mkdirSync(join(root, id));
    expect(newestRun(root)).toBe(join(root, "20261130-090000-2"));
    const run = join(root, "20261130-090000-2");
    mkdirSync(join(run, "shots"));
    writeFileSync(join(run, "shots", "old.png"), "x");
    writeFileSync(join(run, "shots", "new.png"), "xy");
    writeFileSync(join(run, "shots", "notes.txt"), "x");
    utimesSync(join(run, "shots", "old.png"), new Date(1000), new Date(1000));
    expect(newestFiles(join(run, "shots"), (n) => n.endsWith(".png")).map((f) => f.path.split("/").at(-1))).toEqual(["new.png", "old.png"]);
    const listing = runListing(run);
    expect(listing.shots[0]).toMatchObject({ path: join(run, "shots", "new.png"), bytes: 2 });
    expect(listing.perf).toEqual([]);
  });

  it("expands every check loop into numbered steps", () => {
    expect(PROMPTS.map((p) => p.name)).toEqual(["check_3d_look", "check_3d_perf", "check_acp_agents", "check_multiplayer"]);
    const look = PROMPTS[0].text({ place: "floor:28" });
    expect(look).toContain('go_to({ place: "floor:28" })');
    expect(look).toMatch(/^Check .*\n1\. /);
    expect(PROMPTS[3].text({ bots: "5" })).toContain("peers_add({ count: 5 })");
    expect(PROMPTS[3].text({})).toContain("peers_add({ count: 3 })");
  });
});

describe("webkit pages", () => {
  it("names the GPU path from the renderer and the install command when missing", () => {
    expect(webkitGpu("Apple M3 Pro")).toBe("metal");
    expect(webkitGpu("Apple GPU")).toBe("metal");
    expect(webkitGpu("llvmpipe")).toBe("swiftshader");
    expect(() => requireWebkit("/no/such/webkit")).toThrow(/pnpm exec playwright-core install webkit/);
    expect(() => requireWebkit("")).toThrow(/not installed\. Run/);
    expect(pageNote({ engine: "webkit", gpu: "metal" })).toMatch(/WebKit.*no fake mic/);
    expect(pageNote({ engine: "webkit", gpu: "swiftshader" })).toMatch(/perf and benchmark refuse/);
    expect(pageNote({ engine: "chrome", gpu: "metal" })).toBe("headless Chrome, ANGLE Metal");
  });
});
