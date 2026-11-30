// End to end through the real MCP server over stdio: glTF tools on a generated model, licence
// records, and the page tools on test/demo.html. Needs Chrome; toktx is optional.
//   cd mcp && npm test

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { serve } from "../src/thumbs.mjs";
import { makeFixture } from "./fixture.mjs";

const MCP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const POWER = resolve(MCP, "..");
let client;
let work;
let site;

async function call(name, args = {}) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content[0].text;
  if (res.isError) throw new Error(`${name}: ${text}`);
  return JSON.parse(text);
}

before(async () => {
  work = await mkdtemp(join(tmpdir(), "w3d-e2e-"));
  client = new Client({ name: "e2e", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: join(MCP, "start.sh"), env: { ...process.env, W3D_OUT: join(work, "runs") }, stderr: "inherit" }));
  site = await serve(POWER, null);
});

after(async () => {
  await client?.close();
  site?.server.close();
});

test("lists the tools", async () => {
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  for (const n of ["gltf_inspect", "gltf_optimize", "gltf_thumbs", "licence_add", "page_open", "page_perf", "page_perf_top", "screenshot_diff"]) assert.ok(names.includes(n), n);
  const hint = (n) => tools.find((t) => t.name === n).annotations?.readOnlyHint;
  assert.equal(hint("gltf_inspect"), true);
  assert.equal(hint("page_perf"), true);
  assert.equal(hint("gltf_optimize"), false);
  assert.equal(hint("baseline_save"), false);
});

test("inspect finds the planted problems", async () => {
  const model = await makeFixture(join(work, "table.glb"));
  const r = await call("gltf_inspect", { path: model, kind: "furniture" });
  assert.equal(r.triangles, 72);
  assert.equal(r.pivot.onFloor, false);
  const w = r.warnings.join("\n");
  for (const bit of ["centimetres", "transmission", "BLEND", "not KTX2", "4096", "meshopt"]) assert.match(w, new RegExp(bit), bit);
});

test("optimize shrinks texture memory and keeps triangles", async () => {
  const r = await call("gltf_optimize", { input: join(work, "table.glb"), output: join(work, "table-opt.glb"), kind: "furniture" });
  assert.equal(r.after.triangles, r.before.triangles);
  assert.ok(r.after.textureGpuMB < r.before.textureGpuMB / 3, `${r.before.textureGpuMB} -> ${r.after.textureGpuMB}`);
  const again = await call("gltf_inspect", { path: join(work, "table-opt.glb") });
  assert.ok(again.extensions.includes("EXT_meshopt_compression"));
});

test("thumbs renders a sheet", async () => {
  const r = await call("gltf_thumbs", { path: join(work, "table-opt.glb"), out: join(work, "thumbs.png"), tile: 256 });
  assert.ok(existsSync(r.path));
  assert.deepEqual(r.console, []);
});

test("licences: record, flag, credits", async () => {
  const file = join(work, "licences.json");
  const a = await call("licence_add", { file, asset: "models/table.glb", source: "Poly Haven", url: "https://polyhaven.com/a/x", licence: "CC0" });
  assert.equal(a.check.ok, true);
  const b = await call("licence_add", { file, asset: "models/sofa.glb", source: "a store", licence: "Royalty-free-no-redistribution" });
  assert.equal(b.check.ok, false);
  const list = await call("licence_list", { file });
  assert.equal(list.count, 2);
  assert.equal(list.problems.length, 1);
  const c = await call("credits_write", { file, out: join(work, "CREDITS.md") });
  assert.match(await readFile(c.path, "utf8"), /Poly Haven/);
});

test("page tools on the demo world", async () => {
  const open = await call("page_open", { url: `http://127.0.0.1:${site.port}/mcp/test/demo.html`, width: 800, height: 450 });
  assert.equal(open.hook, true, JSON.stringify(open));
  const info = await call("page_info", {});
  assert.ok(info.objects > 400, `objects ${info.objects}`);

  const view = { pos: [0, 60, 0.01], target: [0, 0, 0] };
  const shot = await call("page_screenshot", { view, name: "top" });
  assert.ok(existsSync(shot.path));

  const sheet = await call("page_contact_sheet", { views: [view, { pos: [40, 20, 40], target: [0, 0, 0], label: "corner" }] });
  assert.ok(existsSync(sheet.path));

  const perf = await call("page_perf", { seconds: 2, warmupMs: 500, target: "laptop", name: "demo" });
  // 400 crates + 1 instanced + ground in the main pass, and again in the shadow pass.
  assert.ok(perf.sample.drawCalls > 700, `calls ${perf.sample.drawCalls}`);
  assert.ok(perf.budgets.some((b) => b.metric === "drawCalls" && b.within === false));

  const top = await call("page_perf_top", { seconds: 1, by: "geometry", n: 5 });
  assert.ok(top.perFrame.shadow.calls > 0);
  assert.equal(top.byCalls[0].objects, 400); // the crates share one geometry: an instancing chance

  const perf2 = await call("page_perf", { seconds: 1, warmupMs: 0, name: "demo2" });
  const cmp = await call("perf_compare", { a: perf.path, b: perf2.path });
  assert.ok(cmp.rows.find((r) => r.metric === "drawCalls"));

  const base = join(work, "baselines", "top.png");
  await call("baseline_save", { view, path: base });
  const diff = await call("screenshot_diff", { path: base });
  assert.equal(diff.pass, true, `changed ${diff.changedPercent}%`);

  const found = await call("page_find", { name: "rocks" });
  assert.equal(found[0].type, "Mesh");
  await call("page_close", {});
});
