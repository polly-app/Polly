// The game kit: the shape every game follows, so the server's GameRoom can run any game by id.
// Pure TypeScript like the rest of shared/net: no DOM, Three.js or Workers APIs.

/** The result of one fixed step: the next state and what happened during it. */
export type StepResult<State, Event> = { s: State; events: Event[] };

/** Extra facts the server knows about a claim that the claim itself does not carry. */
export type ClaimContext = {
  /** Widens the "how old may a claim be" window, in ms: a phone seat's measured one-way delay. */
  slackMs?: number;
};

/**
 * A checked claim. On success, `tick` is the tick the claim was applied at (a claim from a tick or
 * two ahead is applied at the newest tick held), `s` is the state at that tick with the claim
 * applied and `events` what applying it caused. The caller rewinds to `tick`, puts `s` in its
 * place and replays (see `replay`).
 */
export type ClaimResult<State, Event = unknown> =
  | { ok: true; tick: number; s: State; events: Event[] }
  | { ok: false; why: string };

export type GameDef<State, Input, Claim, Event> = {
  /** Registry id, also sent on the wire: "table-tennis". */
  id: string;
  /** Number of players. */
  seats: number;
  /** Fixed physics rate. */
  tickHz: number;
  /** Snapshot rates. */
  sendHz: { players: number; spectators: number };
  /** How many ticks of history the server keeps for claims (covers the claim window plus slack). */
  historyTicks: number;
  /** The first state of a match. All randomness comes from `seed`. */
  init(seed: number): State;
  /**
   * One fixed tick. `inputs[seat]` is the input that arrived for that seat since the last tick, or
   * null when none did (the game keeps the last one). Deterministic: no `Math.random`, no clock.
   */
  step(s: State, inputs: readonly (Input | null)[]): StepResult<State, Event>;
  /** Checks a claim (a hit) against past states; see `ClaimResult`. */
  checkClaim(history: StateHistory<State, Input>, seat: number, c: Claim, ctx?: ClaimContext): ClaimResult<State, Event>;
  /** Compact JSON for the wire. */
  encode(s: State): unknown;
  /** The inverse of `encode`, or null for anything malformed. */
  decode(x: unknown): State | null;
  /** A clamped copy of a player's input, or null. */
  validInput(x: unknown): Input | null;
  /** A clamped copy of a claim, or null. */
  validClaim(x: unknown): Claim | null;
  /** True once the match is decided; the room stops its loop. */
  isOver(s: State): boolean;
  /** The score and the winner (null while undecided), for the room's `over` message. */
  summary(s: State): { winner: number | null; score: number[] };
  /** A phone's message as that seat's input (the server maps it), or null. Games without a
   * phone controller leave it out. */
  phoneInput?(seat: number, x: unknown): Input | null;
};

/** Any game, for code (the registry, GameRoom) that does not care which. */
export type AnyGameDef = GameDef<any, any, any, any>;

type Entry<S, I> = { tick: number; s: S; inputs: readonly (I | null)[] | null };

/**
 * The last `capacity` states by tick, with the inputs that took each state to the next, so a claim
 * can be checked at the tick it happened and the match replayed from there. Ticks are consecutive.
 */
export class StateHistory<S, I = unknown> {
  private readonly ring: (Entry<S, I> | undefined)[];
  private latest = -1;

  constructor(readonly capacity: number) {
    if (!(capacity >= 1) || !Number.isInteger(capacity)) throw new RangeError("StateHistory: capacity must be a positive integer");
    this.ring = new Array(capacity);
  }

  /** Newest tick held, or -1 when empty. */
  get latestTick(): number {
    return this.latest;
  }

  /** Oldest tick held, or -1 when empty. */
  get oldestTick(): number {
    if (this.latest < 0) return -1;
    let t = this.latest;
    while (t - 1 >= 0 && this.latest - (t - 1) < this.capacity && this.ring[this.slot(t - 1)]?.tick === t - 1) t--;
    return t;
  }

  /** Newest state, or undefined when empty. */
  get latestState(): S | undefined {
    return this.latest < 0 ? undefined : this.at(this.latest);
  }

  /**
   * Adds the state for `tick`. The first push may use any tick; after that `tick` must be the next
   * one, or an earlier held tick, which drops everything after it (a rewind).
   */
  push(tick: number, s: S): void {
    if (!Number.isInteger(tick) || tick < 0) throw new RangeError(`StateHistory: bad tick ${tick}`);
    if (this.latest >= 0 && tick !== this.latest + 1) {
      if (this.at(tick) === undefined) throw new RangeError(`StateHistory: tick ${tick} after ${this.latest}`);
      this.truncateAfter(tick - 1);
    }
    this.ring[this.slot(tick)] = { tick, s, inputs: null };
    this.latest = tick;
  }

  /** Records the inputs `step` was given to go from `tick` to `tick + 1`. */
  setInputs(tick: number, inputs: readonly (I | null)[]): void {
    const e = this.entry(tick);
    if (!e) throw new RangeError(`StateHistory: no tick ${tick}`);
    e.inputs = inputs;
  }

  at(tick: number): S | undefined {
    return this.entry(tick)?.s;
  }

  inputsAt(tick: number): readonly (I | null)[] | null {
    return this.entry(tick)?.inputs ?? null;
  }

  /** Drops every tick after `tick`. */
  truncateAfter(tick: number): void {
    if (tick >= this.latest) return;
    for (let t = Math.max(tick + 1, this.latest - this.capacity + 1); t <= this.latest; t++) this.ring[this.slot(t)] = undefined;
    this.latest = this.at(tick) === undefined ? -1 : tick;
  }

  private slot(tick: number): number {
    return tick % this.capacity;
  }

  private entry(tick: number): Entry<S, I> | undefined {
    if (!Number.isInteger(tick) || tick < 0 || tick > this.latest || this.latest - tick >= this.capacity) return undefined;
    const e = this.ring[this.slot(tick)];
    return e && e.tick === tick ? e : undefined;
  }
}

/**
 * Puts `s` in place of the state at `tick` and steps forward to the newest tick again with the
 * inputs recorded the first time, rewriting the history. Returns the new newest state and every
 * event the replay produced. Deterministic, so the server and a client agree on the result.
 */
export function replay<S, I, C, E>(
  def: GameDef<S, I, C, E>,
  history: StateHistory<S, I>,
  tick: number,
  s: S,
): StepResult<S, E> {
  const end = history.latestTick;
  if (history.at(tick) === undefined) throw new RangeError(`replay: tick ${tick} is not held`);
  const inputs: (readonly (I | null)[])[] = [];
  for (let t = tick; t < end; t++) inputs.push(history.inputsAt(t) ?? new Array<I | null>(def.seats).fill(null));
  history.push(tick, s);
  const events: E[] = [];
  let cur = s;
  for (let i = 0; i < inputs.length; i++) {
    const t = tick + i;
    history.setInputs(t, inputs[i]);
    const r = def.step(cur, inputs[i]);
    events.push(...r.events);
    cur = r.s;
    history.push(t + 1, cur);
  }
  return { s: cur, events };
}
