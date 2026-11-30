// The office owner's key (spec in @polly/net protocol.ts, "office owner"): made by the server,
// handed once to whoever made the office, and kept by the room only as its SHA-256.

import { createHash } from "node:crypto";

const hex = (b: ArrayBuffer | Uint8Array): string => {
  let s = "";
  for (const x of new Uint8Array(b)) s += x.toString(16).padStart(2, "0");
  return s;
};

/** 16 random bytes as 32 hex characters (matches `OWNER_KEY`). */
export const makeOwnerKey = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));

/** Synchronous underneath, so a room's run never waits on the thread pool. */
export async function sha256Hex(text: string): Promise<string> {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Equal hex strings, compared without an early exit. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
