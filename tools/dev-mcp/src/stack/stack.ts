// The stack's state: which parts run, where, since when, and who owns them (requirements 2.1-2.9).

import { resolve } from "node:path";
import type { BackendAddress, StackContext, StackHandle } from "../context.ts";
import { DevError, errorWords } from "../run.ts";
import { applySeed, seedDir } from "../scenario/seeds.ts";
import { startBackend } from "./backend.ts";
import { planFakes, realRunRefusal, type FakesPlan } from "./fakes.ts";
import { probe } from "./probe.ts";
import { startServer } from "./server.ts";
import { stopChild, type Child } from "./spawn.ts";
import { startWeb } from "./web.ts";

export const PART_NAMES = ["backend", "web", "server"] as const;
export type PartName = (typeof PART_NAMES)[number];

type Part = {
  name: PartName;
  url: string;
  /** False for a server polly-dev found already running: reported, reused, never stopped. */
  owned: boolean;
  child: Child | null;
  since: Date;
  notes: string[];
  token?: string;
  version?: string | null;
};

export type UpOptions = { parts?: PartName[]; fakes?: { off?: string[] }; dataDir?: string; webPort?: number; seed?: string };

export class Stack implements StackHandle {
  private parts = new Map<PartName, Part>();
  private fakes: FakesPlan | null = null;
  private dataDir: string | null = null;

  constructor(private ctx: StackContext) {}

  backend(): BackendAddress | null {
    const p = this.live("backend");
    return p?.token ? { url: p.url, token: p.token } : null;
  }
  requireBackend(): BackendAddress {
    const b = this.backend();
    if (!b) throw new DevError("The backend is not running. Call stack_up first (parts: ['backend']).");
    return b;
  }
  webUrl(): string | null {
    return this.live("web")?.url ?? null;
  }
  requireWeb(): string {
    const u = this.webUrl();
    if (!u) throw new DevError("The web dev server is not running. Call stack_up first (parts: ['web']).");
    return u;
  }
  serverUrl(): string | null {
    return this.live("server")?.url ?? null;
  }
  requireServer(): string {
    const u = this.serverUrl();
    if (!u) throw new DevError("The multiplayer server is not running. Call stack_up first (parts: ['server']).");
    return u;
  }

  /** The data folder of the backend polly-dev started, or null (seed_save reads it). */
  currentDataDir(): string | null {
    return this.live("backend") ? this.dataDir : null;
  }

  /** Stops some parts only (scenarios restart the backend on a fresh data folder, keeping web up). */
  async stopParts(names: PartName[]): Promise<string[]> {
    const stopped: string[] = [];
    for (const name of names) {
      const p = this.parts.get(name);
      if (!p) continue;
      if (p.owned && p.child) {
        await stopChild(p.child);
        stopped.push(name);
      }
      this.parts.delete(name);
      if (name === "backend") {
        this.fakes = null;
        this.dataDir = null;
      }
    }
    if (stopped.length) this.ctx.log.add("polly-dev", `stopped ${stopped.join(", ")}`);
    return stopped;
  }

  /** A part that is up: owned and its process alive, or reused. */
  private live(name: PartName): Part | null {
    const p = this.parts.get(name);
    if (!p) return null;
    if (p.owned && p.child?.exit) return null;
    return p;
  }

  async up(opts: UpOptions) {
    const wanted = [...new Set(opts.parts?.length ? opts.parts : PART_NAMES)];
    const plan = planFakes(opts.fakes?.off ?? []);
    const refusal = realRunRefusal(plan.off, process.env);
    if (refusal) throw new DevError(refusal);
    // A wrong seed name fails before anything starts.
    if (opts.seed) seedDir(opts.seed);
    this.ctx.pruneRuns();
    const run = this.ctx.run();
    const results = await Promise.all(
      wanted.map(async (name) => {
        const existing = this.live(name);
        if (existing) {
          const notes = ["already running: reused, not started twice"];
          if (name === "backend" && opts.fakes && this.fakes && plan.off.join() !== this.fakes.off.join())
            notes.push("fakes unchanged: the backend keeps the fakes it started with; call stack_down first to change them");
          if (name === "backend" && opts.dataDir && resolve(opts.dataDir) !== this.dataDir) notes.push("dataDir unchanged: call stack_down first to change it");
          if (name === "backend" && opts.seed) notes.push(`seed "${opts.seed}" not applied: the backend was already running; stack_down, then stack_up with the seed`);
          return { ...this.describe(existing), notes: [...notes, ...existing.notes] };
        }
        const t0 = Date.now();
        try {
          const part = await this.start(name, plan, opts.dataDir ? resolve(opts.dataDir) : run.data, opts.webPort, opts.seed);
          this.parts.set(name, part);
          this.ctx.log.add("polly-dev", `${name} ${part.owned ? "started" : "reused"} at ${part.url}`);
          return { ...this.describe(part), readyMs: Date.now() - t0 };
        } catch (e) {
          this.ctx.log.add("polly-dev", `${name} failed: ${errorWords(e)}`, "error");
          return { name, ok: false, error: errorWords(e) };
        }
      }),
    );
    const backendStarted = this.parts.get("backend");
    return {
      ok: results.every((r) => r.ok !== false),
      run: run.dir,
      parts: results,
      ...(wanted.includes("backend") && backendStarted
        ? {
            fakes: { on: this.fakes?.on ?? plan.on, off: this.fakes?.off ?? plan.off, realServicesInUse: this.fakes?.realServices ?? plan.realServices },
            dataDir: this.dataDir,
            auth: "the backend token is held by polly-dev; tools use it, results never show it",
          }
        : {}),
    };
  }

  private async start(name: PartName, plan: FakesPlan, dataDir: string, webPort?: number, seed?: string): Promise<Part> {
    const base = { repoRoot: this.ctx.repoRoot, log: this.ctx.log };
    if (name === "backend") {
      // Copied before the backend starts, so its stores load the seed's office.
      const seeded = seed ? applySeed(seed, dataDir) : null;
      const b = await startBackend({ ...base, dataDir, fakes: plan, acpTap: this.ctx.run().acp, scripts: this.ctx.run().scripts });
      this.fakes = plan;
      this.dataDir = dataDir;
      const notes = plan.off.length ? [`real services in use: ${plan.realServices.join("; ")}`] : ["all fakes on: no key, no network, no cost"];
      if (seeded) notes.push(seeded.note);
      return { name, url: b.url, owned: true, child: b.child, since: b.child.startedAt, notes, token: b.token, version: b.version };
    }
    const s = name === "web" ? await startWeb({ ...base, port: webPort }) : await startServer(base);
    return { name, url: s.url, owned: !!s.child, child: s.child, since: s.child?.startedAt ?? new Date(), notes: s.notes };
  }

  private describe(p: Part) {
    return {
      name: p.name,
      ok: true,
      url: p.url,
      owned: p.owned,
      pid: p.child?.pid ?? null,
      since: p.since.toISOString(),
      ...(p.version !== undefined ? { version: p.version } : {}),
      notes: p.notes,
    };
  }

  async down() {
    const stopped: string[] = [];
    const left: string[] = [];
    await Promise.all(
      [...this.parts.values()].map(async (p) => {
        if (p.owned && p.child) {
          await stopChild(p.child);
          stopped.push(p.name);
        } else left.push(`${p.name} (${p.url}, not started by polly-dev)`);
      }),
    );
    this.parts.clear();
    this.fakes = null;
    this.dataDir = null;
    this.ctx.log.add("polly-dev", `stack down: stopped ${stopped.join(", ") || "nothing"}`);
    return { ok: true, stopped, leftRunning: left };
  }

  async status() {
    const parts = await Promise.all(
      PART_NAMES.map(async (name) => {
        const p = this.parts.get(name);
        if (!p) return { name, state: "stopped" };
        const exited = p.owned && p.child?.exit;
        const answers = !exited && (await probe(name === "backend" ? `${p.url}/health` : p.url, 1500)) !== null;
        return {
          ...this.describe(p),
          state: exited ? `exited (${p.child!.exit!.code ?? p.child!.exit!.signal})` : answers ? "running" : "not answering",
          uptimeSeconds: exited ? null : Math.round((Date.now() - p.since.getTime()) / 1000),
        };
      }),
    );
    return {
      run: this.ctx.run().dir,
      parts,
      ...(this.fakes ? { fakes: { on: this.fakes.on, off: this.fakes.off, realServicesInUse: this.fakes.realServices }, dataDir: this.dataDir } : {}),
    };
  }
}
