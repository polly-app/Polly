import { describe, expect, it } from "vitest";
import { backendEnv, parseReadyLine } from "../src/stack/backend.ts";
import { FAKE_NAMES, fakesEnv, planFakes, realRunRefusal, resolveFakeName } from "../src/stack/fakes.ts";
import { looksLikePollyServer } from "../src/stack/server.ts";
import { groupAlive, spawnGroup, stopChild } from "../src/stack/spawn.ts";
import { looksLikePollyWeb } from "../src/stack/web.ts";

describe("ready line", () => {
  it("reads the port from POLLY_BACKEND_READY", () => {
    expect(parseReadyLine("POLLY_BACKEND_READY port=54321")).toBe(54321);
    expect(parseReadyLine("POLLY_BACKEND_READY port=8765\r")).toBe(8765);
  });
  it("ignores anything else", () => {
    expect(parseReadyLine("INFO: Uvicorn running on http://127.0.0.1:8000")).toBeNull();
    expect(parseReadyLine("POLLY_BACKEND_READY port=")).toBeNull();
    expect(parseReadyLine("POLLY_BACKEND_READY port=0")).toBeNull();
    expect(parseReadyLine("POLLY_BACKEND_READY port=99999")).toBeNull();
    expect(parseReadyLine("say POLLY_BACKEND_READY port=1")).toBeNull();
  });
});

describe("fakes", () => {
  it("are all on by default", () => {
    const plan = planFakes();
    expect(plan.on).toEqual(FAKE_NAMES);
    expect(plan.off).toEqual([]);
    expect(plan.realServices).toEqual([]);
    const env = fakesEnv(plan, {});
    for (const f of FAKE_NAMES) expect(env[f]).toBe("1");
    expect(FAKE_NAMES).toEqual(["POLLY_PRACTICE_HARNESS", "POLLY_VOICE_FAKE", "POLLY_SANDBOX_FAKE", "POLLY_APPS_FAKE", "POLLY_IMAGES_FAKE", "POLLY_COMPANION_FAKE", "POLLY_LOCAL_FAKE"]);
  });

  it("turn off only by name, and say which real services are in use", () => {
    const plan = planFakes(["voice", "POLLY_SANDBOX_FAKE"]);
    expect(plan.off).toEqual(["POLLY_VOICE_FAKE", "POLLY_SANDBOX_FAKE"]);
    expect(plan.realServices.join(" ")).toMatch(/Gemini Live/);
    expect(plan.realServices.join(" ")).toMatch(/Daytona/);
    // An inherited =1 does not keep a fake on that was turned off.
    const env = fakesEnv(plan, { POLLY_VOICE_FAKE: "1", PATH: "/bin" });
    expect(env.POLLY_VOICE_FAKE).toBeUndefined();
    expect(env.POLLY_APPS_FAKE).toBe("1");
    expect(env.PATH).toBe("/bin");
  });

  it("stay on under POLLY_DEV_FAKES_ONLY unless the owner set POLLY_DEV_ALLOW_REAL", () => {
    const off = planFakes(["practice", "voice"]).off;
    expect(realRunRefusal(off, { POLLY_DEV_FAKES_ONLY: "1" })).toMatch(/practice, voice.*POLLY_DEV_ALLOW_REAL=1/s);
    expect(realRunRefusal(off, { POLLY_DEV_FAKES_ONLY: "1", POLLY_DEV_ALLOW_REAL: "1" })).toBeNull();
    // An empty ${POLLY_DEV_ALLOW_REAL} expansion is not a go-ahead.
    expect(realRunRefusal(off, { POLLY_DEV_FAKES_ONLY: "1", POLLY_DEV_ALLOW_REAL: "" })).not.toBeNull();
    // Without the lock (the default polly-dev from .kiro/settings/mcp.json) nothing changes.
    expect(realRunRefusal(off, {})).toBeNull();
    // All fakes on is always fine.
    expect(realRunRefusal([], { POLLY_DEV_FAKES_ONLY: "1" })).toBeNull();
  });

  it("reject an unknown name in words", () => {
    expect(() => resolveFakeName("weather")).toThrow(/"weather" is not a fake/);
    expect(resolveFakeName("practice_harness")).toBe("POLLY_PRACTICE_HARNESS");
  });

  it("go into the backend env with a random port, the token and the run's data folder", () => {
    const env = backendEnv({ POLLY_PORT: "8765" }, { token: "t-123456", dataDir: "/tmp/run/data", fakes: planFakes() });
    expect(env).toMatchObject({ POLLY_PORT: "0", POLLY_TOKEN: "t-123456", POLLY_DATA_DIR: "/tmp/run/data", POLLY_PRACTICE_HARNESS: "1" });
  });
});

describe("reuse checks", () => {
  it("know Polly's web page and server", () => {
    expect(looksLikePollyWeb({ status: 200, body: "<title>Polly Office</title>" })).toBe(true);
    expect(looksLikePollyWeb({ status: 200, body: "<title>Other app</title>" })).toBe(false);
    expect(looksLikePollyWeb(null)).toBe(false);
    expect(looksLikePollyServer({ status: 405, body: '{"error":"method"}' })).toBe(true);
    expect(looksLikePollyServer({ status: 404, body: "Not found" })).toBe(false);
  });
});

describe("process groups", () => {
  it("stopChild kills the whole group, grandchildren included", async () => {
    // A parent that starts a long-sleeping grandchild, then waits.
    const script = `const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log('kid '+c.pid);setInterval(()=>{},1000);`;
    let kid = 0;
    const child = spawnGroup("test", process.execPath, ["-e", script], {
      cwd: process.cwd(),
      env: process.env,
      onLine: (l) => {
        const m = /^kid (\d+)/.exec(l);
        if (m) kid = Number(m[1]);
      },
    });
    for (let i = 0; i < 50 && !kid; i++) await new Promise((r) => setTimeout(r, 100));
    expect(kid).toBeGreaterThan(0);
    expect(groupAlive(child.pid)).toBe(true);
    await stopChild(child, 2000);
    expect(groupAlive(child.pid)).toBe(false);
    expect(() => process.kill(kid, 0)).toThrow();
  });
});
