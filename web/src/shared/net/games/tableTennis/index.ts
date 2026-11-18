// Table tennis as a kit game: the GameDef the server's GameRoom runs and the client predicts with.

import type { GameDef } from "../kit";
import { HISTORY_TICKS, TICK_HZ } from "./constants";
import { decode, encode } from "./codec";
import { validClaim, validPhoneInput, validPose } from "./guards";
import { checkClaim } from "./hit";
import { phonePose } from "./paddleMap";
import { init, step } from "./match";
import type { HitClaim, PaddlePose, TTEvent, TTState } from "./types";

export const TABLE_TENNIS_ID = "table-tennis";

export const tableTennis: GameDef<TTState, PaddlePose, HitClaim, TTEvent> = {
  id: TABLE_TENNIS_ID,
  seats: 2,
  tickHz: TICK_HZ,
  sendHz: { players: 30, spectators: 10 },
  historyTicks: HISTORY_TICKS,
  init,
  step,
  checkClaim,
  encode,
  decode,
  validInput: validPose,
  validClaim,
  isOver: (s) => s.phase === "over",
  summary: (s) => ({ winner: s.rules.winner, score: [s.rules.score[0], s.rules.score[1]] }),
  phoneInput: (seat, x) => {
    const input = validPhoneInput(x);
    // The phone sends its turn relative to its own calibration, so the reference is identity.
    return input && (seat === 0 || seat === 1) ? phonePose(seat, input.q, [0, 0, 0, 1], input.rate) : null;
  },
};

export * from "./constants";
export type * from "./types";
export type { Vec3, Quat } from "../vec";
export { decode, encode, type EncodedState } from "./codec";
export { validClaim, validPhoneInput, validPose, type PhoneInput } from "./guards";
export { aimedArc, aimHelp, applyHit, landsRight, checkClaim, claimMaxAge, landing, reflect } from "./hit";
export { holdPoint, init, step } from "./match";
export * from "./place";
export * from "./paddleMap";
export { overTable, sideOf, stepBall, sweptPaddle, TABLE_TOP, type PhysEvent } from "./physics";
export { award, onBounce, onHit, onNet, onOut, serverFor, winnerOf, type Outcome } from "./rules";
