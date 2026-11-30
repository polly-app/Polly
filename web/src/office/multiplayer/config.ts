// Where the multiplayer server is.
//
// 1. `?server=<url>` on the page (testing against another server).
// 2. A page served over http(s) by the server's site itself (a browser guest, or `pnpm dev` in
//    server/ serving the built office): its own origin.
// 3. `VITE_POLLY_SERVER_URL` from the Vite env (`web/.env.local` to point a dev build elsewhere).
// 4. Defaults: the local server on localhost:8787 in development, the deployed one in builds.
//
// No secrets here: the server holds none that the page needs.

export const DEPLOYED_SERVER = "https://d2xls5n65cxffj.cloudfront.net";
export const DEV_SERVER = "http://localhost:8787";

const VITE_DEV_PORT = "5173";

export function serverUrl(loc: Pick<Location, "protocol" | "host" | "origin" | "port" | "search"> = location): string {
  const fromQuery = new URLSearchParams(loc.search).get("server");
  if (fromQuery && /^https?:\/\//.test(fromQuery)) return fromQuery.replace(/\/$/, "");
  if ((loc.protocol === "http:" || loc.protocol === "https:") && loc.port !== VITE_DEV_PORT) return loc.origin;
  const fromEnv = import.meta.env.VITE_POLLY_SERVER_URL as string | undefined;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  return import.meta.env.DEV ? DEV_SERVER : DEPLOYED_SERVER;
}
