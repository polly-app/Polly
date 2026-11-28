// Agent share links on the Worker: storing a package, reading it back, changing and removing it
// with the key only, the limits, big packages in pieces, and the link's page.
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { checkPackage, makeShareId, MAX_PACKAGE_BYTES, SHARE_ID, sharePage } from "../src/sharedAgents";

const ORIGIN = "https://polly.test";
// Each test its own address, so the per-address limit of one does not reach the others.
let ip = 0;
const nextIp = () => `10.0.0.${++ip}`;

const pkg = (over: Record<string, unknown> = {}) => ({
  format: "polly-agent",
  version: 1,
  agent: { name: "Ivy", title: "Inbox helper", profile: { summary: "Keeps your inbox tidy." } },
  apps: [{ app: "gmail", level: "read", why: "To read mail" }],
  schedules: [{ name: "Morning", message: "Sort the inbox", timing: {}, on: true }],
  skills: [{ name: "inbox-triage", description: "Sort mail", body: "1. Read." }],
  ...over,
});

type Made = { id: string; link: string; key: string };

async function share(body: unknown, addr = nextIp()): Promise<Response> {
  return SELF.fetch(`${ORIGIN}/api/agents`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": addr },
    body: JSON.stringify(body),
  });
}

describe("share links", () => {
  it("stores a package and reads it back", async () => {
    const res = await share({ package: pkg() });
    expect(res.status).toBe(200);
    const made = (await res.json()) as Made;
    expect(made.id).toMatch(SHARE_ID);
    expect(made.link).toBe(`${ORIGIN}/a/${made.id}`);
    expect(made.key).toMatch(/^[0-9a-f]{32}$/);
    const got = await SELF.fetch(`${ORIGIN}/api/agents/${made.id}`);
    expect(got.status).toBe(200);
    expect(got.headers.get("Cache-Control")).toBe("no-store");
    const body = (await got.json()) as { id: string; package: ReturnType<typeof pkg>; createdAt: number };
    expect(body.id).toBe(made.id);
    expect(body.package).toEqual(pkg());
    expect(body.createdAt).toBeGreaterThan(0);
  });

  it("changes and removes only with the key", async () => {
    const made = (await (await share({ package: pkg() })).json()) as Made;
    const url = `${ORIGIN}/api/agents/${made.id}`;
    const put = (key: string, p: unknown) =>
      SELF.fetch(url, { method: "PUT", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ package: p }) });
    expect((await put("0".repeat(32), pkg({ agent: { name: "Mallory" } }))).status).toBe(403);
    expect((await SELF.fetch(url, { method: "PUT", body: JSON.stringify({ package: pkg() }) })).status).toBe(403);
    expect((await put(made.key, pkg({ agent: { name: "Ivy 2" } }))).status).toBe(200);
    const after = (await (await SELF.fetch(url)).json()) as { package: { agent: { name: string } } };
    expect(after.package.agent.name).toBe("Ivy 2");

    expect((await SELF.fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${"f".repeat(32)}` } })).status).toBe(403);
    expect((await SELF.fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${made.key}` } })).status).toBe(204);
    expect((await SELF.fetch(url)).status).toBe(404);
    // Removing it again is not an error; changing it is.
    expect((await SELF.fetch(url, { method: "DELETE", headers: { Authorization: `Bearer ${made.key}` } })).status).toBe(204);
    expect((await put(made.key, pkg())).status).toBe(404);
  });

  it("refuses what is not a package", async () => {
    expect((await share({})).status).toBe(400);
    expect((await share({ package: { format: "other", version: 1, agent: { name: "x" } } })).status).toBe(400);
    expect((await share({ package: pkg({ version: 2 }) })).status).toBe(400);
    expect((await share({ package: pkg({ agent: { name: "" } }) })).status).toBe(400);
    expect((await share({ package: pkg({ agent: { name: "x".repeat(61) } }) })).status).toBe(400);
    const notJson = await SELF.fetch(`${ORIGIN}/api/agents`, { method: "POST", headers: { "CF-Connecting-IP": nextIp() }, body: "{nope" });
    expect(notJson.status).toBe(400);
    expect((await SELF.fetch(`${ORIGIN}/api/agents`)).status).toBe(405);
    expect((await SELF.fetch(`${ORIGIN}/api/agents/short`)).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/api/agents/${makeShareId()}`)).status).toBe(404);
  });

  it("keeps a big package whole, and refuses one over the limit", async () => {
    const skills = Array.from({ length: 9 }, (_, i) => ({ name: `s${i}`, description: "d", body: `${i}`.repeat(90_000) + "é" }));
    const made = (await (await share({ package: pkg({ skills }) })).json()) as Made;
    const back = (await (await SELF.fetch(`${ORIGIN}/api/agents/${made.id}`)).json()) as { package: { skills: typeof skills } };
    expect(back.package.skills).toEqual(skills);
    // Shrunk again: the old pieces go.
    const put = await SELF.fetch(`${ORIGIN}/api/agents/${made.id}`, { method: "PUT", headers: { Authorization: `Bearer ${made.key}` }, body: JSON.stringify({ package: pkg() }) });
    expect(put.status).toBe(200);
    expect(((await (await SELF.fetch(`${ORIGIN}/api/agents/${made.id}`)).json()) as { package: unknown }).package).toEqual(pkg());

    const huge = pkg({ skills: [{ name: "big", description: "d", body: "x".repeat(MAX_PACKAGE_BYTES) }] });
    expect((await share({ package: huge })).status).toBe(413);
    expect(checkPackage(JSON.stringify(huge))).toBe("too-big");
  });

  it("limits how many links one address makes in an hour", async () => {
    const addr = nextIp();
    let last = 0;
    for (let i = 0; i < 25 && last !== 429; i++) last = (await share({ package: pkg() }, addr)).status;
    expect(last).toBe(429);
  });

  it("serves the link's page, with every value escaped", async () => {
    const made = (await (await share({ package: pkg({ agent: { name: "<script>alert(1)</script>", title: 'A "quoted" one' } }) })).json()) as Made;
    const res = await SELF.fetch(made.link);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("A &quot;quoted&quot; one");
    expect(html).toContain(`href="polly://agent/${made.id}"`);
    expect(html).toContain("Gmail");
    expect(html).toContain("inbox-triage");

    await SELF.fetch(`${ORIGIN}/api/agents/${made.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${made.key}` } });
    const gone = await SELF.fetch(made.link);
    expect(gone.status).toBe(404);
    expect(await gone.text()).toContain("This link is off");
    expect((await SELF.fetch(`${ORIGIN}/a/not-an-id`)).status).toBe(404);
  });

  it("shows only a character this site serves as the face", () => {
    const page = (look: string) => sharePage(makeShareId(), { pkg: JSON.stringify(pkg({ agent: { name: "Ivy", look } })), createdAt: 1, updatedAt: 1 });
    expect(page("Business_Male_06")).toContain('src="/models/characters/portraits/Business_Male_06.webp"');
    for (const bad of ["../../secret", "https://evil.example/x", 'a" onload="x']) expect(page(bad)).not.toContain("<img");
  });

  it("makes ids of the right shape", () => {
    const ids = new Set(Array.from({ length: 50 }, makeShareId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(SHARE_ID);
    expect(sharePage("x", null)).toContain("This link is off");
  });
});
