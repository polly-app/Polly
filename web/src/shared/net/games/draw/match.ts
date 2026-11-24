// Matching a guess against the word: case, spaces, punctuation and one trailing "s" do not count;
// one letter off (insert, delete or change) is "close".

/** Lower case letters and digits only, one trailing "s" dropped. */
export function norm(s: string): string {
  const t = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return t.length > 1 && t.endsWith("s") ? t.slice(0, -1) : t;
}

export function isRight(guess: string, word: string): boolean {
  const g = norm(guess);
  return g.length > 0 && g === norm(word);
}

/** Levenshtein distance exactly 1 after `norm`. */
export function isClose(guess: string, word: string): boolean {
  const a = norm(guess);
  const b = norm(word);
  if (!a || a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
  return a.slice(i) === b.slice(i + 1);
}
