// The Store contract: the same cases against the memory store (always) and DynamoDB (only with
// POLLY_AWS_TEST=1, TABLE and DATA_BUCKET set to a test stage's, and AWS credentials).

import { describe, expect, it } from "vitest";
import { makeCode } from "@polly/net";
import { MemoryStore } from "../src/local/store";
import { DELETED, roomPk, type Store } from "../src/ports";

async function stores(): Promise<[string, () => Promise<Store>][]> {
  const out: [string, () => Promise<Store>][] = [["memory", async () => new MemoryStore()]];
  if (process.env.POLLY_AWS_TEST === "1") {
    const { DynamoStore } = await import("../src/aws/store");
    const { awsPorts } = await import("../src/aws/platform");
    out.push(["dynamodb", async () => new DynamoStore(process.env.TABLE!, (await awsPorts()).blobs)]);
  }
  return out;
}

for (const [name, make] of await stores()) {
  describe(`store contract: ${name}`, () => {
    it("reads a room never made as version 0, and bumps the version on each room-wide commit", async () => {
      const s = await make();
      const pk = roomPk("office", makeCode());
      expect((await s.load(pk)).meta).toEqual({ version: 0, alarm: null, gameAt: null });
      expect(await s.commit(pk, { version: 0, meta: { alarm: 123 }, conns: new Map(), kv: new Map([["a", { n: 1 }]]) })).toBe("ok");
      expect(await s.commit(pk, { version: 0, conns: new Map(), kv: new Map([["a", { n: 2 }]]) })).toBe("conflict");
      expect(await s.check(pk, 1)).toBe(true);
      const l = await s.load(pk);
      expect(l.meta).toEqual({ version: 1, alarm: 123, gameAt: null });
      expect(l.kv.get("a")).toEqual({ n: 1 });
      expect(await s.commit(pk, { version: 1, meta: { alarm: null }, conns: new Map(), kv: new Map([["a", DELETED]]) })).toBe("ok");
      expect((await s.load(pk)).kv.has("a")).toBe(false);
    });

    it("keeps a socket's fields, sets and unsets them, and drops the socket", async () => {
      const s = await make();
      const pk = roomPk("office", makeCode());
      await s.commit(pk, { version: 0, conns: new Map([["c1", { put: { state: { joined: false, at: 5 }, pinged: 0, lim: null, pending: [{ data: "hi" }] } }]]), kv: new Map() });
      await s.commit(pk, { version: 1, conns: new Map([["c1", { set: { joined: true, id: "p" }, unset: ["at"], pending: null }]]), kv: new Map() });
      const [c] = (await s.load(pk)).conns;
      expect(c).toMatchObject({ id: "c1", state: { joined: true, id: "p" }, pending: null });
      expect(await s.commit(pk, { version: null, conns: new Map([["c1", { set: { s: { seq: 4 }, last: 9 }, unset: [], pinged: 77 }]]), kv: new Map(), seq: 4 })).toBe("ok");
      expect(await s.commit(pk, { version: null, conns: new Map([["c1", { set: { s: { seq: 3 } }, unset: [] }]]), kv: new Map(), seq: 3 })).toBe("conflict");
      expect((await s.load(pk)).conns[0]).toMatchObject({ state: { joined: true, id: "p", s: { seq: 4 }, last: 9 }, pinged: 77 });
      await s.commit(pk, { version: 2, conns: new Map([["c1", { del: true }]]), kv: new Map() });
      expect((await s.load(pk)).conns).toEqual([]);
      expect(await s.commit(pk, { version: null, conns: new Map([["c1", { set: { last: 1 }, unset: [] }]]), kv: new Map() })).toBe("gone");
    });

    it("keeps a big value whole", async () => {
      const s = await make();
      const pk = roomPk("office", makeCode());
      const big = { html: "x".repeat(200 * 1024) };
      await s.commit(pk, { version: 0, conns: new Map(), kv: new Map([["board:b", big]]) });
      expect((await s.load(pk)).kv.get("board:b")).toEqual(big);
    });

    it("counts, expires and deletes plain items", async () => {
      const s = await make();
      const pk = `LIMIT#test:${makeCode()}`;
      expect(await s.add(pk, "HOUR#1", 1, 60)).toBe(1);
      expect(await s.add(pk, "HOUR#1", 1, 60)).toBe(2);
      await s.put(`CONNIDX#${pk}`, "CONN", { kind: "office", name: "X" }, 60);
      expect(await s.get(`CONNIDX#${pk}`, "CONN")).toEqual({ kind: "office", name: "X" });
      await s.delete(`CONNIDX#${pk}`, "CONN");
      expect(await s.get(`CONNIDX#${pk}`, "CONN")).toBeNull();
    });
  });
}
