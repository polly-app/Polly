// What the polly-dev:// resources read: static scans of the web source (place ids, dev areas) and
// listings of the run folder. Pure file reads; register.ts adds what an open page knows.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** The quick spots, from `export type SpotId = "spawn" | "plaza" | "scooter";` in mapModel.ts. */
export function spotIds(mapModelSource: string): string[] {
  const m = /export type SpotId\s*=\s*([^;]+);/.exec(mapModelSource);
  if (!m) return [];
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/** The id forms parsePlace() takes, checked against its source so a renamed form drops out. */
export function placeForms(mapModelSource: string): string[] {
  const forms: Array<[string, RegExp]> = [
    ["entrance:hq", /entrance:/],
    ["entrance:<plotId>", /entrance:/],
    ["floor:<level>", /floor:/],
    ["tower:<plotId>:<level>", /tower:/],
  ];
  return forms.filter(([, re]) => re.test(mapModelSource)).map(([f]) => f);
}

/** Area names from `registerDevArea("name"` calls in source text, skipping comments. */
export function devAreasIn(source: string): string[] {
  const out: string[] = [];
  for (const line of source.split("\n")) {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
    for (const m of line.matchAll(/\bregisterDevArea\(\s*"([^"]+)"/g)) out.push(m[1]);
  }
  return out;
}

/** Every registerDevArea name under `srcDir` (tests and node_modules left out), with its file. */
export function scanDevAreas(srcDir: string): Array<{ area: string; file: string }> {
  const out: Array<{ area: string; file: string }> = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === "__tests__" || e.name.startsWith(".")) continue;
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) {
        const text = readFileSync(full, "utf8");
        if (!text.includes("registerDevArea(")) continue;
        for (const area of devAreasIn(text)) out.push({ area, file: full.slice(srcDir.length + 1) });
      }
    }
  };
  if (existsSync(srcDir)) walk(srcDir);
  return out.sort((a, b) => (a.area < b.area ? -1 : 1));
}

const RUN_NAME = /^\d{8}-\d{6}(-\d+)?$/;

/** The newest run folder under `root` (run ids sort by time), without making one. */
export function newestRun(root: string): string | null {
  if (!existsSync(root)) return null;
  const names = readdirSync(root).filter((n) => RUN_NAME.test(n) && statSync(join(root, n)).isDirectory());
  names.sort();
  return names.length ? join(root, names.at(-1)!) : null;
}

/** Files in `dir` (recursively), newest first, at most `max`. */
export function newestFiles(dir: string, filter: (name: string) => boolean = () => true, max = 10): Array<{ path: string; at: string; bytes: number }> {
  const out: Array<{ path: string; t: number; bytes: number }> = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && filter(e.name)) {
        const s = statSync(full);
        out.push({ path: full, t: s.mtimeMs, bytes: s.size });
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return out
    .sort((a, b) => b.t - a.t)
    .slice(0, max)
    .map((f) => ({ path: f.path, at: new Date(f.t).toISOString(), bytes: f.bytes }));
}

/** The run folder at a glance: newest shots, perf reports, logs and scenario reports. */
export function runListing(dir: string) {
  return {
    run: dir,
    shots: newestFiles(join(dir, "shots"), (n) => n.endsWith(".png")),
    perf: newestFiles(join(dir, "perf"), (n) => n.endsWith(".json")),
    logs: newestFiles(join(dir, "logs"), (n) => n.endsWith(".log")),
    scenarios: newestFiles(join(dir, "scenarios"), (n) => n === "report.json" || n === "junit.xml", 6),
  };
}
