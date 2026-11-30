// `do` steps (design "Tools" > "`do` steps"): parsing in words, and running them through the
// page's own input paths (Playwright's keyboard and mouse), never by setting a store (req. 4.3).

import type { Page } from "playwright-core";
import { z } from "zod";
import { DevError } from "../run.ts";
import { player, readState } from "./hook.ts";

const finite = z.number().finite();
const ms = z.number().int().min(0).max(120_000);

const KeyStep = z.object({ key: z.string().min(1) }).strict();
const HoldStep = z.object({ key: z.string().min(1), ms: ms.refine((n) => n > 0, "must be more than 0") }).strict();
const WalkStep = z.object({ walkTo: z.object({ x: finite, z: finite, timeoutMs: ms.optional() }).strict() }).strict();
const LookAt = z.union([z.object({ x: finite, z: finite }).strict(), z.tuple([finite, finite]), z.string().min(1)]);
const LookStep = z.object({ look: z.object({ at: LookAt }).strict() }).strict();
const ClickStep = z.object({ click: z.object({ selector: z.string().min(1) }).strict() }).strict();
const TypeStep = z.object({ type: z.object({ text: z.string() }).strict() }).strict();
const Until = z.object({ area: z.string().min(1), path: z.string(), equals: z.unknown() }).strict();
const WaitStep = z
  .object({ wait: z.union([z.object({ ms }).strict(), z.object({ until: Until, timeoutMs: ms.optional() }).strict()]) })
  .strict();

/**
 * What a value must be. Every matcher given must hold. Shared with scenarios, which check a tool's
 * JSON result with the same words (scenario/format.ts).
 */
export const Matcher = z
  .object({
    equals: z.unknown().optional(),
    near: z.object({ value: finite, tol: finite.min(0) }).strict().optional(),
    exists: z.boolean().optional(),
    matches: z
      .string()
      .min(1)
      .refine((r) => {
        try {
          new RegExp(r);
          return true;
        } catch {
          return false;
        }
      }, "not a valid regular expression")
      .optional(),
    gt: finite.optional(),
    lt: finite.optional(),
  })
  .strict();
export type Match = z.infer<typeof Matcher>;
export const MATCHER_KEYS = ["equals", "near", "exists", "matches", "gt", "lt"] as const;
const ExpectStep = z.object({ expect: Matcher.extend({ area: z.string().min(1), path: z.string() }).strict() }).strict();

export type Step =
  | { kind: "key"; key: string }
  | { kind: "hold"; key: string; ms: number }
  | { kind: "walkTo"; x: number; z: number; timeoutMs: number }
  | { kind: "look"; at: { x: number; z: number } | string }
  | { kind: "click"; selector: string }
  | { kind: "type"; text: string }
  | { kind: "wait"; ms: number }
  | { kind: "waitUntil"; area: string; path: string; equals: unknown; timeoutMs: number }
  | { kind: "expect"; area: string; path: string; match: Match };

export const STEP_HELP =
  '{key:"Tab"} | {key:"KeyT", ms:2000} | {walkTo:{x, z, timeoutMs?}} | {look:{at:{x, z} | "person:<id>"}} | {click:{selector}} | {type:{text}} | {wait:{ms}} | {wait:{until:{area, path, equals}, timeoutMs?}} | {expect:{area, path, equals? | near?:{value, tol} | exists? | matches?:"regex" | gt? | lt?}}';

const WALK_TIMEOUT = 10_000;
const UNTIL_TIMEOUT = 10_000;

const issueWords = (e: z.ZodError) =>
  e.issues
    .map((i) => `${i.path.length ? `${i.path.join(".")}: ` : ""}${i.message}`)
    .slice(0, 3)
    .join("; ");

/** One raw step to a Step, or the words for why it is not one. */
export function parseStep(raw: unknown): Step {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`not an object. Steps look like ${STEP_HELP}`);
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  const which = ["walkTo", "look", "click", "type", "wait", "expect", "key"].find((k) => k in o);
  const check = <T>(schema: z.ZodType<T>, name: string): T => {
    const r = schema.safeParse(raw);
    if (!r.success) throw new Error(`bad ${name} step (${issueWords(r.error)}). Steps look like ${STEP_HELP}`);
    return r.data;
  };
  switch (which) {
    case "key":
      if (keys.includes("ms")) {
        const s = check(HoldStep, "hold");
        return { kind: "hold", key: s.key, ms: s.ms };
      }
      return { kind: "key", key: check(KeyStep, "key").key };
    case "walkTo": {
      const s = check(WalkStep, "walkTo").walkTo;
      return { kind: "walkTo", x: s.x, z: s.z, timeoutMs: s.timeoutMs ?? WALK_TIMEOUT };
    }
    case "look": {
      const at = check(LookStep, "look").look.at;
      return { kind: "look", at: Array.isArray(at) ? { x: at[0], z: at[1] } : at };
    }
    case "click":
      return { kind: "click", selector: check(ClickStep, "click").click.selector };
    case "type":
      return { kind: "type", text: check(TypeStep, "type").type.text };
    case "wait": {
      const w = check(WaitStep, "wait").wait;
      if ("ms" in w) return { kind: "wait", ms: w.ms };
      return { kind: "waitUntil", area: w.until.area, path: w.until.path, equals: w.until.equals, timeoutMs: w.timeoutMs ?? UNTIL_TIMEOUT };
    }
    case "expect": {
      const { area, path, ...m } = check(ExpectStep, "expect").expect;
      // `equals: null` is a real wish; zod keeps the key, so test for it, not for its value.
      const match = matchOf(m, "equals" in (o.expect as object));
      return { kind: "expect", area, path, match };
    }
    default:
      throw new Error(`unknown step with keys ${keys.join(", ") || "(none)"}. Steps look like ${STEP_HELP}`);
  }
}

/** All steps, or a DevError naming the first bad one (1-based). */
export function parseSteps(raw: unknown[]): Step[] {
  if (raw.length === 0) throw new DevError(`No steps. Steps look like ${STEP_HELP}`);
  return raw.map((r, i) => {
    try {
      return parseStep(r);
    } catch (e) {
      throw new DevError(`step ${i + 1}: ${(e as Error).message}`);
    }
  });
}

/** `a.b.0.c` into a value; undefined when a part is missing. An empty path is the value itself. */
export function getPath(value: unknown, path: string): unknown {
  if (!path) return value;
  let v: unknown = value;
  for (const part of path.split(".")) {
    if (v === null || typeof v !== "object") return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

/** Deep equality of two JSON values. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => jsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** A matcher with at least one test, or the words for why not. */
export function matchOf(m: Match, hasEquals = "equals" in m): Match {
  const set = MATCHER_KEYS.filter((k) => (k === "equals" ? hasEquals : m[k] !== undefined));
  if (set.length === 0) throw new Error(`no test given: add one of ${MATCHER_KEYS.join(", ")}`);
  return hasEquals ? { ...m, equals: m.equals } : m;
}

const shown = (v: unknown): string => (v === undefined ? "undefined" : JSON.stringify(v));

/**
 * Checks `actual` against every test in `m`; null when all hold, else the words naming the value
 * and what was wanted (`label` names where the value came from, like "player.floor").
 */
export function checkMatch(actual: unknown, m: Match, label: string): string | null {
  const fails: string[] = [];
  if ("equals" in m && !jsonEqual(actual, m.equals)) fails.push(`wanted ${shown(m.equals)}`);
  if (m.near) {
    if (typeof actual !== "number") fails.push(`wanted a number near ${m.near.value}`);
    else if (Math.abs(actual - m.near.value) > m.near.tol) fails.push(`wanted ${m.near.value} ± ${m.near.tol} (off by ${Math.round(Math.abs(actual - m.near.value) * 1000) / 1000})`);
  }
  if (m.exists !== undefined) {
    const there = actual !== undefined && actual !== null;
    if (there !== m.exists) fails.push(m.exists ? "wanted it to exist" : "wanted it missing or null");
  }
  if (m.matches !== undefined) {
    const text = typeof actual === "string" ? actual : shown(actual);
    if (!new RegExp(m.matches).test(text)) fails.push(`wanted it to match /${m.matches}/`);
  }
  for (const [k, bound] of [["gt", m.gt], ["lt", m.lt]] as const) {
    if (bound === undefined) continue;
    if (typeof actual !== "number") fails.push(`wanted a number ${k === "gt" ? ">" : "<"} ${bound}`);
    else if (k === "gt" ? !(actual > bound) : !(actual < bound)) fails.push(`wanted ${k === "gt" ? ">" : "<"} ${bound}`);
  }
  if (fails.length === 0) return null;
  const v = shown(actual);
  return `${label} is ${v.length > 300 ? `${v.slice(0, 300)}…` : v}; ${fails.join(", ")}`;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The eight key sets, by their heading relative to the camera (explore/movement.ts: A is +90°). */
const DIRECTIONS: Array<{ keys: string[]; offset: number }> = [
  { keys: ["KeyW"], offset: 0 },
  { keys: ["KeyW", "KeyA"], offset: Math.PI / 4 },
  { keys: ["KeyA"], offset: Math.PI / 2 },
  { keys: ["KeyS", "KeyA"], offset: (3 * Math.PI) / 4 },
  { keys: ["KeyS"], offset: Math.PI },
  { keys: ["KeyS", "KeyD"], offset: (-3 * Math.PI) / 4 },
  { keys: ["KeyD"], offset: -Math.PI / 2 },
  { keys: ["KeyW", "KeyD"], offset: -Math.PI / 4 },
];

/**
 * The movement keys that head nearest to `bearing` when the camera looks along `camYaw`
 * (forward is (sin yaw, cos yaw); D heads toward smaller yaw).
 */
export function steerKeys(bearing: number, camYaw: number): string[] {
  const i = ((Math.round(wrap(bearing - camYaw) / (Math.PI / 4)) % 8) + 8) % 8;
  return DIRECTIONS[i].keys;
}

/** The heading of a key set relative to the camera, or null for none. */
export function keysOffset(keys: string[]): number | null {
  const d = DIRECTIONS.find((x) => x.keys.length === keys.length && x.keys.every((k) => keys.includes(k)));
  return d ? d.offset : null;
}

/** Pixels of horizontal mouse look for a camera turn of `angle` radians (explore CAM.lookSpeed). */
export const LOOK_SPEED = 0.0024;
export const lookPixels = (angle: number): number => Math.round(-wrap(angle) / LOOK_SPEED) + 0; // + 0: no -0

const sleep = (n: number) => new Promise((r) => setTimeout(r, n));

async function walkTo(page: Page, s: Extract<Step, { kind: "walkTo" }>) {
  const held = new Set<string>();
  const setKeys = async (want: string[]) => {
    for (const k of [...held]) if (!want.includes(k)) (await page.keyboard.up(k), held.delete(k));
    for (const k of want) if (!held.has(k)) (await page.keyboard.down(k), held.add(k));
  };
  const start = Date.now();
  // The camera's heading is not in the hook's state. At rest it stands behind the body; while
  // walking, once the body has stopped turning, the body heads along camera + the keys' offset.
  let camYaw: number | null = null;
  let lastYaw: number | null = null;
  try {
    for (;;) {
      const p = await player(page);
      const off = keysOffset([...held]);
      if (camYaw === null) camYaw = p.yaw;
      else if (off !== null && p.speed > 0.5 && lastYaw !== null && Math.abs(wrap(p.yaw - lastYaw)) < 0.03) camYaw = wrap(p.yaw - off);
      lastYaw = p.yaw;
      const dx = s.x - p.pos[0];
      const dz = s.z - p.pos[2];
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.5) {
        await setKeys([]);
        const end = await player(page);
        return { reached: true, pos: end.pos, distance: Math.round(Math.hypot(s.x - end.pos[0], s.z - end.pos[2]) * 100) / 100, ms: Date.now() - start };
      }
      if (Date.now() - start > s.timeoutMs) {
        await setKeys([]);
        throw new Error(`still ${dist.toFixed(2)} m from (${s.x}, ${s.z}) after ${s.timeoutMs} ms, at (${p.pos[0]}, ${p.pos[2]}) (a wall, a seat or a locked player?)`);
      }
      if (p.locked || p.seated) throw new Error(`the player is ${p.seated ? "seated" : "locked"}; stand up first`);
      await setKeys(steerKeys(Math.atan2(dx, dz), camYaw));
      await sleep(50);
    }
  } finally {
    await setKeys([]).catch(() => undefined);
  }
}

type Person = { id: string; name: string; kind: string; x: number; z: number; floor: number | null };

/** "person:<id>" (or a name) to its world point, from the hook's `people` area (nearest first). */
export function personPoint(target: string, people: Person[]): { x: number; z: number; person: Person } {
  const m = /^person:(.+)$/.exec(target);
  if (!m) throw new Error(`look at "${target}": strings must be person:<id>; else pass { x, z } in world metres`);
  const key = m[1];
  const lower = key.toLowerCase();
  const hit = people.find((p) => p.id === key) ?? people.find((p) => p.name.toLowerCase() === lower);
  if (!hit) {
    const known = people.slice(0, 8).map((p) => p.id).join(", ") || "nobody";
    throw new Error(`look at "${target}": no person "${key}" on the mounted floors or among peers (nearest: ${known}). See state('people').`);
  }
  return { x: hit.x, z: hit.z, person: hit };
}

async function look(page: Page, target: { x: number; z: number } | string) {
  let at: { x: number; z: number };
  let person: Person | undefined;
  if (typeof target === "string") {
    const people = ((await readState(page, "people")) as { people?: Person[] } | null)?.people ?? [];
    ({ person, ...at } = personPoint(target, people));
  } else at = target;
  const p = await player(page);
  // The camera stands behind the player after a move; turn it by the bearing's difference.
  const angle = wrap(Math.atan2(at.x - p.pos[0], at.z - p.pos[2]) - p.yaw);
  const px = lookPixels(angle);
  const canvas = await page.locator("canvas").first().boundingBox();
  if (!canvas) throw new Error("no canvas on the page");
  const cx = canvas.x + canvas.width / 2;
  const cy = canvas.y + canvas.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = Math.max(1, Math.ceil(Math.abs(px) / 20));
  for (let i = 1; i <= steps; i++) await page.mouse.move(cx + (px * i) / steps, cy);
  await page.mouse.up();
  // Hand a locked pointer back so the next look starts clean (Esc ends pointer lock, as a person does).
  if (await page.evaluate(() => document.pointerLockElement !== null)) await page.keyboard.press("Escape");
  return { turnedDeg: Math.round((angle * 180) / Math.PI), mousePx: px, ...(person ? { person: { id: person.id, name: person.name, kind: person.kind, x: at.x, z: at.z } } : {}) };
}

/** Runs one step; returns what it did, or throws the words for why it failed. */
export async function runStep(page: Page, s: Step): Promise<unknown> {
  switch (s.kind) {
    case "key":
      await page.keyboard.press(s.key);
      return null;
    case "hold":
      await page.keyboard.down(s.key);
      try {
        await sleep(s.ms);
      } finally {
        await page.keyboard.up(s.key);
      }
      return null;
    case "walkTo":
      return walkTo(page, s);
    case "look":
      return look(page, s.at);
    case "click":
      await page.click(s.selector, { timeout: 5000 });
      return null;
    case "type":
      await page.keyboard.type(s.text, { delay: 10 });
      return null;
    case "wait":
      await sleep(s.ms);
      return null;
    case "waitUntil": {
      const start = Date.now();
      let last: unknown;
      for (;;) {
        last = getPath(await readState(page, s.area), s.path);
        if (jsonEqual(last, s.equals)) return { waitedMs: Date.now() - start };
        if (Date.now() - start > s.timeoutMs)
          throw new Error(`${s.area}${s.path ? `.${s.path}` : ""} is ${JSON.stringify(last) ?? "undefined"} after ${s.timeoutMs} ms, wanted ${JSON.stringify(s.equals)}`);
        await sleep(100);
      }
    }
    case "expect": {
      // Once, no polling: wait.until already polls; an expect says what is true now.
      const actual = getPath(await readState(page, s.area), s.path);
      const words = checkMatch(actual, s.match, `${s.area}${s.path ? `.${s.path}` : ""}`);
      if (words) throw new Error(words);
      return { value: actual };
    }
  }
}
