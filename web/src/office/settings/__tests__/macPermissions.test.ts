import { beforeAll, describe, expect, it, vi } from "vitest";

type M = typeof import("../macPermissions");
let askLabel: M["askLabel"], missing: M["missing"], parsePerms: M["parsePerms"], PERMISSIONS: M["PERMISSIONS"], permsLine: M["permsLine"];
let macPermissions: M["macPermissions"];
const posted: unknown[] = [];

beforeAll(async () => {
  // Inside Polly's app: the page posts to the app's handler, and the app calls `window.polly`.
  vi.stubGlobal("window", { webkit: { messageHandlers: { polly: { postMessage: (m: unknown) => posted.push(m) } } }, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener() {}, removeEventListener() {} });
  ({ askLabel, missing, parsePerms, PERMISSIONS, permsLine, macPermissions } = await import("../macPermissions"));
});

describe("the companion's macOS permissions", () => {
  it("reads the app's message, unknown states as not asked yet", () => {
    const p = parsePerms({ type: "companion.permissions", state: { microphone: "granted", inputMonitoring: "settings", accessibility: "weird" } });
    expect(p).toEqual({ microphone: "granted", inputMonitoring: "settings", accessibility: "ask", screenRecording: "ask" });
    expect(parsePerms({ type: "companion.other", state: {} })).toBeNull();
  });

  it("names what is missing, and what the companion can't work without", () => {
    const p = { microphone: "granted", inputMonitoring: "ask", accessibility: "settings", screenRecording: "granted" } as const;
    expect(missing(p).map((x) => x.kind)).toEqual(["inputMonitoring", "accessibility"]);
    expect(missing(p, "required").map((x) => x.kind)).toEqual(["inputMonitoring"]);
    expect(permsLine(p)).toBe("2 of 4 allowed");
    expect(permsLine(null)).toBe("On your Mac");
    expect(permsLine({ microphone: "granted", inputMonitoring: "granted", accessibility: "granted", screenRecording: "granted" })).toBe("All allowed");
  });

  it("asks with the prompt first, then sends the user to System Settings", () => {
    expect(askLabel("ask")).toBe("Allow");
    expect(askLabel("settings")).toBe("Open Settings");
  });

  it("the microphone and the hotkey are the ones the companion needs", () => {
    expect(PERMISSIONS.filter((p) => p.required).map((p) => p.kind)).toEqual(["microphone", "inputMonitoring"]);
  });
});

describe("the permissions store in the app", () => {
  it("asks the app when the first list shows, takes its answer, and sends the Allow button's request", () => {
    posted.length = 0;
    const stop = macPermissions.subscribe(() => {});
    expect(posted).toEqual([{ type: "companion.permissions.get" }]);
    window.polly!.receive({ type: "companion.permissions", state: { microphone: "granted", inputMonitoring: "ask", accessibility: "ask", screenRecording: "settings" } });
    expect(macPermissions.get()).toMatchObject({ native: true, perms: { microphone: "granted", screenRecording: "settings" } });
    macPermissions.request("inputMonitoring");
    expect(posted.at(-1)).toEqual({ type: "companion.permissions.request", kind: "inputMonitoring" });
    expect(macPermissions.get().asking).toBe("inputMonitoring");
    // Granted: the button stops waiting.
    window.polly!.receive({ type: "companion.permissions", state: { microphone: "granted", inputMonitoring: "granted", accessibility: "ask", screenRecording: "settings" } });
    expect(macPermissions.get().asking).toBeNull();
    stop();
  });
});
