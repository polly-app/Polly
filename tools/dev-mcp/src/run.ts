// The run folder, size clipping, scrubbing and tool results (spec dev-mcp, design "Run folder").
// Every tool result goes through jsonResult()/errorResult(), so nothing leaves polly-dev unscrubbed.

import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** `tools/dev-mcp/` (this file is `tools/dev-mcp/src/run.ts`). */
export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/**
 * The repo root: `POLLY_REPO_ROOT`, else `../..` from the package. A relative value is taken from
 * where Kiro ran `pnpm --dir tools/dev-mcp start` (pnpm's INIT_CWD), since pnpm runs the script
 * inside tools/dev-mcp.
 */
export const REPO_ROOT = process.env.POLLY_REPO_ROOT
  ? resolve(process.env.INIT_CWD ?? process.cwd(), process.env.POLLY_REPO_ROOT)
  : resolve(PACKAGE_DIR, "..", "..");

export const KEEP_RUNS = 10;
const SUBFOLDERS = ["data", "shots", "perf", "logs", "media", "acp", "scripts"] as const;

export type Run = {
  /** `yyyymmdd-hhmmss` (with `-2`, `-3` if two runs start in the same second). */
  id: string;
  dir: string;
  data: string;
  shots: string;
  perf: string;
  logs: string;
  media: string;
  /** The ACP tap's files: one JSON line per JSON-RPC message, per harness process (`acp_log`). */
  acp: string;
  /** Practice-agent scripts (`agent_script`), read by the practice agent through POLLY_PRACTICE_SCRIPTS. */
  scripts: string;
};

/** Where runs go: `POLLY_DEV_OUT`, else `tools/dev-mcp/.runs/` (git-ignored). */
export const runsRoot = (env: NodeJS.ProcessEnv = process.env): string =>
  env.POLLY_DEV_OUT ? resolve(env.POLLY_DEV_OUT) : join(PACKAGE_DIR, ".runs");

const pad = (n: number) => String(n).padStart(2, "0");
export const runId = (d: Date): string =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

const RUN_NAME = /^\d{8}-\d{6}(-\d+)?$/;

/** Deletes all but the newest `keep` run folders under `root`. Only touches names shaped like a run id. */
export function pruneRuns(root: string, keep = KEEP_RUNS): string[] {
  let names: string[];
  try {
    names = readdirSync(root).filter((n) => RUN_NAME.test(n) && statSync(join(root, n)).isDirectory());
  } catch {
    return [];
  }
  // Ids sort by time as strings; a `-n` suffix sorts after its base second.
  names.sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  const gone = names.slice(keep);
  for (const n of gone) rmSync(join(root, n), { recursive: true, force: true });
  return gone;
}

/** Makes a fresh run folder with its subfolders, then prunes so `keep` runs remain (this one included). */
export function newRun(root = runsRoot(), now = new Date(), keep = KEEP_RUNS): Run {
  mkdirSync(root, { recursive: true });
  const base = runId(now);
  let id = base;
  for (let i = 2; ; i++) {
    try {
      mkdirSync(join(root, id));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      id = `${base}-${i}`;
    }
  }
  const dir = join(root, id);
  const run = { id, dir } as Run;
  for (const s of SUBFOLDERS) {
    run[s] = join(dir, s);
    mkdirSync(run[s], { recursive: true });
  }
  pruneRuns(root, keep);
  return run;
}

// ---- Scrubbing -------------------------------------------------------------------------------

/** Exact secrets polly-dev knows (the backend token, owner keys, full invite codes). */
const known = new Set<string>();
/** Remember a secret so scrub() always removes it. Ignores strings shorter than 6 characters. */
export function addSecret(secret: string | null | undefined): void {
  if (secret && secret.length >= 6) known.add(secret);
}

const REDACTED = "[redacted]";
const CODE_CH = "[0-9A-HJKMNP-TV-Z]";
// A full invite code: 16 Crockford base32 characters, bare or as XXXX-XXXX-XXXX-XXXX.
const INVITE = new RegExp(`(?<![0-9A-Za-z.])(${CODE_CH}{4})(-?)(${CODE_CH}{4})\\2(${CODE_CH}{4})\\2(${CODE_CH}{4})(?![0-9A-Za-z])`, "g");
const KEY_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{30,}/g, // Google / Gemini
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/g, // OpenAI / Anthropic
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, // AWS access key id
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g, // GitHub
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWTs (LiveKit tokens and the like)
];
// `Bearer x`, `?token=x`, `&key=x`, `FOO_API_KEY=x`, `"apiKey": "x"`.
const BEARER = /\b(Bearer|Basic)\s+[^\s"',;]+/gi;
const QUERY = /([?&](?:token|key|api_?key|secret|ticket|ownerKey|access_token)=)[^&\s"'#]+/gi;
const ENV_ASSIGN = /\b([A-Z0-9_]*(?:API_KEY|_KEY|TOKEN|SECRET|PASSWORD))=([^\s"']+)/g;
const JSON_FIELD = /("[A-Za-z0-9_]*(?:token|secret|password|passwd|authorization|api_?key|apiKey|ownerKey|privateKey|private_key|accessKey|access_key)"\s*:\s*)"([^"\\]|\\.)*"/gi;

/**
 * Removes secrets from any text: known secrets, anything shaped like an API key or bearer
 * token, key-named fields and query params, and full invite codes (kept as the first 4
 * characters plus `…`, like `codeHint`).
 */
export function scrub(text: string): string {
  let out = text;
  for (const s of known) out = out.split(s).join(REDACTED);
  out = out.replace(JSON_FIELD, `$1"${REDACTED}"`);
  out = out.replace(BEARER, `$1 ${REDACTED}`);
  out = out.replace(QUERY, `$1${REDACTED}`);
  out = out.replace(ENV_ASSIGN, `$1=${REDACTED}`);
  for (const p of KEY_PATTERNS) out = out.replace(p, REDACTED);
  // A run of digits only is a number (a long decimal), not a code; real codes are addSecret'ed.
  out = out.replace(INVITE, (m: string, first: string) => (/^[0-9-]+$/.test(m) ? m : `${first}…`));
  return out;
}

// ---- Clipping and results -------------------------------------------------------------------

export const DEFAULT_MAX_CHARS = 20_000;

/** Cuts text to `max` characters, saying how much was dropped. */
export function clip(text: string, max = DEFAULT_MAX_CHARS): { text: string; clipped: boolean } {
  if (text.length <= max) return { text, clipped: false };
  return { text: `${text.slice(0, max)}\n…[clipped: ${text.length - max} of ${text.length} characters dropped]`, clipped: true };
}

/** The last `n` lines of a text (the chat's 14-line rule for step bodies). */
export const lastLines = (text: string, n = 14): string => text.split("\n").slice(-n).join("\n");

/** A tool result: `value` as pretty JSON, scrubbed, clipped to `max` characters. */
export function jsonResult(value: unknown, max = DEFAULT_MAX_CHARS): CallToolResult {
  const raw = JSON.stringify(value, null, 2) ?? "null";
  return { content: [{ type: "text", text: clip(scrub(raw), max).text }] };
}

/** A failed tool call, in words: `{ ok: false, error, ...extra }` with `isError`. */
export function errorResult(message: string, extra: Record<string, unknown> = {}): CallToolResult {
  return { ...jsonResult({ ok: false, error: message, ...extra }), isError: true };
}

/** An error whose message is meant for the dev agent as-is. */
export class DevError extends Error {}

/** The words for any thrown value: a message, never a stack trace. */
export const errorWords = (e: unknown): string => (e instanceof Error ? e.message : String(e)) || "unknown error";

/** Wraps a tool handler so a throw becomes errorResult(words), never a bare stack trace. */
export function safe<A extends unknown[]>(handler: (...args: A) => Promise<CallToolResult> | CallToolResult) {
  return async (...args: A): Promise<CallToolResult> => {
    try {
      return await handler(...args);
    } catch (e) {
      return errorResult(errorWords(e));
    }
  };
}

/** True for loopback addresses only (requirement 11.1). */
export function isLocalUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";
  } catch {
    return false;
  }
}

/** Throws a DevError unless `url` is a loopback address. */
export function assertLocalUrl(url: string): string {
  if (!isLocalUrl(url)) throw new DevError(`${url} is not a 127.0.0.1/localhost address; polly-dev only talks to local servers.`);
  return url;
}
