// The Game Room's rules (spec game-room-server), pure and shared by the Worker and the web office.
// Namespaced so each game keeps its own State, Action, apply and view names.
export * as chess from "./chess/rules";
export * as darts from "./darts/rules";
export * as dartsBoard from "./darts/board";
export * as flick from "./darts/flick";
export * as bowling from "./bowling/rules";
export * as bowlingSim from "./bowling/sim";
export * as bowlingScore from "./bowling/score";
export * as swipe from "./bowling/swipe";
export * as lane from "./bowling/lane";
export * as draw from "./draw/rules";
export * as drawMatch from "./draw/match";
export * as corner from "./draw/corner";
export { padStation, padViewFor, padWantsEvent, type PadStation } from "./padView";
export { WORDS } from "./draw/words";
export { makeRng, toSeed, type Rng } from "./rand";
export * from "./types";
