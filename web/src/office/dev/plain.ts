// Copies whatever an area reader returns into small, plain JSON: no functions, no three.js
// objects, no cycles; numbers rounded, long strings and lists clipped, and the whole thing kept
// under a size cap. Pure, for tests.

import { devAreaNames, devAreaReader } from "./areas";

export type PlainLimits = { digits: number; depth: number; items: number; chars: number; bytes: number };

export const PLAIN_LIMITS: PlainLimits = { digits: 3, depth: 6, items: 50, chars: 300, bytes: 20_000 };

/** three.js's type flags (`isX: true`, often on the prototype). Vectors and colours are kept as values; the rest are dropped. */
const THREE_FLAGS = ["isVector2", "isVector3", "isVector4", "isQuaternion", "isEuler", "isColor", "isObject3D", "isMaterial", "isTexture", "isBufferGeometry", "isBufferAttribute", "isMatrix3", "isMatrix4", "isBox3", "isSphere", "isRay", "isPlane", "isWebGLRenderer", "isWebGLRenderTarget", "isRenderTarget"] as const;
const threeKind = (o: object): string | null => THREE_FLAGS.find((k) => (o as Record<string, unknown>)[k] === true) ?? null;

function copy(v: unknown, lim: PlainLimits, depth: number, seen: WeakSet<object>): unknown {
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    const f = 10 ** lim.digits;
    return Math.round(v * f) / f;
  }
  if (typeof v === "string") return v.length > lim.chars ? `${v.slice(0, lim.chars)}… (+${v.length - lim.chars} chars)` : v;
  if (typeof v === "bigint") return v.toString();
  if (typeof v !== "object") return undefined; // functions, symbols, undefined
  if (seen.has(v)) return "[cycle]";
  if (depth >= lim.depth) return "[deep]";
  if (v instanceof Date) return v.toISOString();
  seen.add(v);
  try {
    const kind = threeKind(v);
    if (kind === "isVector2" || kind === "isVector3" || kind === "isVector4" || kind === "isQuaternion" || kind === "isEuler") {
      const o = v as Record<string, unknown>;
      return ["x", "y", "z", "w"].filter((k) => typeof o[k] === "number").map((k) => copy(o[k], lim, depth + 1, seen));
    }
    if (kind === "isColor") return `#${(v as { getHexString(): string }).getHexString()}`;
    if (kind) return undefined;
    if (ArrayBuffer.isView(v)) return `[${v.constructor.name} ${(v as unknown as { length?: number }).length ?? v.byteLength}]`;
    const list = v instanceof Set ? [...v] : Array.isArray(v) ? v : null;
    if (list) {
      const out = list.slice(0, lim.items).map((x) => copy(x, lim, depth + 1, seen) ?? null);
      if (list.length > lim.items) out.push(`… (+${list.length - lim.items} more)`);
      return out;
    }
    const entries = v instanceof Map ? [...v.entries()].map(([k, x]) => [String(k), x] as const) : Object.entries(v);
    const out: Record<string, unknown> = {};
    let n = 0;
    for (const [k, x] of entries) {
      if (n === lim.items) {
        out["…"] = `+${entries.length - lim.items} more keys`;
        break;
      }
      const c = copy(x, lim, depth + 1, seen);
      if (c !== undefined) {
        out[k] = c;
        n++;
      }
    }
    return out;
  } finally {
    seen.delete(v);
  }
}

/** `value` as plain JSON within `limits`. Over the byte cap: the start of its JSON, marked clipped. */
export function toPlain(value: unknown, limits: Partial<PlainLimits> = {}): unknown {
  const lim = { ...PLAIN_LIMITS, ...limits };
  const out = copy(value, lim, 0, new WeakSet()) ?? null;
  const json = JSON.stringify(out);
  if (json.length <= lim.bytes) return out;
  return { clipped: true, bytes: json.length, json: json.slice(0, lim.bytes) };
}

/** One area as plain JSON. A reader that throws gives `{ error }` instead. Unknown names throw. */
export function readArea(name: string): unknown {
  const read = devAreaReader(name);
  if (!read) throw new Error(`No area "${name}". Areas: ${devAreaNames().join(", ") || "none yet"}.`);
  try {
    return toPlain(read());
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Every area, by name. */
export function readAllAreas(): Record<string, unknown> {
  return Object.fromEntries(devAreaNames().map((n) => [n, readArea(n)]));
}
