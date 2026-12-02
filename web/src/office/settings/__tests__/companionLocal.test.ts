import { describe, expect, it } from "vitest";
import settingsPy from "../../../../../backend/src/polly_backend/companion/local/settings.py?raw";
import manifestJson from "../../../../../backend/src/polly_backend/companion/local/models.json?raw";
import {
  buildLine,
  formatBytes,
  fraction,
  hourLabel,
  LOCAL_CONSENT_VERSION,
  type LocalStatus,
  nextStep,
  problemLine,
  progressLine,
  SOURCES,
} from "../companionLocal";

const base: LocalStatus = {
  on: false, wanted: false, consentVersion: 0, consentCurrent: 1, companionOn: true, fake: false, ramGb: 24,
  assistant: "gemma-4-e4b", recommended: "gemma-4-e4b",
  models: [
    { id: "gemma-4-e4b", kind: "assistant", name: "Gemma 4 E4B", bytes: 5.18e9, minRamGb: 16, license: { name: "Apache 2.0", url: "x" }, allowed: true, accepted: false },
    { id: "embeddinggemma-300m", kind: "search", name: "EmbeddingGemma 300M", bytes: 2.1e8, minRamGb: 8, license: { name: "Gemma Terms of Use", url: "y" }, allowed: true, accepted: false },
  ],
  modelsReady: false, runtimeReady: false, needsLicence: ["gemma-4-e4b", "embeddinggemma-300m"], freeBytes: 1e11, missingBytes: 5.39e9,
  sources: Object.fromEntries(SOURCES.map((s) => [s.id, { on: false, days: 90, error: "", fullDisk: false, fromApp: false }])) as LocalStatus["sources"],
  folders: [], buildHour: 1, lastBuild: 0, buildError: "", download: { state: "idle" }, build: { state: "idle" }, memory: null, memoryLocked: true, problem: "",
};

describe("Private Intelligence settings", () => {
  it("has the backend's consent version and every source", () => {
    expect(settingsPy).toContain(`LOCAL_CONSENT_VERSION = ${LOCAL_CONSENT_VERSION}`);
    for (const s of SOURCES) expect(settingsPy).toContain(`"${s.id}"`);
  });

  it("names models the manifest ships", () => {
    const ids = (JSON.parse(manifestJson) as { models: { id: string }[] }).models.map((m) => m.id);
    expect(ids).toContain(base.assistant);
    expect(ids).toContain("embeddinggemma-300m");
  });

  it("walks the setup in order", () => {
    expect(nextStep(base)).toBe("consent");
    const accepted = { ...base, consentVersion: 1, needsLicence: [] };
    expect(nextStep(accepted)).toBe("download");
    const downloaded = { ...accepted, modelsReady: true };
    expect(nextStep(downloaded)).toBe("sources");
    expect(nextStep({ ...downloaded, sources: { ...downloaded.sources, notes: { ...downloaded.sources.notes, on: true } } })).toBe("sources");
    expect(nextStep({ ...downloaded, wanted: true })).toBe("ready");
  });

  it("says sizes and progress in plain words", () => {
    expect(formatBytes(5.18e9)).toBe("5.2 GB");
    expect(formatBytes(15.37e9)).toBe("15 GB");
    expect(formatBytes(2.1e8)).toBe("210 MB");
    expect(progressLine({ state: "running", stage: "models", done: 1e9, total: 5.4e9 }, "download")).toBe("Downloading 1.0 GB of 5.4 GB");
    expect(progressLine({ state: "running", stage: "runtime" }, "download")).toBe("Installing the local runtime");
    expect(progressLine({ state: "failed", error: "no-space" }, "download")).toMatch(/free disk space/);
    expect(progressLine({ state: "running", phase: "build", done: 3, total: 10 }, "build")).toBe("Learning from 3 of 10 items");
    expect(fraction({ state: "running", done: 1, total: 4 })).toBe(0.25);
    expect(fraction({ state: "running", stage: "runtime" })).toBeNull();
    expect(fraction({ state: "done" })).toBeNull();
  });

  it("shows a problem only when something is wrong", () => {
    expect(problemLine(base)).toBe("");
    expect(problemLine({ ...base, problem: "models-missing" })).toMatch(/Repair/);
    const bad = { ...base, problem: "source-failed", sources: { ...base.sources, mail: { ...base.sources.mail, error: "no-full-disk-access" } } };
    expect(problemLine(bad)).toBe("Mail could not be read last time.");
  });

  it("says when the build runs", () => {
    expect(buildLine(base)).toMatch(/^First build tonight after 1 am/);
    expect(hourLabel(0)).toBe("12 am");
    expect(hourLabel(23)).toBe("11 pm");
  });
});
