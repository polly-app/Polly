// The game floor's table, kept by the office: who stands at each end, and the match running there.
//
// - A joined person takes an end with `table-take` while on the table's floor and within
//   TAKE_RADIUS of where that end's player stands (checked against their last state).
// - When both ends are taken and no match runs, the office starts a GameRoom (a Durable Object per
//   match, named by a random match name) with the two seats' tokens and a seed, then sends each
//   player `match { name, seat, token }`. Everyone gets `table { ends, match }`, whose spectate
//   ticket lets anyone in the office watch.
// - Before a match, leaving the office or `table-leave` frees an end. During one, the GameRoom
//   owns the players (forfeit, rematch) and reports `/internal/ended` when it shuts down.
// - The table survives hibernation in storage. A match whose players have both left the office is
//   dropped the next time someone takes an end (the GameRoom ends on its own when they go).

import { getServerByName } from "partyserver";
import { type PeerState, sameSpace, TAKE_RADIUS, type TableClientMessage, type TableInfo, type TableServerMessage } from "@polly/net";
import { tt } from "@polly/games";

const KEY = "table";

/** `seats` and `tokens`: the match's players and their tickets, resent when a player comes back. */
type Stored = TableInfo & { seats: [string, string] | null; tokens?: [string, string] | null };

export type TableHost = {
  storage: DurableObjectStorage;
  env: Env;
  /** This office's code (the GameRoom reports back to it). */
  office: string;
  /** People present: id, name and last state. */
  people(): { id: string; name: string; s: PeerState | null }[];
  sendTo(id: string, msg: TableServerMessage): void;
  broadcast(msg: TableServerMessage): void;
};

const randomToken = (n: number, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (const x of b) s += alphabet[x % alphabet.length];
  return s;
};
export const newMatchName = () => randomToken(12, "abcdefghijklmnopqrstuvwxyz0123456789");
export const newToken = () => randomToken(24);

/** True when a person's last state puts them on the table's floor, near `end`'s standing spot. */
export function nearEnd(s: PeerState | null, end: 0 | 1): boolean {
  if (!s || !sameSpace(s.sp, tt.TABLE_SPACE)) return false;
  const spot = tt.standPoint(end);
  return Math.hypot(s.p[0] - spot.x, s.p[2] - spot.z) <= TAKE_RADIUS;
}

export class OfficeTable {
  private state: Stored | null = null;

  constructor(private readonly host: TableHost) {}

  private async load(): Promise<Stored> {
    this.state ??= (await this.host.storage.get<Stored>(KEY)) ?? { ends: [null, null], match: null, seats: null };
    return this.state;
  }

  private async save(st: Stored, announce = true) {
    this.state = st;
    await this.host.storage.put(KEY, st);
    if (announce) this.host.broadcast(this.info(st));
  }

  private info(st: Stored): TableServerMessage {
    return { t: "table", ends: [st.ends[0], st.ends[1]], match: st.match };
  }

  /** Tells someone who just joined about the table, and a returning player their ticket again. */
  async welcome(id: string) {
    const st = await this.load();
    if (st.ends[0] || st.ends[1] || st.match) this.host.sendTo(id, this.info(st));
    const seat = st.seats?.indexOf(id) ?? -1;
    if (st.match && st.tokens && (seat === 0 || seat === 1)) this.host.sendTo(id, { t: "match", name: st.match.name, game: st.match.game, seat, token: st.tokens[seat] });
  }

  async onMessage(id: string, msg: TableClientMessage) {
    const st = await this.load();
    if (msg.t === "table-leave") {
      if (st.match) return;
      const ends = st.ends.map((e) => (e === id ? null : e)) as Stored["ends"];
      if (ends[0] !== st.ends[0] || ends[1] !== st.ends[1]) await this.save({ ...st, ends });
      return;
    }
    if (st.match) await this.dropStaleMatch(st);
    const cur = this.state as Stored;
    if (cur.match || cur.ends[msg.end] !== null || cur.ends[1 - msg.end] === id) return this.host.sendTo(id, this.info(cur));
    const me = this.host.people().find((p) => p.id === id);
    if (!me || !nearEnd(me.s, msg.end)) return this.host.sendTo(id, this.info(cur));
    const ends: Stored["ends"] = [cur.ends[0], cur.ends[1]];
    ends[msg.end] = id;
    await this.save({ ...cur, ends });
    if (ends[0] && ends[1]) await this.start([ends[0], ends[1]]);
  }

  /** A person left the office: before a match, their end is free again. */
  async gone(id: string) {
    const st = await this.load();
    if (st.match || (st.ends[0] !== id && st.ends[1] !== id)) return;
    await this.save({ ...st, ends: st.ends.map((e) => (e === id ? null : e)) as Stored["ends"] });
  }

  /** The GameRoom says the match is over and the room has shut down. */
  async ended(name: string) {
    const st = await this.load();
    if (st.match?.name !== name) return;
    await this.save({ ends: [null, null], match: null, seats: null });
  }

  private async dropStaleMatch(st: Stored) {
    const here = new Set(this.host.people().map((p) => p.id));
    if (st.seats && !here.has(st.seats[0]) && !here.has(st.seats[1])) await this.save({ ends: [null, null], match: null, seats: null }, false);
  }

  private async start(seats: [string, string]) {
    const people = this.host.people();
    const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Player";
    const name = newMatchName();
    const tokens: [string, string] = [newToken(), newToken()];
    const spectate = newToken();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] | 0;
    const room = await getServerByName(this.host.env.Game, name);
    const res = await room.fetch(
      new Request(`https://game.internal/parties/game/${name}/internal/start`, {
        method: "POST",
        body: JSON.stringify({ game: tt.TABLE_TENNIS_ID, office: this.host.office, seed, spectate, seats: seats.map((id, i) => ({ id, name: nameOf(id), token: tokens[i] })) }),
      }),
    );
    if (!res.ok) {
      console.log(`[table] match start failed: ${res.status}`);
      return this.save({ ends: [null, null], match: null, seats: null });
    }
    await this.save({ ends: seats, match: { name, game: tt.TABLE_TENNIS_ID, spectate }, seats, tokens });
    seats.forEach((id, seat) => this.host.sendTo(id, { t: "match", name, game: tt.TABLE_TENNIS_ID, seat: seat as 0 | 1, token: tokens[seat] }));
  }
}
