// One licence record per asset, in a JSON file in your project, and a CREDITS.md made from it.
// Check a licence before shipping: "no AI", "no redistribution" and editorial-only licences
// conflict with a public repo or a shipped app.

import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

/** Licences and what they need. Anything else is "check by hand". */
export const KNOWN = {
  CC0: { attribution: false, commercial: true, redistribute: true },
  "CC-BY-4.0": { attribution: true, commercial: true, redistribute: true },
  "CC-BY-SA-4.0": { attribution: true, commercial: true, redistribute: true, shareAlike: true },
  "CC-BY-NC-4.0": { attribution: true, commercial: false, redistribute: true },
  MIT: { attribution: true, commercial: true, redistribute: true },
  "Apache-2.0": { attribution: true, commercial: true, redistribute: true },
  "Sketchfab-Standard": { attribution: false, commercial: true, redistribute: false },
  "Royalty-free-no-redistribution": { attribution: false, commercial: true, redistribute: false },
};

async function load(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return { assets: [] };
    throw e;
  }
}

async function save(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`);
  await rename(tmp, file);
}

function verdict(rec) {
  const k = KNOWN[rec.licence];
  if (!k) return { ok: null, why: `Unknown licence "${rec.licence}": read it by hand before shipping.` };
  const why = [];
  if (!k.redistribute) why.push("no redistribution: cannot go in a public repo or a downloadable build");
  if (!k.commercial) why.push("non-commercial only");
  if (k.shareAlike) why.push("share-alike: changes must use the same licence");
  if (k.attribution && !rec.author) why.push("needs attribution but no author recorded");
  return { ok: why.length === 0 || (why.length === 1 && !!k.shareAlike), why: why.join("; ") || "fine to ship with credit" };
}

export async function licenceAdd({ file, asset, source, url, author = "", licence, changes = "" }) {
  const path = resolve(file);
  const data = await load(path);
  const rec = { asset, source, url, author, licence, changes, added: new Date().toISOString().slice(0, 10) };
  data.assets = data.assets.filter((a) => a.asset !== asset);
  data.assets.push(rec);
  data.assets.sort((a, b) => a.asset.localeCompare(b.asset));
  await save(path, data);
  return { file: path, record: rec, check: verdict(rec) };
}

export async function licenceList({ file }) {
  const data = await load(resolve(file));
  const rows = data.assets.map((a) => ({ ...a, check: verdict(a) }));
  return { file: resolve(file), count: rows.length, problems: rows.filter((r) => r.check.ok !== true).map((r) => `${r.asset}: ${r.check.why}`), assets: rows };
}

export async function creditsWrite({ file, out }) {
  const data = await load(resolve(file));
  const lines = ["# Credits", "", "3D models and textures used in this project.", ""];
  for (const a of data.assets) {
    const who = a.author ? ` by ${a.author}` : "";
    const link = a.url ? ` (${a.url})` : "";
    const changed = a.changes ? `. Changes: ${a.changes}` : "";
    lines.push(`- **${a.asset}**${who}, ${a.source}${link}, licence ${a.licence}${changed}.`);
  }
  const path = resolve(out);
  await writeFile(path, `${lines.join("\n")}\n`);
  return { path, entries: data.assets.length };
}
