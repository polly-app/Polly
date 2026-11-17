// Invite codes: 16 characters of Crockford base32 (no I, L, O or U), so 80 random bits, shown in
// four groups (`7K3M-Q9TX-...`). Easy to read aloud and type; look-alikes are folded on input.

export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CODE_LENGTH = 16;

/** A fresh code from a secure random source (Web Crypto: browsers and Workers both have it). */
export function makeCode(random: (count: number) => ArrayLike<number> = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(CODE_LENGTH);
  let out = "";
  // 256 is a multiple of 32, so taking the low 5 bits is unbiased.
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[bytes[i] & 31];
  return out;
}

/** `XXXX-XXXX-XXXX-XXXX` for a canonical code. */
export const formatCode = (code: string): string => code.match(/.{1,4}/g)?.join("-") ?? code;

/**
 * The canonical code (16 upper-case letters, no dashes) from what a person typed or pasted: a
 * bare code with or without dashes or spaces in any case, a `/join/<code>` link, or a link with
 * `?join=<code>`. Null when it holds no valid code.
 */
export function parseCode(input: string): string | null {
  let s = input.trim();
  const fromPath = /\/join\/([^/?#\s]+)/i.exec(s);
  const fromQuery = /[?&]join=([^&#\s]+)/i.exec(s);
  if (fromPath) s = fromPath[1];
  else if (fromQuery) s = fromQuery[1];
  s = s
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  if (s.length !== CODE_LENGTH) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

/** Only the first group, for logs: never log a whole code. */
export const codeHint = (code: string): string => `${code.slice(0, 4)}…`;
