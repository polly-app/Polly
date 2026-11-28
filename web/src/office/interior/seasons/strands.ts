// String lights as data: a strand hangs between two points with a sag (a parabola is close enough
// to a catenary at these spans) and carries bulbs at even steps. Pure: no React, no three.js.

export type V3 = [number, number, number];

export type Strand = {
  from: V3;
  to: V3;
  /** How far the middle hangs below the straight line, in metres (0 for a straight drop). */
  sag: number;
  bulbs: number;
  /** Bulb colours, used in turn along the strand. */
  colors: readonly string[];
  /** Bulb glow size (metres) and brightness. */
  halo?: number;
  strength?: number;
  /** Twinkling strands pulse slowly; steady ones hold. */
  twinkle?: boolean;
};

/** A point `t` (0 to 1) along a strand. */
export function strandAt(s: Strand, t: number): V3 {
  const [ax, ay, az] = s.from;
  const [bx, by, bz] = s.to;
  return [ax + (bx - ax) * t, ay + (by - ay) * t - 4 * s.sag * t * (1 - t), az + (bz - az) * t];
}

/** The bulb positions of a strand: evenly spaced, none at the very ends (where it is tied). */
export function bulbsOf(s: Strand): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < s.bulbs; i++) out.push(strandAt(s, (i + 0.5) / s.bulbs));
  return out;
}

/** Points along the wire for drawing it (enough for a smooth sag). */
export function wireOf(s: Strand, steps = 16): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= steps; i++) out.push(strandAt(s, i / steps));
  return out;
}

/**
 * Swags along a straight run from `a` to `b` at height `y`: `count` drapes, each sagging `sag`
 * metres between its tie points (the look of lights hooked along a window head).
 */
export function swags(a: [number, number], b: [number, number], y: number, count: number, sag: number, perSwag: number, colors: readonly string[], extra: Partial<Strand> = {}): Strand[] {
  const out: Strand[] = [];
  for (let i = 0; i < count; i++) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    out.push({
      from: [a[0] + (b[0] - a[0]) * t0, y, a[1] + (b[1] - a[1]) * t0],
      to: [a[0] + (b[0] - a[0]) * t1, y, a[1] + (b[1] - a[1]) * t1],
      sag,
      bulbs: perSwag,
      // Each swag starts its colours where the last left off, so the run reads as one strand.
      colors: colors.map((_, k) => colors[(k + i * perSwag) % colors.length]),
      ...extra,
    });
  }
  return out;
}

/**
 * A curtain of fairy lights: `count` straight drops along a run from `a` to `b`, from `yTop` down
 * to a length that varies a little per drop (a hand-hung look, the same every time).
 */
export function curtain(a: [number, number], b: [number, number], yTop: number, yBottom: number, count: number, spacing: number, colors: readonly string[], extra: Partial<Strand> = {}): Strand[] {
  const out: Strand[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = a[0] + (b[0] - a[0]) * t;
    const z = a[1] + (b[1] - a[1]) * t;
    const jitter = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const bottom = yBottom + jitter * 0.35;
    const bulbs = Math.max(2, Math.round((yTop - bottom) / spacing));
    out.push({ from: [x, yTop, z], to: [x, bottom, z], sag: 0, bulbs, colors, twinkle: true, ...extra });
  }
  return out;
}

/** Wraps a cone (a dressed tree) in a spiral: `turns` turns from near the bottom to near the top. */
export function spiral(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, turns: number, bulbs: number, phase = 0): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < bulbs; i++) {
    const t = (i + 0.5) / bulbs;
    const a = phase + t * turns * Math.PI * 2;
    const r = r0 + (r1 - r0) * t;
    out.push([cx + Math.cos(a) * r, y0 + (y1 - y0) * t, cz + Math.sin(a) * r]);
  }
  return out;
}

/**
 * A canopy: strands from a hub high over the room out to points on a ring, each sagging, the
 * bulbs coloured in turn (fairy lights strung from a ceiling centre to the walls).
 */
export function canopy(hub: V3, ring: [number, number][], yEdge: number, sag: number, bulbs: number, colors: readonly string[], extra: Partial<Strand> = {}): Strand[] {
  return ring.map(([x, z], i) => ({
    from: hub,
    to: [x, yEdge, z] as V3,
    sag,
    bulbs,
    colors: colors.map((_, k) => colors[(k + i) % colors.length]),
    twinkle: true,
    ...extra,
  }));
}
