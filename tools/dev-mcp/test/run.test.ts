import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { addSecret, clip, errorResult, isLocalUrl, jsonResult, newRun, pruneRuns, runId, runsRoot, scrub } from "../src/run.ts";

describe("scrub", () => {
  it("removes a known secret everywhere", () => {
    const token = "3f2a9c1e-7b4d-4e8a-9f00-123456789abc";
    addSecret(token);
    expect(scrub(`url ws://127.0.0.1:5/ws and ${token} again ${token}`)).not.toContain(token);
  });

  it("removes bearer tokens, key query params, env assignments and key-named JSON fields", () => {
    const out = scrub(
      [
        "Authorization: Bearer abc.def-123",
        "http://127.0.0.1:9/ws?token=zzz999&agentId=a1",
        "POLLY_GEMINI_API_KEY=secretvalue123",
        JSON.stringify({ ownerKey: "0123456789abcdef0123456789abcdef", apiKey: "x1", key: "Tab", codeHint: "7K3M…" }),
      ].join("\n"),
    );
    expect(out).not.toMatch(/abc\.def-123|zzz999|secretvalue123|0123456789abcdef0123456789abcdef|"x1"/);
    expect(out).toContain("agentId=a1");
    expect(out).toContain('"key":"Tab"'); // a do-step key is not a secret
    expect(out).toContain('"codeHint":"7K3M…"');
  });

  it("removes strings shaped like API keys", () => {
    const keys = ["AIzaSyA1234567890abcdefghijklmnopqrstuv", "sk-ant-api03-abcdefghijklmnopqrstuvwxyz", "AKIAABCDEFGHIJKLMNOP", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"];
    const out = scrub(keys.join(" "));
    for (const k of keys) expect(out).not.toContain(k);
  });

  it("cuts a full invite code to its first 4 characters, bare or dashed", () => {
    expect(scrub("join 7K3MQ9TXAB12CD34 now")).toBe("join 7K3M… now");
    expect(scrub("/join/7K3M-Q9TX-AB12-CD34")).toBe("/join/7K3M…");
    // Not a code: wrong length, or a lower-case hex id.
    expect(scrub("ABCD1234 and 3f2a9c1e7b4d4e8a")).toBe("ABCD1234 and 3f2a9c1e7b4d4e8a");
  });

  it("jsonResult scrubs and errorResult says what failed in words", () => {
    const r = jsonResult({ link: "http://localhost:8787/join/7K3M-Q9TX-AB12-CD34" });
    expect((r.content[0] as { text: string }).text).toContain("7K3M…");
    const e = errorResult("The backend is not running.");
    expect(e.isError).toBe(true);
    expect(JSON.parse((e.content[0] as { text: string }).text)).toEqual({ ok: false, error: "The backend is not running." });
  });
});

describe("clip", () => {
  it("keeps short text and says when it cut", () => {
    expect(clip("abc", 10)).toEqual({ text: "abc", clipped: false });
    const c = clip("x".repeat(100), 10);
    expect(c.clipped).toBe(true);
    expect(c.text).toContain("90 of 100 characters dropped");
  });
});

describe("isLocalUrl", () => {
  it("allows loopback only", () => {
    expect(isLocalUrl("http://127.0.0.1:8765")).toBe(true);
    expect(isLocalUrl("http://localhost:5173")).toBe(true);
    expect(isLocalUrl("https://polly.example.workers.dev")).toBe(false);
  });
});

describe("run folder", () => {
  let root = "";
  afterEach(() => root && rmSync(root, { recursive: true, force: true }));

  it("names runs yyyymmdd-hhmmss and makes the subfolders", () => {
    root = mkdtempSync(join(tmpdir(), "polly-dev-"));
    const run = newRun(root, new Date(2026, 10, 30, 9, 5, 7));
    expect(run.id).toBe("20261130-090507");
    for (const d of [run.data, run.shots, run.perf, run.logs, run.media]) expect(existsSync(d)).toBe(true);
    expect(newRun(root, new Date(2026, 10, 30, 9, 5, 7)).id).toBe("20261130-090507-2");
  });

  it("keeps the newest 10 runs and leaves other folders alone", () => {
    root = mkdtempSync(join(tmpdir(), "polly-dev-"));
    for (let i = 0; i < 12; i++) mkdirSync(join(root, runId(new Date(2026, 0, 1, 0, 0, i))));
    mkdirSync(join(root, "keep-me"));
    const gone = pruneRuns(root, 10);
    expect(gone).toEqual(["20260101-000001", "20260101-000000"]);
    const left = readdirSync(root);
    expect(left).toHaveLength(11);
    expect(left).toContain("keep-me");
    // newRun prunes too, counting itself.
    newRun(root, new Date(2026, 0, 2));
    expect(readdirSync(root).filter((n) => n !== "keep-me")).toHaveLength(10);
  });

  it("honours POLLY_DEV_OUT", () => {
    expect(runsRoot({ POLLY_DEV_OUT: "/tmp/polly-out" })).toBe("/tmp/polly-out");
    expect(runsRoot({})).toMatch(/tools\/dev-mcp\/\.runs$/);
  });
});
