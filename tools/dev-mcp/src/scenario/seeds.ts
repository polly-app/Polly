// Seeds: saved backend data folders (`tools/dev-mcp/seeds/<name>/`), copied into a fresh data
// folder before the backend starts, so a check can begin from a known office.
//
//   seeds/<name>/seed.json   what it is: { name, description?, savedAt, from, files, excluded }
//   seeds/<name>/data/       the data folder's files (POLLY_DATA_DIR), secrets and junk left out
//
// The backend's data layout (backend/src/polly_backend): agents.json, folders.json,
// transcripts/<id>.json, workspaces/<id>/, departments/, teams.json, schedules.json, spaces/,
// meetings/, skills/, memory/, companion/, and settings.json (the office harness slot and the
// Gemini voice key). Every store writes a whole file through a temp file and a rename, so reading
// a live file gets one whole version; files written between two reads can still disagree, which
// for a seed (staff plus their chats) is fine.
//
// Absolute paths into the source folder (an agent's workspace) are saved as ${POLLY_DATA_DIR}
// and put back as the new folder's path when the seed is applied.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { DevError, PACKAGE_DIR, scrub } from "../run.ts";

export const SEEDS_DIR = join(PACKAGE_DIR, "seeds");
export const SEED_META = "seed.json";
export const DATA_TOKEN = "${POLLY_DATA_DIR}";
/** Files over this are left out: a seed is a starting office, not a backup. */
export const MAX_SEED_FILE = 512 * 1024;

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export function checkSeedName(name: string): string {
  if (!NAME.test(name)) throw new DevError(`"${name}" is not a seed name: lowercase letters, digits and dashes, up to 40.`);
  return name;
}

/** Folders that are output, caches or uploads, not office state. */
const SKIP_DIRS = ["logs", "chat-images", "chat-files", "team-files", "uploads", "__pycache__", "node_modules", ".git", ".venv"];
/** Paths (from the data folder) that hold someone's keys or links: never in a seed. */
const SECRET_PATHS: Record<string, string> = {
  "sandboxes/vault.json": "the computers' secrets vault",
  "vault.json": "the computers' secrets vault",
  "calls/setup.json": "ElevenLabs and Twilio phone setup (keys)",
  "sharing/links.json": "agent share links (their tokens open the agent to anyone)",
  "companion/work": "the companion brain's scratch folder",
  "companion/scout": "the companion scout's scratch folder",
  "companion/actions.jsonl": "the companion's action log",
};
const JUNK = /(^|\/)(\.DS_Store|.*\.(log|sock|pid|tmp|lock|swp))$/i;
const SECRET_NAME = /(^|\/)([^/]*\.(key|pem|p12|pfx|crt)|\.env[^/]*|[^/]*(secret|token|credential|password)[^/]*)$/i;
const BINARY = /\.(png|jpe?g|gif|webp|heic|mp4|mov|webm|wav|mp3|m4a|aac|ogg|zip|gz|tgz|tar|pdf|glb|gltf|ktx2|bin|sqlite|db|wasm|dylib|so)$/i;
const TEXT = /\.(json|jsonl|md|txt|ya?ml|toml|csv|html|css|js|ts|py)$/i;

/** Why a data-folder file is left out of a seed, or null to keep it. `rel` uses forward slashes. */
export function seedExclusion(rel: string, size: number): string | null {
  const parts = rel.split("/");
  const dir = parts.slice(0, -1).find((p) => SKIP_DIRS.includes(p));
  if (dir) return `${dir}/ (output or uploads)`;
  for (const [path, why] of Object.entries(SECRET_PATHS)) if (rel === path || rel.startsWith(`${path}/`)) return why;
  if (JUNK.test(rel)) return "transient (log, socket, lock or temp file)";
  if (SECRET_NAME.test(rel)) return "named like a key or secret";
  if (BINARY.test(rel)) return "binary";
  if (size > MAX_SEED_FILE) return `big (${Math.round(size / 1024)} KB over ${MAX_SEED_FILE / 1024} KB)`;
  return null;
}

/** A JSON key that holds a secret when its value is a non-empty string. */
const SECRET_KEY = /^(api_?key|token|access_?token|refresh_?token|id_?token|secret|client_?secret|password|passwd|private_?key|access_?key|secret_?key|authorization|owner_?key|auth_?token)$/i;

/**
 * Removes secret-named string fields from parsed JSON (in place); returns their dotted paths. A
 * stripped field is deleted, so the backend reads it as "not set".
 */
export function stripSecretFields(value: unknown, at = ""): string[] {
  const out: string[] = [];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...stripSecretFields(v, at ? `${at}.${i}` : String(i))));
  else if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    for (const k of Object.keys(o)) {
      const path = at ? `${at}.${k}` : k;
      if (SECRET_KEY.test(k) && typeof o[k] === "string" && o[k] !== "") {
        delete o[k];
        out.push(path);
      } else out.push(...stripSecretFields(o[k], path));
    }
  }
  return out;
}

/**
 * settings.json slots a seed keeps. The file also holds the voice, Daytona, Figma, image and apps
 * keys under their own slots; only office state is kept, the rest is dropped whole.
 */
export const SETTINGS_SLOTS = ["harness", "profile", "answers"];

export type Cleaned = { text: string; stripped: string[] } | { text: null; why: string };

/**
 * A text file made safe for a seed: secret fields removed from JSON, the source folder's path
 * swapped for ${POLLY_DATA_DIR}. Anything still shaped like a key after that drops the whole file.
 */
export function cleanText(rel: string, text: string, sourceDir: string): Cleaned {
  let out = text;
  const stripped: string[] = [];
  if (/\.json$/i.test(rel)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { text: null, why: "not valid JSON (caught mid-write?)" };
    }
    if (rel === "settings.json" && parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const whole = parsed as Record<string, unknown>;
      for (const k of Object.keys(whole))
        if (!SETTINGS_SLOTS.includes(k)) {
          delete whole[k];
          stripped.push(`${rel}: ${k} (not office state; may hold keys)`);
        }
    }
    stripped.push(...stripSecretFields(parsed).map((p) => `${rel}: ${p}`));
    if (stripped.length) out = `${JSON.stringify(parsed, null, 2)}\n`;
  }
  out = out.split(sourceDir).join(DATA_TOKEN);
  if (scrub(out) !== out) return { text: null, why: "holds text shaped like a key, token or invite code" };
  return { text: out, stripped };
}

/** Every file under `dir`, as forward-slash paths relative to it, with sizes. Links are not followed. */
export function listFiles(dir: string): Array<{ rel: string; size: number }> {
  const out: Array<{ rel: string; size: number }> = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.push({ rel: relative(dir, full).split(sep).join("/"), size: statSync(full).size });
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort((a, b) => (a.rel < b.rel ? -1 : 1));
}

/** Writes through a temp file and a rename, like the backend's own stores. */
function writeAtomic(path: string, data: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.seedtmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

export type SeedInfo = { name: string; description: string | null; savedAt: string | null; files: number; path: string };

export function listSeeds(root = SEEDS_DIR): SeedInfo[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && NAME.test(e.name) && existsSync(join(root, e.name, "data")))
    .map((e) => {
      const dir = join(root, e.name);
      let meta: { description?: string; savedAt?: string } = {};
      try {
        meta = JSON.parse(readFileSync(join(dir, SEED_META), "utf8"));
      } catch {
        // A seed without its note still works.
      }
      return { name: e.name, description: meta.description ?? null, savedAt: meta.savedAt ?? null, files: listFiles(join(dir, "data")).length, path: dir };
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

export function seedDir(name: string, root = SEEDS_DIR): string {
  const dir = join(root, checkSeedName(name));
  if (!existsSync(join(dir, "data"))) {
    const have = listSeeds(root).map((s) => s.name);
    throw new DevError(`No seed "${name}". Seeds: ${have.join(", ") || "none (seed_save makes one)"}.`);
  }
  return dir;
}

/** True when the folder is missing or holds nothing but Finder junk. */
export function isFreshDir(dir: string): boolean {
  if (!existsSync(dir)) return true;
  return readdirSync(dir).every((n) => n === ".DS_Store");
}

/**
 * Copies a seed into `dataDir` before the backend starts. Only into a fresh (empty) folder: a
 * seed laid over a used office would mix two offices; the result says so instead.
 */
export function applySeed(name: string, dataDir: string, root = SEEDS_DIR): { applied: boolean; files: number; note: string } {
  const src = join(seedDir(name, root), "data");
  if (!isFreshDir(dataDir)) return { applied: false, files: 0, note: `seed "${name}" not applied: ${dataDir} is not empty (a seed goes only into a fresh data folder; stack_down, then stack_up with a new dataDir)` };
  const target = resolve(dataDir);
  const files = listFiles(src);
  for (const f of files) {
    const from = join(src, f.rel);
    const to = join(target, f.rel);
    if (TEXT.test(f.rel)) writeAtomic(to, readFileSync(from, "utf8").split(DATA_TOKEN).join(target));
    else writeAtomic(to, readFileSync(from));
  }
  // The stores make these folders when they need them; empty ones in the seed are not kept by git.
  return { applied: true, files: files.length, note: `seed "${name}" copied into the data folder (${files.length} files)` };
}

export type SaveReport = { name: string; path: string; files: number; stripped: string[]; excluded: Array<{ path: string; why: string }>; note: string };

/**
 * Saves `sourceDir` (a backend data folder, live or stopped) as seeds/<name>. Each file is read
 * once and written whole; the seed folder is built aside and renamed in, so a failed save leaves
 * the old seed as it was.
 */
export function saveSeed(name: string, sourceDir: string, opts: { replace?: boolean; description?: string; root?: string } = {}): SaveReport {
  const root = opts.root ?? SEEDS_DIR;
  checkSeedName(name);
  const src = resolve(sourceDir);
  if (src === resolve(homedir(), "Library", "Application Support", "Polly"))
    throw new DevError("That is the Mac app's own data folder: polly-dev does not read it. Save from a stack_up backend's data folder.");
  if (!existsSync(src) || !statSync(src).isDirectory()) throw new DevError(`No data folder at ${src}.`);
  const dest = join(root, name);
  if (existsSync(dest) && !opts.replace) throw new DevError(`Seed "${name}" exists (${dest}). Pass replace: true to overwrite it.`);
  const files = listFiles(src);
  if (files.length === 0) throw new DevError(`${src} is empty: nothing to save. Start the backend (stack_up) first.`);
  const tmp = join(root, `.${name}.saving-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  const excluded: SaveReport["excluded"] = [];
  const stripped: string[] = [];
  let kept = 0;
  try {
    for (const f of files) {
      const why = seedExclusion(f.rel, f.size);
      if (why) {
        excluded.push({ path: f.rel, why });
        continue;
      }
      const raw = readFileSync(join(src, f.rel));
      if (TEXT.test(f.rel) || !raw.includes(0)) {
        const c = cleanText(f.rel, raw.toString("utf8"), src);
        if (c.text === null) {
          excluded.push({ path: f.rel, why: c.why });
          continue;
        }
        stripped.push(...c.stripped);
        writeAtomic(join(tmp, "data", f.rel), c.text);
      } else {
        excluded.push({ path: f.rel, why: "binary" });
        continue;
      }
      kept++;
    }
    const meta = { name, ...(opts.description ? { description: opts.description } : {}), savedAt: new Date().toISOString(), files: kept, stripped, excluded };
    writeAtomic(join(tmp, SEED_META), `${JSON.stringify(meta, null, 2)}\n`);
    rmSync(dest, { recursive: true, force: true });
    renameSync(tmp, dest);
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return {
    name,
    path: dest,
    files: kept,
    stripped,
    excluded,
    note: "files were read one at a time from the data folder (each whole, as the backend writes them by rename); a file written between two reads can disagree with another",
  };
}
