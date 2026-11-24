// Per-socket traffic limits, pure so they can be tested without a runtime.
//
// - Size: a message over `MAX_MESSAGE_BYTES` is dropped; the third within a minute closes. The
//   host of a meeting may send bigger frames (`HOST_FRAME_MAX`, its agent's boards): the room
//   passes the cap for each socket.
// - Rate: a token bucket (20 per second, burst 30); over it, messages are dropped. Over 60 per
//   second for two seconds in a row closes the socket.

import { MAX_MESSAGE_BYTES } from "@polly/net";

export const RATE = 20;
export const BURST = 30;
export const HARD_RATE = 60;
export const HARD_SECONDS = 2;
export const BIG_LIMIT = 3;
const MINUTE = 60_000;

export type Limiter = {
  tokens: number;
  last: number;
  windowStart: number;
  windowCount: number;
  hotSeconds: number;
  bigs: number[];
};

export type Verdict = "ok" | "drop" | "close-big" | "close-fast";

export const createLimiter = (now: number): Limiter => ({ tokens: BURST, last: now, windowStart: now, windowCount: 0, hotSeconds: 0, bigs: [] });

/** Counts one message of `size` characters arriving at `now` (ms) and says what to do with it. */
export function admit(l: Limiter, size: number, now: number, cap: number = MAX_MESSAGE_BYTES): Verdict {
  if (size > cap) {
    l.bigs = l.bigs.filter((t) => now - t < MINUTE);
    l.bigs.push(now);
    return l.bigs.length >= BIG_LIMIT ? "close-big" : "drop";
  }

  // One-second windows for the hard cap.
  if (now - l.windowStart >= 1000) {
    const elapsed = Math.floor((now - l.windowStart) / 1000);
    l.hotSeconds = elapsed === 1 && l.windowCount > HARD_RATE ? l.hotSeconds + 1 : l.windowCount > HARD_RATE ? 1 : 0;
    l.windowStart += elapsed * 1000;
    l.windowCount = 0;
  }
  l.windowCount++;
  if (l.windowCount > HARD_RATE && l.hotSeconds + 1 >= HARD_SECONDS) return "close-fast";

  l.tokens = Math.min(BURST, l.tokens + ((now - l.last) / 1000) * RATE);
  l.last = now;
  if (l.tokens < 1) return "drop";
  l.tokens -= 1;
  return "ok";
}
