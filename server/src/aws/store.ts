// The store on DynamoDB: one table, `pk` and `sk` strings, TTL on `exp` (epoch seconds).
//
// | sk            | Attributes                                                                      |
// | ROOM          | version, alarm, gameAt                                                          |
// | CONN#<id>     | hs (has state), f_<field> per state field, seq (its movement's), pinged, lim, pending |
// | K#<key>       | v (the value as JSON), or blob (an S3 key, for a value over SPILL_AT)           |
// | anything else | v (JSON), exp                                                                   |
//
// A room-wide commit is one TransactWriteItems with `version = :v` on ROOM (past 100 items the
// rest follows in batches: only the office replaced by a new link clears that much). A socket's
// own fields are one UpdateItem that needs the socket to exist and, for movement, a newer seq.

import { ConditionalCheckFailedException, DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { Limiter } from "../limits";
import { type Blobs, type Commit, type CommitResult, type ConnOp, type ConnRecord, DELETED, type Loaded, type Outgoing, type Store } from "../ports";

/** Values bigger than this (as JSON) go to S3; the item keeps a pointer. */
export const SPILL_AT = 32 * 1024;
const TX_MAX = 100;

type Item = Record<string, unknown> & { pk: string; sk: string };
type Update = { Update: { TableName: string; Key: { pk: string; sk: string }; UpdateExpression: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown>; ConditionExpression?: string } };
type Write = Update | { Put: { TableName: string; Item: Item } } | { Delete: { TableName: string; Key: { pk: string; sk: string } } };

const FIELD = /^[A-Za-z0-9_]+$/;

/** SET/REMOVE for a socket's fields and platform attributes. */
function connUpdate(op: Extract<ConnOp, { set: unknown }>): { expr: string; names: Record<string, string>; values: Record<string, unknown> } {
  const sets: string[] = [];
  const removes: string[] = [];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const name = (n: string) => {
    const k = `#n${Object.keys(names).length}`;
    names[k] = n;
    return k;
  };
  const value = (v: unknown) => {
    const k = `:v${Object.keys(values).length}`;
    values[k] = v;
    return k;
  };
  for (const [f, v] of Object.entries(op.set)) {
    if (!FIELD.test(f)) throw new Error(`bad field ${f}`);
    sets.push(`${name(`f_${f}`)} = ${value(JSON.stringify(v))}`);
  }
  if (Object.keys(op.set).length || op.unset.length) sets.push(`${name("hs")} = ${value(true)}`);
  for (const f of op.unset) removes.push(name(`f_${f}`));
  if (op.pinged !== undefined) sets.push(`${name("pinged")} = ${value(op.pinged)}`);
  if (op.lim !== undefined) sets.push(`${name("lim")} = ${value(JSON.stringify(op.lim))}`);
  if (op.pending !== undefined) sets.push(`${name("pending")} = ${value(op.pending === null ? null : JSON.stringify(op.pending))}`);
  const s = op.set.s as { seq?: number } | undefined;
  if (s && typeof s.seq === "number") sets.push(`${name("seq")} = ${value(s.seq)}`);
  const expr = [sets.length ? `SET ${sets.join(", ")}` : "", removes.length ? `REMOVE ${removes.join(", ")}` : ""].filter(Boolean).join(" ");
  return { expr, names, values };
}

function connItem(pk: string, id: string, rec: Omit<ConnRecord, "id">): Item {
  const item: Item = { pk, sk: `CONN#${id}`, hs: rec.state !== null, pinged: rec.pinged, lim: rec.lim ? JSON.stringify(rec.lim) : null, pending: rec.pending ? JSON.stringify(rec.pending) : null };
  for (const [f, v] of Object.entries(rec.state ?? {})) item[`f_${f}`] = JSON.stringify(v);
  const s = rec.state?.s as { seq?: number } | undefined;
  if (s && typeof s.seq === "number") item.seq = s.seq;
  return item;
}

function connRecord(item: Item): ConnRecord {
  const state: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item)) if (k.startsWith("f_") && typeof v === "string") state[k.slice(2)] = JSON.parse(v);
  return {
    id: item.sk.slice("CONN#".length),
    state: item.hs ? state : null,
    pinged: typeof item.pinged === "number" ? item.pinged : 0,
    lim: typeof item.lim === "string" ? (JSON.parse(item.lim) as Limiter) : null,
    pending: typeof item.pending === "string" ? (JSON.parse(item.pending) as Outgoing[]) : null,
  };
}

const failed = (e: unknown) => e instanceof ConditionalCheckFailedException || (e instanceof TransactionCanceledException && (e.CancellationReasons ?? []).some((r) => r.Code === "ConditionalCheckFailed"));

export class DynamoStore implements Store {
  private readonly db: DynamoDBDocumentClient;
  /** The spilled values each room had at its last load here: their blobs go when replaced. */
  private spilled = new Map<string, Map<string, string>>();

  constructor(
    private readonly table: string,
    private readonly blobs: Blobs,
    client = new DynamoDBClient({}),
  ) {
    this.db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  }

  async load(pk: string): Promise<Loaded> {
    const items: Item[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const got = await this.db.send(new QueryCommand({ TableName: this.table, KeyConditionExpression: "pk = :pk", ExpressionAttributeValues: { ":pk": pk }, ConsistentRead: true, ExclusiveStartKey: start }));
      items.push(...((got.Items ?? []) as Item[]));
      start = got.LastEvaluatedKey;
    } while (start);
    const loaded: Loaded = { meta: { version: 0, alarm: null, gameAt: null }, conns: [], kv: new Map() };
    const spilled = new Map<string, string>();
    await Promise.all(
      items.map(async (it) => {
        if (it.sk === "ROOM") loaded.meta = { version: Number(it.version ?? 0), alarm: typeof it.alarm === "number" ? it.alarm : null, gameAt: typeof it.gameAt === "number" ? it.gameAt : null };
        else if (it.sk.startsWith("CONN#")) loaded.conns.push(connRecord(it));
        else if (it.sk.startsWith("K#")) {
          const key = it.sk.slice(2);
          if (typeof it.blob === "string") {
            spilled.set(key, it.blob);
            const body = await this.blobs.get(it.blob);
            if (body !== null) loaded.kv.set(key, JSON.parse(body));
          } else if (typeof it.v === "string") loaded.kv.set(key, JSON.parse(it.v));
        }
      }),
    );
    this.spilled.set(pk, spilled);
    return loaded;
  }

  async check(pk: string, version: number): Promise<boolean> {
    const got = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk, sk: "ROOM" }, ConsistentRead: true, ProjectionExpression: "#ver", ExpressionAttributeNames: { "#ver": "version" } }));
    return Number(got.Item?.version ?? 0) === version;
  }

  async commit(pk: string, c: Commit): Promise<CommitResult> {
    return c.version === null ? this.own(pk, c) : this.roomWide(pk, c, c.version);
  }

  /** A socket's own fields: no version, the socket must exist, its movement must be newer. */
  private async own(pk: string, c: Commit): Promise<CommitResult> {
    const [id, op] = [...c.conns][0] ?? [];
    if (!id || !op || !("set" in op)) return "gone";
    const u = connUpdate(op);
    if (!u.expr) return "ok";
    const names: Record<string, string> = { ...u.names, "#pk": "pk" };
    if (c.seq !== undefined) names["#seq"] = "seq";
    const values: Record<string, unknown> = { ...u.values };
    let cond = "attribute_exists(#pk)";
    if (c.seq !== undefined) {
      values[":newseq"] = c.seq;
      cond += " AND (attribute_not_exists(#seq) OR #seq < :newseq)";
    }
    try {
      await this.db.send(new UpdateCommand({ TableName: this.table, Key: { pk, sk: `CONN#${id}` }, UpdateExpression: u.expr, ConditionExpression: cond, ExpressionAttributeNames: names, ExpressionAttributeValues: Object.keys(values).length ? values : undefined }));
      return "ok";
    } catch (e) {
      if (!failed(e)) throw e;
      const exists = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk, sk: `CONN#${id}` }, ConsistentRead: true, ProjectionExpression: "#pk", ExpressionAttributeNames: { "#pk": "pk" } }));
      return exists.Item ? "conflict" : "gone";
    }
  }

  private async roomWide(pk: string, c: Commit, version: number): Promise<CommitResult> {
    const T = this.table;
    const roomSet = ["#ver = :next"];
    const roomValues: Record<string, unknown> = { ":next": version + 1 };
    const roomNames: Record<string, string> = { "#ver": "version" };
    if (c.meta && "alarm" in c.meta) {
      roomSet.push("#alarm = :alarm");
      roomNames["#alarm"] = "alarm";
      roomValues[":alarm"] = c.meta.alarm ?? null;
    }
    if (c.meta && "gameAt" in c.meta) {
      roomSet.push("#gameAt = :gameAt");
      roomNames["#gameAt"] = "gameAt";
      roomValues[":gameAt"] = c.meta.gameAt ?? null;
    }
    let cond = "attribute_not_exists(#ver)";
    if (version > 0) {
      cond = "#ver = :ver";
      roomValues[":ver"] = version;
    }
    const writes: Write[] = [{ Update: { TableName: T, Key: { pk, sk: "ROOM" }, UpdateExpression: `SET ${roomSet.join(", ")}`, ConditionExpression: cond, ExpressionAttributeNames: roomNames, ExpressionAttributeValues: roomValues } }];

    for (const [id, op] of c.conns) {
      const Key = { pk, sk: `CONN#${id}` };
      if ("del" in op) writes.push({ Delete: { TableName: T, Key } });
      else if ("put" in op) writes.push({ Put: { TableName: T, Item: connItem(pk, id, op.put) } });
      else {
        const u = connUpdate(op);
        if (u.expr) writes.push({ Update: { TableName: T, Key, UpdateExpression: u.expr, ExpressionAttributeNames: u.names, ExpressionAttributeValues: Object.keys(u.values).length ? u.values : undefined } });
      }
    }

    const before = this.spilled.get(pk) ?? new Map<string, string>();
    const newBlobs: string[] = [];
    const oldBlobs: string[] = [];
    for (const [key, v] of c.kv) {
      const Key = { pk, sk: `K#${key}` };
      const old = before.get(key);
      if (old) oldBlobs.push(old);
      if (v === DELETED) {
        writes.push({ Delete: { TableName: T, Key } });
        continue;
      }
      const text = JSON.stringify(v);
      if (text.length > SPILL_AT) {
        const blob = `spill/${pk}/${encodeURIComponent(key)}/${version + 1}-${crypto.randomUUID()}`;
        await this.blobs.put(blob, text);
        newBlobs.push(blob);
        writes.push({ Put: { TableName: T, Item: { ...Key, blob } } });
      } else writes.push({ Put: { TableName: T, Item: { ...Key, v: text } } });
    }

    try {
      await this.db.send(new TransactWriteCommand({ TransactItems: writes.slice(0, TX_MAX) as never }));
    } catch (e) {
      // The blobs this commit wrote are nobody's.
      await Promise.all(newBlobs.map((b) => this.blobs.delete(b).catch(() => {})));
      if (failed(e)) return "conflict";
      throw e;
    }
    // Past one transaction: the rest in batches (only an office cleared by a new link gets here).
    for (let i = TX_MAX; i < writes.length; i += 25) {
      const batch = writes.slice(i, i + 25).map((w) => ("Put" in w ? { PutRequest: { Item: w.Put.Item } } : "Delete" in w ? { DeleteRequest: { Key: w.Delete.Key } } : null)).filter(Boolean);
      if (batch.length) await this.db.send(new BatchWriteCommand({ RequestItems: { [T]: batch as never } }));
    }
    await Promise.all(oldBlobs.map((b) => this.blobs.delete(b).catch(() => {})));
    this.spilled.delete(pk);
    return "ok";
  }

  async get<T>(pk: string, sk: string): Promise<T | null> {
    const got = await this.db.send(new GetCommand({ TableName: this.table, Key: { pk, sk }, ConsistentRead: true }));
    const it = got.Item;
    if (!it || typeof it.v !== "string") return null;
    if (typeof it.exp === "number" && it.exp * 1000 < Date.now()) return null;
    return JSON.parse(it.v) as T;
  }

  async put(pk: string, sk: string, value: object, ttlSec?: number) {
    await this.db.send(new PutCommand({ TableName: this.table, Item: { pk, sk, v: JSON.stringify(value), ...(ttlSec ? { exp: Math.floor(Date.now() / 1000) + ttlSec } : {}) } }));
  }

  async delete(pk: string, sk: string) {
    await this.db.send(new DeleteCommand({ TableName: this.table, Key: { pk, sk } }));
  }

  async add(pk: string, sk: string, by: number, ttlSec?: number): Promise<number> {
    const got = await this.db.send(
      new UpdateCommand({
        TableName: this.table,
        Key: { pk, sk },
        UpdateExpression: ttlSec ? "ADD #n :by SET #exp = if_not_exists(#exp, :exp)" : "ADD #n :by",
        ExpressionAttributeNames: { "#n": "n", ...(ttlSec ? { "#exp": "exp" } : {}) },
        ExpressionAttributeValues: { ":by": by, ...(ttlSec ? { ":exp": Math.floor(Date.now() / 1000) + ttlSec } : {}) },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    return Number(got.Attributes?.n ?? by);
  }
}
