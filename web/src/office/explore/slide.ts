// Sliding a round body through a set of 2D obstacles. Pure: no React, no three.js.
//
// The body is a circle of `radius` on the ground plane (x, z). A move is cut into substeps no
// longer than half the radius, so the centre can never cross an obstacle in one go (no
// tunnelling, however thin the obstacle). Each substep moves, then pushes the body back out of
// whatever it now overlaps, along that contact's normal. Pushing out along the normal removes
// exactly the part of the motion that went into the surface and keeps the part along it, so the
// body slides along walls at speed * sin(angle from the normal). At a convex corner the normal
// is the direction from the corner point to the body, which turns smoothly, so the body rounds
// the corner instead of catching on it. In a concave corner the push-outs fight each other; if
// they do not settle within a few iterations the substep is cancelled and the body holds still.

/**
 * An oriented rectangle: centre, half extents along its own x and z, and its yaw as a three.js
 * `rotation.y` (local (x, z) maps to world (c x + s z, -s x + c z)), the same convention as the
 * tower lots and the HQ frame.
 */
export type Box2 = { cx: number; cz: number; hx: number; hz: number; yaw: number };

export type Obstacle =
  | { kind: "box"; box: Box2 }
  | { kind: "segment"; ax: number; az: number; bx: number; bz: number }
  | { kind: "circle"; x: number; z: number; r: number };

export type Vec2 = { x: number; z: number };

/** Signed distance from a point to an obstacle's surface (negative inside a box or circle), with the outward normal. */
export type Contact = { d: number; nx: number; nz: number };

/** Most push-out passes per substep. */
const ITERATIONS = 3;
/** Overlap below this counts as touching, not penetrating. */
const SLOP = 1e-4;
/** A contact this close (metres of gap) bounds the motion of the next substep. */
const TOUCH = 1e-3;

const out: Contact = { d: 0, nx: 0, nz: 0 };

/**
 * Distance and outward normal from (x, z) to an obstacle. Writes into and returns a shared
 * object: copy the fields before the next call.
 */
export function contactWith(o: Obstacle, x: number, z: number): Contact {
  if (o.kind === "circle") {
    const dx = x - o.x;
    const dz = z - o.z;
    const len = Math.hypot(dx, dz);
    out.d = len - o.r;
    if (len > 1e-12) {
      out.nx = dx / len;
      out.nz = dz / len;
    } else {
      out.nx = 1;
      out.nz = 0;
    }
    return out;
  }
  if (o.kind === "segment") {
    const ex = o.bx - o.ax;
    const ez = o.bz - o.az;
    const l2 = ex * ex + ez * ez;
    const t = l2 > 1e-12 ? Math.min(Math.max(((x - o.ax) * ex + (z - o.az) * ez) / l2, 0), 1) : 0;
    const dx = x - (o.ax + ex * t);
    const dz = z - (o.az + ez * t);
    const len = Math.hypot(dx, dz);
    out.d = len;
    if (len > 1e-12) {
      out.nx = dx / len;
      out.nz = dz / len;
    } else if (l2 > 1e-12) {
      // On the line itself: either side will do; the caller never gets here when moving in small steps.
      const el = Math.sqrt(l2);
      out.nx = -ez / el;
      out.nz = ex / el;
    } else {
      out.nx = 1;
      out.nz = 0;
    }
    return out;
  }
  const b = o.box;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const wx = x - b.cx;
  const wz = z - b.cz;
  // World to box-local is the transpose of the rotation.
  const lx = c * wx - s * wz;
  const lz = s * wx + c * wz;
  const qx = Math.min(Math.max(lx, -b.hx), b.hx);
  const qz = Math.min(Math.max(lz, -b.hz), b.hz);
  let nlx: number;
  let nlz: number;
  if (qx !== lx || qz !== lz) {
    const dx = lx - qx;
    const dz = lz - qz;
    const len = Math.hypot(dx, dz);
    out.d = len;
    nlx = dx / len;
    nlz = dz / len;
  } else {
    // Inside: the nearest face decides.
    const px = b.hx - Math.abs(lx);
    const pz = b.hz - Math.abs(lz);
    if (px < pz) {
      out.d = -px;
      nlx = lx >= 0 ? 1 : -1;
      nlz = 0;
    } else {
      out.d = -pz;
      nlx = 0;
      nlz = lz >= 0 ? 1 : -1;
    }
  }
  out.nx = c * nlx + s * nlz;
  out.nz = -s * nlx + c * nlz;
  return out;
}

/** Smallest signed clearance (distance minus radius) from (x, z) to any obstacle, or Infinity. */
export function clearance(x: number, z: number, radius: number, obstacles: readonly Obstacle[]): number {
  let best = Infinity;
  for (const o of obstacles) best = Math.min(best, contactWith(o, x, z).d - radius);
  return best;
}

/** Rough distance from (x, z) to an obstacle's nearest point, never more than the true distance. Cheap reject test. */
function lowerBound(o: Obstacle, x: number, z: number): number {
  if (o.kind === "circle") return Math.hypot(x - o.x, z - o.z) - o.r;
  if (o.kind === "segment") {
    const mx = (o.ax + o.bx) / 2;
    const mz = (o.az + o.bz) / 2;
    return Math.hypot(x - mx, z - mz) - Math.hypot(o.bx - o.ax, o.bz - o.az) / 2;
  }
  return Math.hypot(x - o.box.cx, z - o.box.cz) - Math.hypot(o.box.hx, o.box.hz);
}

/** The obstacles that could touch a body of `radius` anywhere within `range` of (x, z). */
export function obstaclesNear(obstacles: readonly Obstacle[], x: number, z: number, range: number): Obstacle[] {
  const keep: Obstacle[] = [];
  for (const o of obstacles) if (lowerBound(o, x, z) <= range) keep.push(o);
  return keep;
}

/**
 * Pushes (x, z) out of every obstacle it overlaps, deepest first, up to ITERATIONS passes.
 * Returns true when the result is clear of everything (within SLOP).
 */
function resolve(p: Vec2, radius: number, obstacles: readonly Obstacle[]): boolean {
  for (let iter = 0; iter < ITERATIONS; iter++) {
    let deepest = SLOP;
    let nx = 0;
    let nz = 0;
    for (const o of obstacles) {
      const c = contactWith(o, p.x, p.z);
      const pen = radius - c.d;
      if (pen > deepest) {
        deepest = pen;
        nx = c.nx;
        nz = c.nz;
      }
    }
    if (deepest <= SLOP) return true;
    p.x += nx * deepest;
    p.z += nz * deepest;
  }
  return clearance(p.x, p.z, radius, obstacles) >= -SLOP;
}

type Plane = { nx: number; nz: number; g: number };
const planes: Plane[] = [];

const feasible = (mx: number, mz: number, n: number): boolean => {
  for (let i = 0; i < n; i++) {
    const p = planes[i];
    if (mx * p.nx + mz * p.nz < -p.g - 1e-9) return false;
  }
  return true;
};

/**
 * The motion closest to (mx, mz) that keeps every contact in `planes[0..n)` satisfied:
 * m . normal >= -gap. Every obstacle is convex, so its distance grows at least as fast as this
 * linear bound: a motion that satisfies it never ends inside the obstacle. With one active
 * contact the result slides along it; with two (a concave corner) it stops at the corner point.
 */
function clipMotion(mx: number, mz: number, n: number, outMove: Vec2): void {
  outMove.x = mx;
  outMove.z = mz;
  if (feasible(mx, mz, n)) return;
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  for (let i = 0; i < n; i++) {
    const p = planes[i];
    const v = mx * p.nx + mz * p.nz + p.g;
    if (v >= 0) continue;
    const cx = mx - p.nx * v;
    const cz = mz - p.nz * v;
    const d2 = (cx - mx) ** 2 + (cz - mz) ** 2;
    if (d2 < best && feasible(cx, cz, n)) {
      best = d2;
      bx = cx;
      bz = cz;
    }
  }
  if (best === Infinity) {
    // Two contacts active at once: the corner point where both bounds meet.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a = planes[i];
        const b = planes[j];
        const det = a.nx * b.nz - a.nz * b.nx;
        if (Math.abs(det) < 1e-9) continue;
        const cx = (-a.g * b.nz + b.g * a.nz) / det;
        const cz = (-b.g * a.nx + a.g * b.nx) / det;
        const d2 = (cx - mx) ** 2 + (cz - mz) ** 2;
        if (d2 < best && feasible(cx, cz, n)) {
          best = d2;
          bx = cx;
          bz = cz;
        }
      }
    }
  }
  if (best === Infinity) {
    bx = 0;
    bz = 0;
  }
  outMove.x = bx;
  outMove.z = bz;
}

/**
 * Where a body of `radius` at `pos` ends up after trying to move by `move`: the full move when
 * nothing is in the way, otherwise the move slid along whatever blocks it. `pos` should be clear
 * of the obstacles (a body that starts overlapping one is pushed out first). Never returns a
 * position closer than `radius` to any obstacle, except where `pos` itself was and could not be
 * pushed out.
 */
export function slideStep(pos: Vec2, move: Vec2, radius: number, obstacles: readonly Obstacle[]): Vec2 {
  const p = { x: pos.x, z: pos.z };
  if (obstacles.length === 0) return { x: p.x + move.x, z: p.z + move.z };
  // A body that starts inside something (a layout change, a teleport) is pushed out first.
  if (clearance(p.x, p.z, radius, obstacles) < -SLOP) {
    const q = { x: p.x, z: p.z };
    if (resolve(q, radius, obstacles)) {
      p.x = q.x;
      p.z = q.z;
    }
  }
  const len = Math.hypot(move.x, move.z);
  if (len < 1e-12) return p;
  const steps = Math.max(1, Math.ceil(len / (radius / 2)));
  const sx = move.x / steps;
  const sz = move.z / steps;
  const q = { x: 0, z: 0 };
  const m = { x: 0, z: 0 };
  for (let i = 0; i < steps; i++) {
    // Contacts the body is touching bound the motion as m . normal >= -gap. A contact that is
    // still ahead joins the bounds only if the move would end inside it (a bound on a contact
    // that is never reached would be too strict at a vertex).
    let n = 0;
    const addPlane = (nx: number, nz: number, g: number) => {
      if (n === planes.length) planes.push({ nx: 0, nz: 0, g: 0 });
      const pl = planes[n++];
      pl.nx = nx;
      pl.nz = nz;
      pl.g = Math.max(g, 0);
    };
    for (const o of obstacles) {
      const c = contactWith(o, p.x, p.z);
      if (c.d - radius <= TOUCH) addPlane(c.nx, c.nz, c.d - radius);
    }
    for (let pass = 0; pass < ITERATIONS; pass++) {
      clipMotion(sx, sz, n, m);
      q.x = p.x + m.x;
      q.z = p.z + m.z;
      let added = false;
      for (const o of obstacles) {
        if (contactWith(o, q.x, q.z).d - radius >= -SLOP) continue;
        const c = contactWith(o, p.x, p.z);
        addPlane(c.nx, c.nz, c.d - radius);
        added = true;
      }
      if (!added) break;
    }
    // Anything the bounds still miss (the curve of a corner within one substep): push out. If
    // that does not settle, hold still for this substep.
    if (resolve(q, radius, obstacles)) {
      p.x = q.x;
      p.z = q.z;
    }
  }
  return p;
}
