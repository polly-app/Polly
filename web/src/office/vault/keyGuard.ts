// Pure: does a message about to go into the chat carry a secret? Everything in the chat is seen
// by agents (and kept in transcripts), so a key or a password belongs in the Vault instead.

export type SecretHit = {
  /** What it looks like, for the guard's sentence. */
  kind: "api_key" | "token" | "password";
  /** The exact text that looks secret, so it can be taken out of the message. */
  match: string;
  /** A suggested environment variable name, from the provider the key looks like. */
  suggest: string;
  /** Hosts the key usually goes to, when the provider is known. */
  hosts: string[];
};

type Rule = { re: RegExp; kind: SecretHit["kind"]; suggest: string; hosts: string[]; group?: number };

const RULES: Rule[] = [
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}/, kind: "api_key", suggest: "ANTHROPIC_API_KEY", hosts: ["api.anthropic.com"] },
  { re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/, kind: "api_key", suggest: "OPENAI_API_KEY", hosts: ["api.openai.com"] },
  { re: /\bsk_[a-f0-9]{40,}\b/, kind: "api_key", suggest: "ELEVENLABS_API_KEY", hosts: ["api.elevenlabs.io"] },
  { re: /\b(?:ghp|gho|ghs|ghu)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}/, kind: "token", suggest: "GITHUB_TOKEN", hosts: ["api.github.com"] },
  { re: /\bxox[abpr]-[A-Za-z0-9-]{20,}/, kind: "token", suggest: "SLACK_TOKEN", hosts: ["slack.com"] },
  { re: /\bAKIA[0-9A-Z]{16}\b/, kind: "api_key", suggest: "AWS_ACCESS_KEY_ID", hosts: [] },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/, kind: "api_key", suggest: "GOOGLE_API_KEY", hosts: ["generativelanguage.googleapis.com"] },
  { re: /\b(?:sk|rk|pk)_live_[0-9A-Za-z]{20,}/, kind: "api_key", suggest: "STRIPE_API_KEY", hosts: ["api.stripe.com"] },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, kind: "token", suggest: "API_TOKEN", hosts: [] },
  { re: /\b(?:password|passwd|pwd|passcode)\s*(?:is|[:=])\s*(\S{4,})/i, kind: "password", suggest: "", hosts: [], group: 1 },
  { re: /\b(?:api[_ -]?key|secret|token)\s*(?:is|[:=])\s*([A-Za-z0-9_\-./+=]{16,})/i, kind: "api_key", suggest: "API_KEY", hosts: [], group: 1 },
];

/** A long run of letters and digits with no words in it: what most keys look like. */
function looksRandom(word: string): boolean {
  if (word.length < 32 || /^https?:/i.test(word) || /[/\\]/.test(word)) return false;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/].filter((r) => r.test(word)).length;
  if (kinds < 2 || !/\d/.test(word)) return false;
  // Hex hashes in a commit or a log line are not keys; long mixed-case tokens are.
  if (/^[a-f0-9]{40}$/.test(word)) return false;
  const counts = new Map<string, number>();
  for (const c of word) counts.set(c, (counts.get(c) ?? 0) + 1);
  let entropy = 0;
  for (const n of counts.values()) entropy -= (n / word.length) * Math.log2(n / word.length);
  return entropy > 4;
}

export function findSecret(text: string): SecretHit | null {
  for (const rule of RULES) {
    const m = rule.re.exec(text);
    if (m) return { kind: rule.kind, match: m[rule.group ?? 0], suggest: rule.suggest, hosts: rule.hosts };
  }
  const word = text.split(/[\s"'`,;()<>[\]{}]+/).find(looksRandom);
  return word ? { kind: "api_key", match: word, suggest: "API_KEY", hosts: [] } : null;
}

/** The message with the secret taken out. */
export function withoutSecret(text: string, hit: SecretHit, replacement = ""): string {
  return text.split(hit.match).join(replacement).replace(/[ \t]{2,}/g, " ").trim();
}

/** An environment variable name from whatever the user typed. */
export function envName(text: string): string {
  return text
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "_$1")
    .slice(0, 64);
}

/** "api.x.com, *.y.org" -> ["api.x.com", "*.y.org"], with schemes and paths dropped. */
export function hostList(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
    .filter(Boolean);
}
