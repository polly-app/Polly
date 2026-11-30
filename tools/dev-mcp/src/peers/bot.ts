// One bot: a person in a shared office over the real presence socket (spec dev-mcp, requirement 9).
//
// - One PartySocket per bot to `/parties/office/<code>`. Every open sends `hello` with the bot's
//   name, look and the resume token from the last `welcome`, so a reconnect keeps its id.
// - State goes out the way the office page sends it (web/src/office/multiplayer/localState.ts):
//   at most every 100 ms and only past the change threshold, with a resend every 2 s while moving.
// - Every message is built, then read back with the `@polly/net` guard the server uses. One the
//   server would drop throws here, so a bad message fails in the tool, not on the server.
// - The bot keeps what it last heard: the people (with their latest state), the meeting, the
//   boardroom screen's holder, asks to join (when it hosts), and errors.
// - No media: talking is the `talk` clip only, a screen claim takes the lock with no share. A bot
//   that needs real voice or a real share must be a page.

import {
  CLOSE,
  FINAL_CLOSES,
  type ClientMessage,
  type MeetingClientMessage,
  type MeetingView,
  MAX_MESSAGE_BYTES,
  MEETING_SPACE,
  type Peer,
  type PeerAnim,
  type PeerState,
  PING,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  type ScreenNumber,
  type Space,
  parseClientMessage,
  parseMeetingClientMessage,
  parseMeetingServerMessage,
  parseServerMessage,
  sameSpace,
  spaceKey,
} from "@polly/net";
import { PartySocket } from "partysocket";
import { changed, type Draft, shouldSend, toState } from "../../../../web/src/office/multiplayer/localState.ts";
import { HALL_SPOT, LIFT_RIDE_MS, OUTSIDE_HALL, RUN_SPEED, seatApproach, seatPose, WALK_SPEED, type Walk, walkPose, type XZ } from "./paths.ts";

/** The Origin a bot's socket sends: localhost is allowed by server/src/origin.ts. */
export const BOT_ORIGIN = "http://localhost";
/** The loop runs this often; `shouldSend` keeps the sends to one per 100 ms at most. */
export const LOOP_MS = 25;
/** How long a join waits for the room to give the bot a seat. */
const SEAT_WAIT_MS = 5000;

// --- The socket -----------------------------------------------------------------------------------

/** The part of a WebSocket (or PartySocket) a bot uses; tests pass a fake. */
export type BotSocket = {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: "open", fn: () => void): void;
  addEventListener(type: "message", fn: (e: { data: unknown }) => void): void;
  addEventListener(type: "close", fn: (e: { code: number; reason: string }) => void): void;
};
export type OpenSocket = (server: string, code: string) => BotSocket;
const OPEN = 1;

/** Node's WebSocket (undici) takes headers in its init; the Origin is the one a local page sends. */
class OriginWebSocket extends WebSocket {
  constructor(url: string | URL, protocols?: string | string[]) {
    super(url, { protocols, headers: { Origin: BOT_ORIGIN } } as unknown as string[]);
  }
}

/** The real socket: a reconnecting PartySocket, like the office page's. */
export const openPartySocket: OpenSocket = (server, code) => {
  const u = new URL(server);
  return new PartySocket({
    host: u.host,
    protocol: u.protocol === "https:" ? "wss" : "ws",
    party: "office",
    room: code,
    WebSocket: OriginWebSocket,
    maxRetries: 20,
    minReconnectionDelay: 500,
    maxReconnectionDelay: 8000,
  }) as unknown as BotSocket;
};

// --- Messages, checked here first -------------------------------------------------------------------

/** A presence or voice message as the server will read it, or a throw saying why it would be dropped. */
export function checkedClient(msg: ClientMessage): string {
  const raw = JSON.stringify(msg);
  if (raw.length > MAX_MESSAGE_BYTES) throw new Error(`${msg.t} is ${raw.length} bytes, over the ${MAX_MESSAGE_BYTES}-byte limit`);
  if (!parseClientMessage(raw)) throw new Error(`the server would drop this ${msg.t}: ${raw.slice(0, 200)}`);
  return raw;
}

/** A meeting message as the server will read it, or a throw. */
export function checkedMeeting(msg: MeetingClientMessage): string {
  const raw = JSON.stringify(msg);
  if (!parseMeetingClientMessage(raw)) throw new Error(`the server would drop this ${msg.t}: ${raw.slice(0, 200)}`);
  return raw;
}

// --- Steps ------------------------------------------------------------------------------------------

/** What `peers_do` asks of a bot, in order. Exactly one action per step. */
export type Step =
  | { walk: XZ[]; run?: boolean; speed?: number }
  | { floor: number; building?: string; at?: XZ; y?: number }
  | { talk: boolean }
  | { sit: boolean; yaw?: number }
  | { seat: number | "mine" }
  | { wait: number }
  | { meeting: "start"; title?: string; invite?: string[] }
  | { meeting: "invite" | "let-in"; ids: string[] }
  | { meeting: "join" | "leave" | "ask" | "end" }
  | { screen: "claim" | "release"; n?: ScreenNumber };

/** What a step becomes when it starts. Macro steps (join, seat) expand into these. */
type Op =
  | { k: "walk"; points: XZ[]; speed: number }
  | { k: "ride"; sp: Space; at?: XZ; y?: number }
  | { k: "wait"; ms: number }
  | { k: "pose"; anim?: PeerAnim; talk?: boolean; yaw?: number; at?: XZ }
  | { k: "send"; raw: () => string }
  | { k: "seat"; id: number | "mine" }
  | { k: "step"; step: Step };

type Running = { op: Op; startedAt: number; walk?: Walk };

/** Resolves a bot id ("b2") or a presence id to a presence id. */
export type IdLookup = (id: string) => string;

export type HeardPeer = { id: string; name: string; avatar: string; owner: boolean; s: PeerState | null; heardAt: number | null };
export type BotStatus = "connecting" | "live" | "reconnecting" | "refused" | "closed";

export type BotOptions = {
  id: string;
  name: string;
  avatar: string;
  server: string;
  code: string;
  start: Draft;
  open?: OpenSocket;
  /** Bot ids to presence ids, for meeting invites. Default: ids are taken as presence ids. */
  lookup?: IdLookup;
  log?: (text: string, level?: "info" | "warn" | "error") => void;
  now?: () => number;
};

export class Bot {
  readonly id: string;
  readonly name: string;
  readonly avatar: string;
  status: BotStatus = "connecting";
  selfId: string | null = null;
  owner = false;
  /** The last thing the server or a step refused, in words. */
  error: string | null = null;
  draft: Draft;
  /** People in the office (not this bot), by presence id, as last heard. */
  readonly peers = new Map<string, HeardPeer>();
  meeting: MeetingView | null = null;
  /** The boardroom screen's holder (`screen`), as last heard. */
  screenHolder: string | null = null;
  /** As host: who asked to join, newest last (at most 10). */
  readonly asked: { id: string; name: string }[] = [];
  /** Server message types heard that this bot does not keep (games, notes, ...), with counts. */
  readonly otherHeard = new Map<string, number>();
  counts = { sent: 0, states: 0, heard: 0, batches: 0 };

  private socket: BotSocket | null = null;
  private resume: string | undefined;
  private last: { draft: Draft; at: number } | null = null;
  private seq = 0;
  private talking = false;
  private queue: Op[] = [];
  private running: Running | null = null;
  private loop: ReturnType<typeof setInterval> | null = null;
  private lastPing = 0;
  private welcomeWaiters: Array<() => void> = [];
  private readonly openSocket: OpenSocket;
  private readonly lookup: IdLookup;
  private readonly log: NonNullable<BotOptions["log"]>;
  private readonly now: () => number;

  constructor(private opts: BotOptions) {
    this.id = opts.id;
    this.name = opts.name;
    this.avatar = opts.avatar;
    this.draft = { ...opts.start };
    this.openSocket = opts.open ?? openPartySocket;
    this.lookup = opts.lookup ?? ((id) => id);
    this.log = opts.log ?? (() => {});
    this.now = opts.now ?? Date.now;
  }

  /** Opens the socket and starts the loop (`loop: false` for tests that drive `tick`). */
  connect(loop = true): void {
    // Check the hello once up front: a bad name or look fails here, before any socket opens.
    this.helloRaw();
    const s = this.openSocket(this.opts.server, this.opts.code);
    this.socket = s;
    s.addEventListener("open", () => {
      if (this.socket !== s) return;
      s.send(this.helloRaw());
      this.counts.sent++;
    });
    s.addEventListener("message", (e) => {
      if (this.socket === s) this.hear(e.data);
    });
    s.addEventListener("close", (e) => {
      if (this.socket !== s) return;
      if (FINAL_CLOSES.has(e.code)) {
        if (e.code === CLOSE.replaced || e.code === CLOSE.removed) this.resume = undefined;
        this.error ??= `closed by the server: ${e.reason || e.code}`;
        this.stop("refused");
        return;
      }
      if (this.status === "live") this.status = "reconnecting";
      this.last = null;
    });
    if (loop) this.loop = setInterval(() => this.tick(this.now()), LOOP_MS);
  }

  /** Resolves once the bot is in (welcome), or rejects with why not. */
  whenLive(ms = 8000): Promise<void> {
    if (this.status === "live") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.id} got no welcome in ${ms} ms${this.error ? ` (${this.error})` : ""}`)), ms);
      this.welcomeWaiters.push(() => {
        clearTimeout(timer);
        if (this.status === "live") resolve();
        else reject(new Error(`${this.id} was refused: ${this.error ?? this.status}`));
      });
    });
  }

  /** Disconnects for good: the others hear `left`. */
  close(): void {
    this.stop("closed");
  }

  /** Queues steps after the ones already queued. */
  do(steps: Step[]): void {
    for (const step of steps) this.queue.push({ k: "step", step });
  }

  /** Nothing queued or running. */
  get idle(): boolean {
    return !this.running && this.queue.length === 0;
  }

  /** Not refused or closed (it may be reconnecting). */
  get open(): boolean {
    return this.status !== "refused" && this.status !== "closed";
  }

  /** Drops what is queued and stops where the bot is. */
  cancel(): void {
    this.queue = [];
    this.running = null;
    if (this.draft.anim === "walk" || this.draft.anim === "run") this.draft = { ...this.draft, anim: this.restAnim(), spd: 0 };
  }

  /** One turn of the loop: move, then send state if it changed enough; ping every 2 s. */
  tick(now: number): void {
    const s = this.socket;
    if (!s || this.status === "refused" || this.status === "closed") return;
    try {
      this.advance(now);
    } catch (e) {
      this.fail(e instanceof Error ? e.message : String(e));
    }
    if (s.readyState !== OPEN) return;
    if (now - this.lastPing >= PING_INTERVAL_MS) {
      this.lastPing = now;
      s.send(PING);
    }
    if (this.status !== "live" || !shouldSend(this.last, this.draft, now)) return;
    const raw = checkedClient({ t: "state", s: toState(this.draft, this.seq + 1) });
    this.seq++;
    s.send(raw);
    this.counts.sent++;
    this.counts.states++;
    this.last = { draft: { ...this.draft }, at: now };
  }

  /** What `peers_list` shows for this bot. */
  view(nameOf: (presenceId: string) => string | null = () => null) {
    const d = this.draft;
    const now = this.now();
    return {
      id: this.id,
      name: this.name,
      presenceId: this.selfId,
      status: this.status,
      owner: this.owner || undefined,
      at: { p: [round2(d.x), round2(d.y), round2(d.z)], yaw: round2(d.yaw), anim: d.anim, spd: d.spd, space: spaceKey(d.sp) },
      talking: this.talking,
      busy: this.idle ? false : this.running ? describeOp(this.running.op) : "queued",
      queued: this.queue.length,
      error: this.error,
      sent: { ...this.counts },
      hears: [...this.peers.values()].map((p) => ({
        id: p.id,
        bot: nameOf(p.id) ?? undefined,
        name: p.name,
        at: p.s ? { p: p.s.p, anim: p.s.anim, space: spaceKey(p.s.sp) } : null,
        heardMsAgo: p.heardAt === null ? null : now - p.heardAt,
      })),
      meeting: this.meeting
        ? {
            title: this.meeting.title,
            host: this.meeting.hostId,
            iHost: this.meeting.hostId === this.selfId,
            invited: this.meeting.invited,
            present: this.meeting.present.map((p) => ({ id: p.id, seat: p.seat })),
            screens: this.meeting.screens.map((c) => (c.kind === "share" ? `share:${c.holder}` : c.kind === "board" ? `board:${c.title}` : "empty")),
          }
        : null,
      boardroomScreen: this.screenHolder,
      askedToJoin: this.asked.length ? this.asked : undefined,
      otherHeard: this.otherHeard.size ? Object.fromEntries(this.otherHeard) : undefined,
    };
  }

  // --- inside ---------------------------------------------------------------------------------------

  private helloRaw(): string {
    return checkedClient({ t: "hello", v: PROTOCOL_VERSION, name: this.name, look: { avatar: this.avatar }, ...(this.resume ? { resume: this.resume } : {}) });
  }

  private stop(status: BotStatus) {
    this.status = status;
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
    const s = this.socket;
    this.socket = null;
    try {
      s?.close(1000, "bye");
    } catch {
      // Already closed.
    }
    this.welcomeWaiters.splice(0).forEach((w) => w());
  }

  private fail(message: string) {
    this.error = message;
    this.queue = [];
    this.running = null;
    this.log(`${this.id}: ${message}`, "warn");
  }

  private hear(data: unknown) {
    if (data === "pong" || typeof data !== "string") return;
    this.counts.heard++;
    const msg = parseServerMessage(data);
    if (msg) {
      switch (msg.t) {
        case "welcome":
          this.status = "live";
          this.selfId = msg.selfId;
          this.resume = msg.resume;
          this.owner = msg.owner === true;
          this.peers.clear();
          for (const p of msg.peers) this.keepPeer(p, p.s ? this.now() : null);
          this.last = null; // say where we are at once
          this.welcomeWaiters.splice(0).forEach((w) => w());
          return;
        case "joined":
          if (msg.peer.id !== this.selfId) this.keepPeer(msg.peer, null);
          return;
        case "left":
          this.peers.delete(msg.id);
          return;
        case "batch": {
          this.counts.batches++;
          const at = this.now();
          for (const [id, s] of msg.states) {
            const p = this.peers.get(id);
            if (p && (!p.s || s.seq > p.s.seq)) {
              p.s = s;
              p.heardAt = at;
            }
          }
          return;
        }
        case "error":
          this.error = `server error: ${msg.code}`;
          this.log(`${this.id}: ${this.error}`, "warn");
          return;
        case "moved":
          // shortcut: a bot does not follow a new link (the page does); re-add bots after one.
          this.error = "the office moved to a new link (new-link); this bot stays behind";
          this.stop("refused");
          return;
        case "screen":
          this.screenHolder = msg.holder;
          return;
        case "lk-ticket":
          // A bot never asks for one; voice needs a page.
          return;
      }
    }
    const mm = parseMeetingServerMessage(data);
    if (mm?.t === "meeting") {
      this.meeting = mm.m;
      return;
    }
    if (mm?.t === "meeting-asked") {
      this.asked.push({ id: mm.id, name: mm.name });
      if (this.asked.length > 10) this.asked.shift();
      return;
    }
    let t = "unreadable";
    try {
      const v = JSON.parse(data) as { t?: unknown };
      if (typeof v.t === "string") t = v.t;
    } catch {
      // Stays "unreadable".
    }
    this.otherHeard.set(t, (this.otherHeard.get(t) ?? 0) + 1);
  }

  private keepPeer(p: Peer, heardAt: number | null) {
    this.peers.set(p.id, { id: p.id, name: p.name, avatar: p.look.avatar, owner: p.owner === true, s: p.s, heardAt });
  }

  /** The clip when standing or sitting still. */
  private restAnim(): PeerAnim {
    if (this.draft.anim === "sit") return "sit";
    return this.talking ? "talk" : "idle";
  }

  private advance(now: number) {
    for (let guard = 0; guard < 50; guard++) {
      if (!this.running) {
        const op = this.queue.shift();
        if (!op) return;
        this.running = { op, startedAt: now };
      }
      if (!this.runOp(this.running, now)) return; // still going
      this.running = null;
    }
  }

  /** Runs one op for this tick; true when it is finished. */
  private runOp(r: Running, now: number): boolean {
    const op = r.op;
    switch (op.k) {
      case "step":
        this.queue.unshift(...this.expand(op.step));
        return true;
      case "walk": {
        r.walk ??= { from: [this.draft.x, this.draft.z], points: op.points, speed: op.speed, startedAt: now };
        const pose = walkPose(r.walk, now, this.draft.yaw);
        const anim: PeerAnim = pose.done ? this.restAnimStanding() : op.speed > WALK_SPEED + 0.5 ? "run" : "walk";
        this.draft = { ...this.draft, x: pose.x, z: pose.z, yaw: pose.yaw, anim, spd: pose.done ? 0 : op.speed };
        return pose.done;
      }
      case "ride":
        if (now - r.startedAt < LIFT_RIDE_MS) {
          this.draft = { ...this.draft, anim: this.restAnimStanding(), spd: 0 };
          return false;
        }
        this.draft = { ...this.draft, sp: op.sp, ...(op.at ? { x: op.at[0], z: op.at[1] } : {}), ...(op.y !== undefined ? { y: op.y } : {}) };
        return true;
      case "wait":
        return now - r.startedAt >= op.ms;
      case "pose":
        if (op.talk !== undefined) this.talking = op.talk;
        if (op.at) this.draft = { ...this.draft, x: op.at[0], z: op.at[1] };
        if (op.yaw !== undefined) this.draft = { ...this.draft, yaw: op.yaw };
        this.draft = { ...this.draft, anim: op.anim ?? (this.draft.anim === "sit" ? "sit" : this.restAnimStanding()), spd: 0 };
        return true;
      case "send": {
        const s = this.socket;
        if (!s || s.readyState !== OPEN || this.status !== "live") throw new Error("not connected; the step was not sent");
        // The room checks a message against the sender's last state (an ask needs the Meeting
        // floor), so a move that has not gone out yet goes first.
        if (!this.last || changed(this.last.draft, this.draft)) return false;
        s.send(op.raw());
        this.counts.sent++;
        return true;
      }
      case "seat": {
        const id = op.id === "mine" ? this.mySeat() : op.id;
        if (id === null) {
          if (now - r.startedAt < SEAT_WAIT_MS) return false;
          this.error = this.meeting ? "the room gave this bot no seat (not invited, or all 11 taken): standing in the hall" : "no meeting: nowhere to sit";
          return true;
        }
        const seat = seatPose(id);
        this.queue.unshift(
          { k: "walk", points: [seatApproach(id)], speed: WALK_SPEED },
          { k: "pose", anim: "sit", at: [seat.x, seat.z], yaw: seat.yaw },
        );
        return true;
      }
    }
  }

  private restAnimStanding(): PeerAnim {
    return this.talking ? "talk" : "idle";
  }

  private mySeat(): number | null {
    return this.meeting?.present.find((p) => p.id === this.selfId)?.seat ?? null;
  }

  private onFloor(level: number, building = "hq"): boolean {
    return sameSpace(this.draft.sp, building === "island" ? { k: "island" } : { k: "building", id: building, level });
  }

  /** A step as the ops it runs, checked now (a message that would be dropped throws here). */
  private expand(step: Step): Op[] {
    const stand: Op[] = this.draft.anim === "sit" ? [{ k: "pose", anim: this.restAnimStanding() }] : [];
    if ("walk" in step) {
      const speed = step.speed ?? (step.run ? RUN_SPEED : WALK_SPEED);
      return [...stand, { k: "walk", points: step.walk, speed }];
    }
    if ("floor" in step) {
      const building = step.building ?? "hq";
      const sp: Space = building === "island" ? { k: "island" } : { k: "building", id: building, level: step.floor };
      // The same check the server makes on the state that will carry it.
      checkedClient({ t: "state", s: toState({ ...this.draft, sp }, 1) });
      return [...stand, { k: "ride", sp, at: step.at, y: step.y }];
    }
    if ("talk" in step) return [{ k: "pose", talk: step.talk, anim: this.draft.anim === "sit" ? "sit" : step.talk ? "talk" : "idle" }];
    if ("sit" in step) return [{ k: "pose", anim: step.sit ? "sit" : this.restAnimStanding(), yaw: step.yaw }];
    if ("seat" in step) {
      if (step.seat !== "mine" && !(Number.isInteger(step.seat) && step.seat >= 1 && step.seat <= 11)) throw new Error(`seat ${step.seat}: seats are 1 to 11 (0 is the agent's)`);
      return [...stand, { k: "seat", id: step.seat }];
    }
    if ("wait" in step) return [{ k: "wait", ms: Math.max(0, Math.min(step.wait, 60_000)) }];
    if ("screen" in step) {
      const t = step.screen === "claim" ? "screen-claim" : "screen-release";
      const raw = checkedClient(step.n ? { t, screen: step.n } : { t });
      return [{ k: "send", raw: () => raw }];
    }
    switch (step.meeting) {
      case "start": {
        const ids = step.invite ?? [];
        // Ids are looked up when sent: a bot added just now has its presence id by then.
        return [{ k: "send", raw: () => checkedMeeting({ t: "meeting-start", title: step.title ?? `${this.name}'s meeting`, invited: ids.map(this.lookup) }) }];
      }
      case "invite":
        return [{ k: "send", raw: () => checkedMeeting({ t: "meeting-invite", ids: step.ids.map(this.lookup) }) }];
      case "let-in":
        return step.ids.map((id) => ({ k: "send" as const, raw: () => checkedMeeting({ t: "meeting-let-in", id: this.lookup(id) }) }));
      case "end": {
        const raw = checkedMeeting({ t: "meeting-end" });
        return [{ k: "send", raw: () => raw }];
      }
      case "ask": {
        // The room takes an ask only from the Meeting floor; ride up first when elsewhere.
        const raw = checkedMeeting({ t: "meeting-ask-join" });
        return [...this.toMeetingFloor(), { k: "send", raw: () => raw }];
      }
      case "join":
        // Joining is not a message: an invited person walks into the hall, and the room seats them.
        return [...stand, ...this.toMeetingFloor(), { k: "walk", points: [HALL_SPOT], speed: WALK_SPEED }, { k: "seat", id: "mine" }];
      case "leave":
        return [...stand, { k: "walk", points: [OUTSIDE_HALL], speed: WALK_SPEED }];
    }
  }

  private toMeetingFloor(): Op[] {
    if (this.onFloor(MEETING_SPACE.level, MEETING_SPACE.id)) return [];
    return [{ k: "ride", sp: { k: "building", id: MEETING_SPACE.id, level: MEETING_SPACE.level } }];
  }
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function describeOp(op: Op): string {
  switch (op.k) {
    case "walk":
      return `walking to ${op.points.at(-1)?.map(round2).join(", ")}`;
    case "ride":
      return `riding the lift to ${spaceKey(op.sp)}`;
    case "wait":
      return `waiting ${op.ms} ms`;
    case "seat":
      return "waiting for a seat";
    default:
      return op.k;
  }
}
