// The office owner's key (spec in @polly/net protocol.ts, "office owner"): made by the Worker,
// handed once to whoever made the office, and kept by the room only as its SHA-256.

const hex = (b: ArrayBuffer | Uint8Array): string => {
  let s = "";
  for (const x of new Uint8Array(b)) s += x.toString(16).padStart(2, "0");
  return s;
};

/** 16 random bytes as 32 hex characters (matches `OWNER_KEY`). */
export const makeOwnerKey = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));

export async function sha256Hex(text: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Equal hex strings, compared without an early exit. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
