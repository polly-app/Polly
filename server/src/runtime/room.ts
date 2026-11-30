// One run of a room: the shape the rooms are written against (connections with
// state, key-value storage, an alarm), rebuilt for each event from the store and written back
// with one commit. Nothing lives between runs: what a room needs next time is in storage.
//
// - Reads come from what `Store.load` returned; writes are buffered here until the commit, so a
//   run whose commit conflicts is thrown away whole and run again (`runtime.ts`).
// - Sends and closes are buffered too and go out only after the commit lands.
// - A socket's own fields (its movement, `last`, rate limiter, ping) are written without a version
//   check; anything else bumps the room's version.

import type { Limiter } from "../limits";
import { type Commit, type ConnOp, type ConnRecord, DELETED, type Loaded, type Outgoing, type RoomKind } from "../ports";

/** An alarm this far past due was lost (its wake never ran): it counts as none, so it is set again. */
const LOST_ALARM_MS = 30_000;
/** A socket's own fields, written without the room's version: its movement and when it last spoke. */
const SELF_FIELDS = new Set(["s", "last"]);

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export class Conn<S = unknown> {
  /** The state as loaded (JSON), to find what changed. */
  readonly loaded: string;
  private st: S | null;
  limiter: Limiter | null;
  constructor(
    readonly id: string,
    private readonly run: Run,
    rec: Pick<ConnRecord, "state" | "lim">,
    readonly pinged: number,
    readonly isNew: boolean,
  ) {
    this.st = (rec.state as S | null) ?? null;
    this.loaded = JSON.stringify(this.st);
    this.limiter = rec.lim ? { ...rec.lim, bigs: [...rec.lim.bigs] } : null;
  }

  get state(): S | null {
    return this.st;
  }

  setState(s: S | null) {
    this.st = clone(s);
  }

  send(data: string) {
    this.run.out(this.id, { data });
  }

  close(code: number, reason: string) {
    this.run.out(this.id, { close: code, reason });
  }
}

/** The subset of `DurableObjectStorage` the rooms use. Values are JSON. */
export class RoomStorage {
  private writes = new Map<string, string | typeof DELETED>();
  constructor(
    private readonly loaded: Map<string, unknown>,
    private readonly run: Run,
  ) {}

  private read(key: string): unknown {
    const w = this.writes.get(key);
    if (w === DELETED) return undefined;
    if (w !== undefined) return JSON.parse(w);
    return clone(this.loaded.get(key));
  }

  private keys(): string[] {
    const all = new Set([...this.loaded.keys(), ...this.writes.keys()]);
    return [...all].filter((k) => this.writes.get(k) !== DELETED).sort();
  }

  get<T = unknown>(key: string): Promise<T | undefined>;
  get<T = unknown>(keys: string[]): Promise<Map<string, T>>;
  async get<T>(k: string | string[]): Promise<T | undefined | Map<string, T>> {
    if (typeof k === "string") return this.read(k) as T | undefined;
    const out = new Map<string, T>();
    for (const key of k) {
      const v = this.read(key);
      if (v !== undefined) out.set(key, v as T);
    }
    return out;
  }

  put<T>(key: string, value: T): Promise<void>;
  put<T>(entries: Record<string, T>): Promise<void>;
  async put<T>(k: string | Record<string, T>, value?: T): Promise<void> {
    const entries = typeof k === "string" ? { [k]: value } : k;
    for (const [key, v] of Object.entries(entries)) {
      if (v === undefined) throw new Error(`storage.put(${key}): undefined`);
      this.writes.set(key, JSON.stringify(v));
    }
  }

  delete(key: string): Promise<boolean>;
  delete(keys: string[]): Promise<number>;
  async delete(k: string | string[]): Promise<boolean | number> {
    const list = typeof k === "string" ? [k] : k;
    let n = 0;
    for (const key of list) {
      if (this.read(key) !== undefined) n++;
      this.writes.set(key, DELETED);
    }
    return typeof k === "string" ? n > 0 : n;
  }

  async deleteAll(): Promise<void> {
    for (const key of this.keys()) this.writes.set(key, DELETED);
    this.run.meta.alarm = null;
  }

  async list<T = unknown>(opts: { prefix?: string } = {}): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    for (const key of this.keys()) if (!opts.prefix || key.startsWith(opts.prefix)) out.set(key, this.read(key) as T);
    return out;
  }

  async getAlarm(): Promise<number | null> {
    const a = this.run.meta.alarm;
    return a !== null && a < Date.now() - LOST_ALARM_MS ? null : a;
  }

  async setAlarm(at: number | Date): Promise<void> {
    this.run.meta.alarm = typeof at === "number" ? at : at.getTime();
  }

  async deleteAlarm(): Promise<void> {
    this.run.meta.alarm = null;
  }

  /** The buffered writes, for the commit. */
  changes(): Map<string, unknown | typeof DELETED> {
    const out = new Map<string, unknown | typeof DELETED>();
    for (const [k, w] of this.writes) {
      if (w === DELETED) {
        if (this.loaded.has(k)) out.set(k, DELETED);
      } else if (JSON.stringify(this.loaded.get(k)) !== w) out.set(k, JSON.parse(w));
    }
    return out;
  }
}

/** What a room calls on its platform beyond its own storage and sockets. */
export type RoomServices = {
  /** Makes a new office (the owner's new link), with what `POST /api/offices` would store. */
  createOffice(code: string, body: { owner: string | null; links: number[] }): Promise<boolean>;
  log(line: string): void;
};

/** One run's buffered state. */
export class Run {
  readonly meta: { alarm: number | null; gameAt: number | null };
  readonly storage: RoomStorage;
  private readonly conns = new Map<string, Conn>();
  private readonly dropped = new Set<string>();
  private readonly outbox: { connId: string; m: Outgoing }[] = [];
  /** Sockets whose messages wait in their record (they cannot take any yet). */
  readonly deferred = new Set<string>();
  /** Pending messages of a socket to send ahead of this run's, cleared from its record. */
  private readonly delivered = new Set<string>();

  constructor(
    readonly kind: RoomKind,
    readonly name: string,
    readonly loaded: Loaded,
    readonly services: RoomServices,
  ) {
    this.meta = { alarm: loaded.meta.alarm, gameAt: loaded.meta.gameAt };
    this.storage = new RoomStorage(loaded.kv, this);
    for (const r of loaded.conns) this.conns.set(r.id, new Conn(r.id, this, r, r.pinged, false));
  }

  get version(): number {
    return this.loaded.meta.version;
  }

  /** A socket that just connected: a fresh record. */
  addConn(id: string): Conn {
    const c = new Conn(id, this, { state: null, lim: null }, 0, true);
    this.conns.set(id, c);
    return c;
  }

  conn<S>(id: string): Conn<S> | undefined {
    return this.dropped.has(id) ? undefined : (this.conns.get(id) as Conn<S> | undefined);
  }

  /** The socket's record goes (it closed). */
  dropConn(id: string) {
    this.dropped.add(id);
  }

  connections<S>(): Conn<S>[] {
    return [...this.conns.values()].filter((c) => !this.dropped.has(c.id)) as Conn<S>[];
  }

  /** The record's pending messages, to send first (and clear). */
  takePending(id: string): Outgoing[] {
    const rec = this.loaded.conns.find((c) => c.id === id);
    if (!rec?.pending?.length) return [];
    this.delivered.add(id);
    return rec.pending;
  }

  out(connId: string, m: Outgoing) {
    this.outbox.push({ connId, m });
  }

  /** Sends ahead of everything else in this run (a socket's pending messages). */
  outFirst(connId: string, list: Outgoing[]) {
    this.outbox.unshift(...list.map((m) => ({ connId, m })));
  }

  /** The commit for this run, or null when nothing changed. `self`: the socket that sent the event. */
  commit(self: string | null): Commit | null {
    const kv = this.storage.changes();
    const conns = new Map<string, ConnOp>();
    const pendingFor = new Map<string, Outgoing[]>();
    for (const { connId, m } of this.outbox) {
      if (!this.deferred.has(connId)) continue;
      pendingFor.set(connId, [...(pendingFor.get(connId) ?? []), m]);
    }
    for (const c of this.conns.values()) {
      if (this.dropped.has(c.id)) {
        if (!c.isNew) conns.set(c.id, { del: true });
        continue;
      }
      const rec = this.loaded.conns.find((r) => r.id === c.id);
      if (c.isNew) {
        conns.set(c.id, { put: { state: c.state as Record<string, unknown> | null, pinged: 0, lim: c.limiter, pending: pendingFor.get(c.id) ?? null } });
        continue;
      }
      const now = JSON.stringify(c.state);
      const set: Record<string, unknown> = {};
      const unset: string[] = [];
      if (now !== c.loaded) {
        const before = (JSON.parse(c.loaded) ?? {}) as Record<string, unknown>;
        const after = (c.state ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(after)) if (JSON.stringify(before[k]) !== JSON.stringify(v)) set[k] = v;
        for (const k of Object.keys(before)) if (!(k in after)) unset.push(k);
      }
      const lim = JSON.stringify(c.limiter) !== JSON.stringify(rec?.lim ?? null) ? c.limiter ?? undefined : undefined;
      const pending = pendingFor.has(c.id) ? [...(rec?.pending ?? []), ...pendingFor.get(c.id)!] : this.delivered.has(c.id) ? null : undefined;
      if (Object.keys(set).length || unset.length || lim || pending !== undefined) conns.set(c.id, { set, unset, ...(lim ? { lim } : {}), ...(pending !== undefined ? { pending } : {}) });
    }
    const meta: Commit["meta"] = {};
    if (this.meta.alarm !== this.loaded.meta.alarm) meta.alarm = this.meta.alarm;
    if (this.meta.gameAt !== this.loaded.meta.gameAt) meta.gameAt = this.meta.gameAt;
    const ownOnly = (id: string, op: ConnOp) => id === self && "set" in op && !op.unset.length && Object.keys(op.set).every((k) => SELF_FIELDS.has(k));
    const roomWide = kv.size > 0 || Object.keys(meta).length > 0 || [...conns].some(([id, op]) => !ownOnly(id, op));
    if (!roomWide && conns.size === 0) return null;
    if (roomWide) return { version: this.version, meta, conns, kv };
    const own = conns.get(self!) as Extract<ConnOp, { set: unknown }>;
    const s = own.set.s as { seq?: number } | null | undefined;
    return { version: null, conns, kv, ...(s && typeof s.seq === "number" ? { seq: s.seq } : {}) };
  }

  /** The messages to send after the commit, in order, except those kept for deferred sockets. */
  sends(): { connId: string; m: Outgoing }[] {
    return this.outbox.filter((o) => !this.deferred.has(o.connId));
  }
}

/** The base of a room: what the rooms use of their platform. */
export abstract class Room<S = unknown> {
  readonly name: string;
  readonly ctx: {
    storage: RoomStorage;
    getWebSocketAutoResponseTimestamp(conn: Conn<S>): Date | null;
  };
  constructor(protected readonly run: Run) {
    this.name = run.name;
    this.ctx = {
      storage: run.storage,
      getWebSocketAutoResponseTimestamp: (conn) => (conn.pinged ? new Date(conn.pinged) : null),
    };
  }

  getConnections<T = S>(): Conn<T>[] {
    return this.run.connections<T>();
  }

  getConnection<T = S>(id: string): Conn<T> | undefined {
    return this.run.conn<T>(id);
  }

  abstract onStart(): Promise<void>;
  abstract onConnect(conn: Conn<S>): Promise<void>;
  abstract onMessage(conn: Conn<S>, message: string): Promise<void>;
  abstract onClose(conn: Conn<S>): void | Promise<void>;
  abstract onAlarm(): Promise<void>;
  /** The game deadline came (offices only). */
  async onGameWake(): Promise<void> {}
  /** Last writes before the run's commit (what a feature keeps between messages). */
  async beforeCommit(): Promise<void> {}
}
