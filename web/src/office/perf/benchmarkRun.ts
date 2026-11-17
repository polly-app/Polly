// One benchmark run: drives the player along the benchmark path through injected controls, collects
// per-segment samples and builds the report. No React and no three.js, so tests drive it with fakes.

import { benchmarkSegments, PATH_TICK, type PathFrame, samplePath, type Segment } from "./benchmarkPath";
import { type BenchmarkReport, beginSpans, buildReport, type DprChange, endSpans, type SegmentSamples } from "./report";

export type RunDeps = {
  /** `playerControl` from explore/Explorer. */
  player: { locked: boolean; place: { x: number; z: number; yaw: number } | null; glide: { x: number; z: number; yaw: number; duration: number } | null };
  /** `exploreInput`. */
  input: { suspended: boolean; reset(): void };
  /** The interior store, reduced to what the runner uses. */
  interior: { active(): boolean; level(): number; riding(): boolean; startRide(level: number): boolean };
  /** Where the capture-phase Escape listener goes (the window). */
  keys: { addEventListener(type: "keydown", l: (e: { key: string; stopPropagation?(): void; preventDefault?(): void }) => void, capture: boolean): void; removeEventListener(type: "keydown", l: (e: { key: string }) => void, capture: boolean): void };
  frame: PathFrame;
  /**
   * Instead of the walk through the HQ's doors: go into a department's tower (E at its door). The
   * walk-in segment then measures that, and the rides are the tower's.
   */
  enter?: () => void;
  /** Report header values read at the end of the run. */
  header(): Omit<BenchmarkReport, "version" | "segments" | "seed" | "dprChanges">;
  onEnd(report: BenchmarkReport, partial: boolean): void;
};

/** What the renderer saw this frame. */
export type FrameSample = { frameMs: number; drawCalls: number; triangles: number; textures: number; textureMemoryBytes: number; programs: number };

/** Path seconds between the waypoints the runner glides the player to. */
const WAYPOINT = 0.25;
/** 20 s of ticks at 120 Hz. */
const HOLD_LIMIT = 2400;

type RideStep = "up" | "upWait" | "down" | "downWait" | "done";

export class BenchmarkRun {
  readonly segments: Segment[];
  pathTime = 0;
  running = true;
  private index = -1;
  private current: (SegmentSamples & { frameTimes: number[] }) | null = null;
  private done: SegmentSamples[] = [];
  private nextWaypoint = 0;
  private ride: RideStep = "up";
  private walkStarted = false;
  /** Ticks the path time has been held at the end of an unfinished ride. */
  private held = 0;
  /** Wall ms per path ms, smoothed: glides are timed in wall seconds. */
  private wallPerPath = 1;
  private readonly prev: { locked: boolean; suspended: boolean };
  readonly dprChanges: DprChange[] = [];
  private readonly onKey = (e: { key: string; stopPropagation?(): void; preventDefault?(): void }) => {
    if (e.key !== "Escape") return;
    e.stopPropagation?.();
    e.preventDefault?.();
    this.stop(true);
  };

  constructor(
    readonly seed: number,
    activeFloors: readonly number[],
    private readonly deps: RunDeps,
  ) {
    this.segments = benchmarkSegments(activeFloors);
    this.prev = { locked: deps.player.locked, suspended: deps.input.suspended };
    deps.player.locked = true;
    deps.input.suspended = true;
    deps.input.reset();
    deps.keys.addEventListener("keydown", this.onKey, true);
  }

  /** Records a device pixel ratio change at the current path time. */
  noteDpr(from: number, to: number): void {
    if (this.running) this.dprChanges.push({ pathTime: this.pathTime, from, to });
  }

  /** One rAF tick. */
  tick(s: FrameSample): void {
    if (!this.running) return;
    const seg = this.segments.find((g) => this.pathTime < g.end) ?? null;
    if (!seg) {
      this.finishSegment(s);
      this.stop(false);
      return;
    }
    const i = this.segments.indexOf(seg);
    if (i !== this.index) {
      // A ride segment only ends once the lift is back in the lobby: hold the path time until then.
      // A ride that never completes (no lift, a stuck floor) gives up after HOLD_LIMIT ticks.
      if (this.current && this.currentSeg()?.kind === "ride" && this.ride !== "done" && ++this.held < HOLD_LIMIT) {
        this.pathTime = this.currentSeg()!.end - PATH_TICK / 2;
        this.sample(s);
        this.driveRide(this.currentSeg()!);
        return;
      }
      this.finishSegment(s);
      this.startSegment(i, s);
    }
    this.sample(s);
    this.drive(seg);
    this.wallPerPath += (Math.min(Math.max(s.frameMs / 1000 / PATH_TICK, 0.25), 8) - this.wallPerPath) * 0.1;
    this.pathTime += PATH_TICK;
  }

  /** Ends the run. `partial` when stopped early (Escape). Restores the player's controls. */
  stop(partial: boolean): void {
    if (!this.running) return;
    this.running = false;
    if (this.current) this.finishSegment(null);
    this.deps.player.locked = this.prev.locked;
    this.deps.input.suspended = this.prev.suspended;
    this.deps.player.glide = null;
    this.deps.keys.removeEventListener("keydown", this.onKey, true);
    const report = buildReport({ ...this.deps.header(), seed: this.seed, dprChanges: this.dprChanges }, this.done);
    this.deps.onEnd(report, partial);
  }

  private currentSeg(): Segment | null {
    return this.index >= 0 ? this.segments[this.index] : null;
  }

  private startSegment(i: number, s: FrameSample) {
    this.index = i;
    const seg = this.segments[i];
    beginSpans();
    this.current = {
      id: seg.id,
      kind: seg.kind,
      frameTimes: [],
      peakDrawCalls: 0,
      peakTriangles: 0,
      textures: s.textures,
      textureMemoryBytes: s.textureMemoryBytes,
      programsAtStart: s.programs,
      programsAtEnd: s.programs,
    };
    this.nextWaypoint = seg.start;
    this.ride = "up";
    this.held = 0;
    this.walkStarted = false;
    if (seg.kind === "outdoor") {
      const p = samplePath(this.seed, seg.start, this.segments, this.deps.frame).player;
      this.deps.player.place = { x: p.x, z: p.z, yaw: p.yaw };
      this.nextWaypoint = seg.start + WAYPOINT;
    }
  }

  private sample(s: FrameSample) {
    const c = this.current;
    if (!c) return;
    c.frameTimes.push(s.frameMs);
    if (s.drawCalls > c.peakDrawCalls) c.peakDrawCalls = s.drawCalls;
    if (s.triangles > c.peakTriangles) c.peakTriangles = s.triangles;
    c.textures = Math.max(c.textures, s.textures);
    c.textureMemoryBytes = Math.max(c.textureMemoryBytes, s.textureMemoryBytes);
    c.programsAtEnd = s.programs;
  }

  private finishSegment(s: FrameSample | null) {
    const c = this.current;
    if (!c) return;
    if (s) this.sample(s);
    const spans = endSpans();
    this.done.push({ ...c, spans });
    this.current = null;
  }

  private drive(seg: Segment) {
    const p = this.deps.player;
    if (seg.kind === "outdoor") {
      if (this.pathTime + 1e-9 >= this.nextWaypoint - WAYPOINT) {
        const target = samplePath(this.seed, Math.min(this.nextWaypoint, seg.end), this.segments, this.deps.frame).player;
        p.glide = { x: target.x, z: target.z, yaw: target.yaw, duration: WAYPOINT * this.wallPerPath };
        this.nextWaypoint += WAYPOINT;
      }
    } else if (seg.kind === "walk-in") {
      if (!this.walkStarted && !this.deps.interior.active()) {
        this.walkStarted = true;
        if (this.deps.enter) {
          this.deps.enter();
          return;
        }
        const from = samplePath(this.seed, seg.start, this.segments, this.deps.frame).player;
        const to = samplePath(this.seed, seg.end - PATH_TICK, this.segments, this.deps.frame).player;
        p.place = { x: from.x, z: from.z, yaw: from.yaw };
        p.glide = { x: to.x, z: to.z, yaw: to.yaw, duration: 2.4 * this.wallPerPath };
      }
    } else {
      this.driveRide(seg);
    }
  }

  private driveRide(seg: Segment) {
    const it = this.deps.interior;
    const level = seg.level ?? 0;
    const backAt = seg.start + (seg.end - seg.start) / 2;
    switch (this.ride) {
      case "up":
        if (!it.active()) return;
        if (!it.riding() && it.level() === level) this.ride = "upWait";
        else if (!it.riding() && it.level() === 0 && it.startRide(level)) this.ride = "upWait";
        return;
      case "upWait":
        if (!it.riding() && it.level() === level && this.pathTime >= backAt) this.ride = "down";
        return;
      case "down":
        if (!it.riding() && it.startRide(0)) this.ride = "downWait";
        return;
      case "downWait":
        if (!it.riding() && it.level() === 0) this.ride = "done";
        return;
      case "done":
        return;
    }
  }
}
