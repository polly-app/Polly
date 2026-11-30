// Runs room events on the ports: a socket connecting, speaking, going, and a wake. Each event is
// one or more runs of the room (`room.ts`): load, handle, commit; on a version conflict the run is
// thrown away and done again, at most `TRIES` times. Only after a commit lands do its messages go
// out and its wakes get queued.

import { codeHint, PING, PONG } from "@polly/net";
import { OfficeRoom } from "../officeRoom";
import { PadRelay } from "../padRelay";
import { FRAME_MAX, type Outgoing, type Ports, type RoomKind, roomPk, type Wake } from "../ports";
import { type Conn, type Room, Run } from "./room";

export const TRIES = 5;
const SWEEP_MS = 5000;
const LOST_WAKE_MS = 30_000;

/** A room that stayed busy for every try: the event is dropped. */
export class RoomBusy extends Error {}

/** Where a socket belongs (its index item). */
export type ConnHome = { kind: RoomKind; name: string };
const IDX_PK = (connId: string) => `CONNIDX#${connId}`;
/** Sockets last about two hours on API Gateway; the index item outlives that. */
const IDX_TTL_SEC = 3 * 3600;

/** Index items already read in this process (a socket never moves). */
const homes = new Map<string, ConnHome>();

const newRoom = (run: Run): Room => (run.kind === "office" ? new OfficeRoom(run) : new PadRelay(run));

/** Lets floating promise chains in the room's code (`void this.x()`) finish: they do no I/O. */
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
};

export type RunOpts = {
  /** The socket the event came from (its own fields are written without a version). */
  self?: string;
};

/** Runs `fn` on a fresh copy of the room until its commit lands. */
export async function inRoom<R>(ports: Ports, kind: RoomKind, name: string, fn: (room: Room, run: Run) => Promise<R>, opts: RunOpts = {}): Promise<R> {
  const pk = roomPk(kind, name);
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const loaded = await ports.store.load(pk);
    const run = new Run(kind, name, loaded, {
      createOffice: (code, body) => createOffice(ports, code, body),
      log: ports.log,
    });
    const room = newRoom(run);
    await room.onStart();
    const out = await fn(room, run);
    await settle();
    await room.beforeCommit();
    // While anyone is connected the room has an alarm (the sweep); one whose wake was lost is set again.
    const alarm = run.meta.alarm;
    if (run.connections().length && (alarm === null || alarm < Date.now() - LOST_WAKE_MS) && !(await run.storage.get("moved"))) run.meta.alarm = Date.now() + SWEEP_MS;
    const commit = run.commit(opts.self ?? null);
    if (commit) {
      const res = await ports.store.commit(pk, commit);
      if (res === "conflict") continue;
      if (res === "gone") return out;
    } else if (run.sends().length && !(await ports.store.check(pk, run.version))) continue; // answered from a stale copy
    await flush(ports, run);
    return out;
  }
  ports.log(`[${kind} ${codeHint(name)}] busy after ${TRIES} tries`);
  throw new RoomBusy();
}

/** Sends a run's messages (in order per socket), drops closed sockets and queues its wakes. */
async function flush(ports: Ports, run: Run) {
  const bySocket = new Map<string, Outgoing[]>();
  for (const { connId, m } of run.sends()) bySocket.set(connId, [...(bySocket.get(connId) ?? []), m]);
  const gone: string[] = [];
  await Promise.all(
    [...bySocket].map(async ([connId, list]) => {
      for (const m of list) {
        if ("close" in m) {
          await ports.sender.close(connId, m.close, m.reason);
          break;
        }
        if ((await sendText(ports, run, connId, m.data)) === "gone") {
          gone.push(connId);
          break;
        }
      }
    }),
  );
  const wakes: Wake[] = [];
  if (run.meta.alarm !== null && run.meta.alarm !== run.loaded.meta.alarm) wakes.push({ kind: run.kind, name: run.name, what: "alarm", at: run.meta.alarm });
  if (run.meta.gameAt !== null && run.meta.gameAt !== run.loaded.meta.gameAt) wakes.push({ kind: run.kind, name: run.name, what: "game", at: run.meta.gameAt });
  await Promise.all(wakes.map((w) => ports.waker.at(w)));
  // A socket found gone counts as closed (its own disconnect event may never come).
  for (const id of gone) await disconnected(ports, id, { kind: run.kind, name: run.name }).catch(() => {});
}

/** One message to a socket; one bigger than a frame goes through a blob and a `frame-ref`. */
async function sendText(ports: Ports, run: Run, connId: string, data: string): Promise<"ok" | "gone"> {
  if (data.length <= FRAME_MAX) return ports.sender.send(connId, data);
  const key = `frames/${run.kind}/${run.name}/out-${crypto.randomUUID()}`;
  await ports.blobs.put(key, data);
  return ports.sender.send(connId, JSON.stringify({ t: "frame-ref", url: ports.blobs.publicUrl(key) }));
}

// --- socket events --------------------------------------------------------------------------------

/** A socket opened. `defer`: the platform cannot send to it yet (API Gateway's $connect), so its
 *  messages wait in its record until its first message. */
export async function connected(ports: Ports, connId: string, home: ConnHome, defer: boolean): Promise<void> {
  await ports.store.put(IDX_PK(connId), "CONN", home, IDX_TTL_SEC);
  homes.set(connId, home);
  await inRoom(ports, home.kind, home.name, async (room, run) => {
    const conn = run.addConn(connId);
    if (defer) run.deferred.add(connId);
    await room.onConnect(conn as Conn<never>);
  });
}

async function homeOf(ports: Ports, connId: string): Promise<ConnHome | null> {
  const known = homes.get(connId);
  if (known) return known;
  const got = await ports.store.get<ConnHome>(IDX_PK(connId), "CONN");
  if (got) homes.set(connId, { kind: got.kind, name: got.name });
  return got ? { kind: got.kind, name: got.name } : null;
}

/** A frame a page uploaded: `{ "t": "frame-ref", "key": "frames/<kind>/<name>/in-<id>" }`. */
const FRAME_REF_IN = /^\{"t":"frame-ref","key":"(frames\/(?:office|relay)\/[^/"]+\/in-[0-9a-f-]{36})"\}$/;

/** A socket sent a message. */
export async function message(ports: Ports, connId: string, data: string): Promise<void> {
  const home = await homeOf(ports, connId);
  if (!home) return void (await ports.sender.close(connId, 1011, "unknown"));
  const pk = roomPk(home.kind, home.name);
  if (data === PING) {
    // Its own field only: never conflicts, never wakes the room's logic.
    const res = await ports.store.commit(pk, { version: null, conns: new Map([[connId, { set: {}, unset: [], pinged: Date.now() }]]), kv: new Map() });
    if (res === "ok") await ports.sender.send(connId, PONG);
    return;
  }
  const ref = FRAME_REF_IN.exec(data);
  if (ref) {
    if (!ref[1].startsWith(`frames/${home.kind}/${home.name}/`)) return;
    const body = await ports.blobs.get(ref[1]);
    if (body === null) return;
    data = body;
    void ports.blobs.delete(ref[1]).catch(() => {});
  }
  await inRoom(
    ports,
    home.kind,
    home.name,
    async (room, run) => {
      const conn = run.conn(connId);
      if (!conn) return;
      // Refused while it connected: it hears why, and nothing it says counts.
      const pending = run.takePending(connId);
      if (pending.length) {
        run.outFirst(connId, pending);
        if (pending.some((m) => "close" in m)) return;
      }
      await room.onMessage(conn as Conn<never>, data);
    },
    { self: connId },
  ).catch(async (e) => {
    // The room stayed busy: the sender hears it, and the change does not apply.
    if (!(e instanceof RoomBusy)) throw e;
    await ports.sender.send(connId, JSON.stringify({ t: "error", code: "busy" }));
  });
}

/** A socket closed (or was found gone). */
export async function disconnected(ports: Ports, connId: string, known?: ConnHome): Promise<void> {
  const home = known ?? (await homeOf(ports, connId));
  if (!home) return;
  await inRoom(ports, home.kind, home.name, async (room, run) => {
    const conn = run.conn(connId);
    if (!conn) return;
    await room.onClose(conn as Conn<never>);
    run.dropConn(connId);
  });
  homes.delete(connId);
  await ports.store.delete(IDX_PK(connId), "CONN");
}

/** A queued wake came. A stale or repeated one does nothing; an early one waits again. */
export async function woke(ports: Ports, w: Wake): Promise<void> {
  if (w.at > Date.now() + 20) return ports.waker.at(w);
  await inRoom(ports, w.kind, w.name, async (room, run) => {
    if (w.what === "alarm") {
      if (run.meta.alarm !== w.at) return;
      run.meta.alarm = null;
      await room.onAlarm();
    } else {
      if (run.meta.gameAt !== w.at) return;
      run.meta.gameAt = null;
      await room.onGameWake();
    }
  });
}

/** Makes an office: refused when the code is already taken. */
export async function createOffice(ports: Ports, code: string, body: { owner: string | null; links: number[] }): Promise<boolean> {
  return inRoom(ports, "office", code, async (room) => (room as OfficeRoom).create(body));
}
