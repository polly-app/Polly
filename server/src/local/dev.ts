// `pnpm dev`: the server on localhost:8787, in memory, serving the built office (`web/dist`) when
// there is one. LiveKit keys come from `server/.dev.vars` (see `.dev.vars.example`).

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startLocalServer } from "./server";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

function devVars(): Record<string, string> {
  const file = here("../../.dev.vars");
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && m[2]) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

const vars = { ...devVars(), ...process.env };
const liveKit = vars.LIVEKIT_URL && vars.LIVEKIT_API_KEY && vars.LIVEKIT_API_SECRET ? { url: vars.LIVEKIT_URL, key: vars.LIVEKIT_API_KEY, secret: vars.LIVEKIT_API_SECRET } : null;
const web = here("../../../web/dist");
const port = Number(vars.PORT ?? 8787);

await startLocalServer({ port, host: "*", webRoot: existsSync(web) ? web : undefined, liveKit });
console.log(`Polly server on http://localhost:${port} (voice ${liveKit ? "on" : "off"}, office ${existsSync(web) ? "web/dist" : "not built"})`);
