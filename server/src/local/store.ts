// The store in memory, with the same rules as DynamoDB's (`aws/store.ts`): a room-wide commit
// checks the version, a socket's own fields need the socket to exist (and a newer `seq` for its
// movement), and every value goes in and out as a copy.

import { type Commit, type CommitResult, type ConnOp, type ConnRecord, DELETED, type Loaded, type RoomMeta, type Store } from "../ports";

type Room = { meta: RoomMeta; conns: Map<string, Omit<ConnRecord, "id"> & { seq?: number }>; kv: Map<string, string> };
const copy = <T>(v: T): T => (v === undefined || v === null ? v : (JSON.parse(JSON.stringify(v)) as T));

export class MemoryStore implements Store {
  private rooms = new Map<string, Room>();
  private items = new Map<string, { value: string; exp: number | null }>();

  private room(pk: string): Room {
    let r = this.rooms.get(pk);
    if (!r) this.rooms.set(pk, (r = { meta: { version: 0, alarm: null, gameAt: null }, conns: new Map(), kv: new Map() }));
    return r;
  }

  async load(pk: string): Promise<Loaded> {
    const r = this.room(pk);
    return {
      meta: { ...r.meta },
      conns: [...r.conns].map(([id, c]) => ({ id, state: copy(c.state), pinged: c.pinged, lim: copy(c.lim), pending: copy(c.pending) })),
      kv: new Map([...r.kv].map(([k, v]) => [k, JSON.parse(v) as unknown])),
    };
  }

  async check(pk: string, version: number): Promise<boolean> {
    return this.room(pk).meta.version === version;
  }

  async commit(pk: string, c: Commit): Promise<CommitResult> {
    const r = this.room(pk);
    if (c.version === null) {
      const [id, op] = [...c.conns][0] ?? [];
      const cur = id ? r.conns.get(id) : undefined;
      if (!id || !op || !cur || !("set" in op)) return "gone";
      if (c.seq !== undefined && cur.seq !== undefined && cur.seq >= c.seq) return "conflict";
      this.apply(cur, op);
      if (c.seq !== undefined) cur.seq = c.seq;
      return "ok";
    }
    if (r.meta.version !== c.version) return "conflict";
    r.meta.version++;
    if (c.meta && "alarm" in c.meta) r.meta.alarm = c.meta.alarm ?? null;
    if (c.meta && "gameAt" in c.meta) r.meta.gameAt = c.meta.gameAt ?? null;
    for (const [id, op] of c.conns) {
      if ("del" in op) r.conns.delete(id);
      else if ("put" in op) r.conns.set(id, copy(op.put));
      else {
        const cur = r.conns.get(id);
        if (cur) this.apply(cur, op);
      }
      // A socket's movement written with the room keeps its `seq` for the fields-only check.
      const s = "set" in op ? (op.set.s as { seq?: number } | undefined) : "put" in op ? (op.put.state?.s as { seq?: number } | undefined) : undefined;
      const cur = r.conns.get(id);
      if (cur && s && typeof s.seq === "number") cur.seq = s.seq;
    }
    for (const [k, v] of c.kv) {
      if (v === DELETED) r.kv.delete(k);
      else r.kv.set(k, JSON.stringify(v));
    }
    return "ok";
  }

  private apply(cur: Omit<ConnRecord, "id"> & { seq?: number }, op: Extract<ConnOp, { set: unknown }>) {
    if (Object.keys(op.set).length || op.unset.length) {
      const st = { ...(cur.state ?? {}), ...copy(op.set) };
      for (const k of op.unset) delete st[k];
      cur.state = st;
    }
    if (op.pinged !== undefined) cur.pinged = op.pinged;
    if (op.lim !== undefined) cur.lim = copy(op.lim);
    if (op.pending !== undefined) cur.pending = copy(op.pending);
  }

  private live(key: string) {
    const it = this.items.get(key);
    if (it && it.exp !== null && it.exp < Date.now()) {
      this.items.delete(key);
      return undefined;
    }
    return it;
  }

  async get<T>(pk: string, sk: string): Promise<T | null> {
    const it = this.live(`${pk}|${sk}`);
    return it ? (JSON.parse(it.value) as T) : null;
  }

  async put(pk: string, sk: string, value: object, ttlSec?: number) {
    this.items.set(`${pk}|${sk}`, { value: JSON.stringify(value), exp: ttlSec ? Date.now() + ttlSec * 1000 : null });
  }

  async delete(pk: string, sk: string) {
    this.items.delete(`${pk}|${sk}`);
  }

  async add(pk: string, sk: string, by: number, ttlSec?: number): Promise<number> {
    const key = `${pk}|${sk}`;
    const it = this.live(key);
    const n = (it ? (JSON.parse(it.value) as { n: number }).n : 0) + by;
    this.items.set(key, { value: JSON.stringify({ n }), exp: it?.exp ?? (ttlSec ? Date.now() + ttlSec * 1000 : null) });
    return n;
  }
}
