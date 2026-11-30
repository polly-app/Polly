import { describe, expect, it } from "vitest";
import { chromeArgs } from "../src/page/browser.ts";
import { hookWords } from "../src/page/hook.ts";
import { rgbToY4m, toneWav } from "../src/page/media.ts";
import { getPath, jsonEqual, keysOffset, lookPixels, parseStep, parseSteps, steerKeys } from "../src/page/steps.ts";
import { joinQuery, officeUrl } from "../src/page/tools.ts";

describe("do steps", () => {
  it("parses every step kind", () => {
    expect(parseStep({ key: "Tab" })).toEqual({ kind: "key", key: "Tab" });
    expect(parseStep({ key: "KeyT", ms: 2000 })).toEqual({ kind: "hold", key: "KeyT", ms: 2000 });
    expect(parseStep({ walkTo: { x: 1, z: -2 } })).toEqual({ kind: "walkTo", x: 1, z: -2, timeoutMs: 10_000 });
    expect(parseStep({ walkTo: { x: 1, z: 2, timeoutMs: 3000 } })).toMatchObject({ timeoutMs: 3000 });
    expect(parseStep({ look: { at: { x: 3, z: 4 } } })).toEqual({ kind: "look", at: { x: 3, z: 4 } });
    expect(parseStep({ look: { at: [3, 4] } })).toEqual({ kind: "look", at: { x: 3, z: 4 } });
    expect(parseStep({ look: { at: "person:theo" } })).toEqual({ kind: "look", at: "person:theo" });
    expect(parseStep({ click: { selector: "[data-hub-section=meetings]" } })).toEqual({ kind: "click", selector: "[data-hub-section=meetings]" });
    expect(parseStep({ type: { text: "hello" } })).toEqual({ kind: "type", text: "hello" });
    expect(parseStep({ wait: { ms: 800 } })).toEqual({ kind: "wait", ms: 800 });
    expect(parseStep({ wait: { until: { area: "meeting", path: "phase", equals: "running" }, timeoutMs: 5000 } })).toEqual({
      kind: "waitUntil",
      area: "meeting",
      path: "phase",
      equals: "running",
      timeoutMs: 5000,
    });
    expect(parseStep({ wait: { until: { area: "tablet", path: "open", equals: true } } })).toMatchObject({ timeoutMs: 10_000 });
  });

  it("refuses bad steps in words", () => {
    expect(() => parseStep({ jump: true })).toThrow(/unknown step with keys jump/);
    expect(() => parseStep("Tab")).toThrow(/not an object/);
    expect(() => parseStep({ key: "" })).toThrow(/bad key step/);
    expect(() => parseStep({ key: "KeyT", ms: 0 })).toThrow(/bad hold step/);
    expect(() => parseStep({ key: "KeyT", ms: -5 })).toThrow(/bad hold step/);
    expect(() => parseStep({ walkTo: { x: 1 } })).toThrow(/bad walkTo step.*walkTo\.z/);
    expect(() => parseStep({ walkTo: { x: 1, z: 2 }, extra: 1 })).toThrow(/bad walkTo step/);
    expect(() => parseStep({ wait: { ms: 10, until: {} } })).toThrow(/bad wait step/);
    expect(() => parseStep({ wait: { until: { area: "meeting" } } })).toThrow(/bad wait step/);
    expect(() => parseStep({ click: {} })).toThrow(/bad click step/);
  });

  it("names the first bad step, 1-based", () => {
    expect(() => parseSteps([{ key: "Tab" }, { wait: { ms: "soon" } }])).toThrow(/^step 2: bad wait step/);
    expect(() => parseSteps([])).toThrow(/No steps/);
    expect(parseSteps([{ key: "Tab" }, { wait: { ms: 800 } }])).toHaveLength(2);
  });

  it("reads paths and compares JSON", () => {
    const v = { phase: "running", people: [{ id: "a" }], n: 0 };
    expect(getPath(v, "phase")).toBe("running");
    expect(getPath(v, "people.0.id")).toBe("a");
    expect(getPath(v, "missing.x")).toBeUndefined();
    expect(getPath(v, "")).toBe(v);
    expect(jsonEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(jsonEqual([1], { 0: 1 })).toBe(false);
    expect(jsonEqual(0, false)).toBe(false);
  });

  it("steers with the movement keys", () => {
    expect(steerKeys(0, 0)).toEqual(["KeyW"]);
    expect(steerKeys(0.3, 0)).toEqual(["KeyW"]);
    expect(steerKeys(Math.PI / 4, 0)).toEqual(["KeyW", "KeyA"]); // larger yaw is to the left
    expect(steerKeys(-Math.PI / 2, 0)).toEqual(["KeyD"]);
    expect(steerKeys(Math.PI, 0.1)).toEqual(["KeyS"]); // behind: walk back toward the camera
    expect(steerKeys(2.5, -3)).toEqual(["KeyW", "KeyD"]); // wraps across ±π
    expect(keysOffset(["KeyA", "KeyS"])).toBeCloseTo((3 * Math.PI) / 4);
    expect(keysOffset([])).toBeNull();
  });

  it("turns angles into mouse pixels", () => {
    expect(lookPixels(0)).toBe(0);
    expect(lookPixels(0.24)).toBe(-100);
    expect(lookPixels(-0.24)).toBe(100);
    expect(Math.abs(lookPixels(2 * Math.PI))).toBe(0);
  });
});

describe("page", () => {
  it("builds the office URL", () => {
    expect(officeUrl("http://localhost:5181/", { url: "http://127.0.0.1:5000", token: "t-1" }, "?perf")).toBe(
      "http://localhost:5181/office.html?skipIntro&dev&backend=http%3A%2F%2F127.0.0.1%3A5000&token=t-1&perf",
    );
    expect(officeUrl("http://localhost:5173", null)).toBe("http://localhost:5173/office.html?skipIntro&dev");
  });

  it("joins the shared office on the local server", () => {
    expect(joinQuery({ server: "http://localhost:8787" }, "join=ABCD2345")).toBe("join=ABCD2345&server=http%3A%2F%2Flocalhost%3A8787");
    expect(() => joinQuery(null, null)).toThrow(/office_share first/);
  });

  it("launches Chrome with the probe's flags", () => {
    const a = chromeArgs("metal", { wav: "/m/t.wav", y4m: "/m/c.y4m" });
    expect(a).toContain("--use-angle=metal");
    expect(a).toContain("--use-file-for-fake-audio-capture=/m/t.wav");
    expect(a).toContain("--use-file-for-fake-video-capture=/m/c.y4m");
    expect(a).toContain("--disable-features=AudioServiceOutOfProcess");
    expect(chromeArgs("swiftshader", { wav: "a", y4m: "b" })).toContain("--enable-unsafe-swiftshader");
  });

  it("cleans the page's error words", () => {
    expect(hookWords(new Error('page.evaluate: Error: "x" is not a place.\n    at goTo (http://…)'))).toBe('"x" is not a place.');
  });

  it("writes fake media of the right size", () => {
    const wav = toneWav(440, 1, 8000);
    expect(wav.subarray(0, 4).toString()).toBe("RIFF");
    expect(wav.length).toBe(44 + 8000 * 2);
    const y4m = rgbToY4m(Buffer.alloc(4 * 2 * 3, 255), 4, 2);
    const header = "YUV4MPEG2 W4 H2 F30:1 Ip A1:1 C420jpeg\nFRAME\n";
    expect(y4m.subarray(0, header.length).toString()).toBe(header);
    expect(y4m.length).toBe(header.length + 8 + 2 + 2);
    expect(y4m[header.length]).toBe(255); // white luma
    expect(y4m[header.length + 8]).toBe(128); // neutral chroma
  });
});
