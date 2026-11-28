// The Polly multiplayer Worker.
//
// | Route                    | What it does                                                     |
// | POST /api/offices        | Makes an office: a fresh invite code and owner key (officeRoom.ts) |
// | GET  /join/<code>        | 302 to /office.html?join=<code> (the page is built with base ./) |
// | /parties/office/<code>   | WebSocket into that office's OfficeRoom                          |
// | POST /livekit/token      | A LiveKit token for someone in the office (voice.ts)              |
// | GET  /pad/<code>         | 302 to /pad.html?p=<code>: a phone pad's QR link (game-room-server) |
// | GET  /pad/solo/<code>    | 302 to /pad.html?s=<code>: a pad for a solo office, through its relay (padRelay.ts) |
// | /parties/pad-relay/<id>  | WebSocket into a solo office's PadRelay                          |
// | /api/agents, /a/<id>     | Agent share links: store, read, update, remove, and the link's page (sharedAgents.ts) |
// | anything else            | The built web office (web/dist) from static assets               |

import { getServerByName, routePartykitRequest } from "partyserver";
import { formatCode, makeCode, PAD_CODE, parseCode } from "@polly/net";
import { corsHeaders, originAllowed } from "./origin";
import { handleLiveKitToken } from "./voice";
import { makeOwnerKey, sha256Hex } from "./owner";
import { handleSharedAgents } from "./sharedAgents";

export { OfficeRoom } from "./officeRoom";
export { CreateLimit } from "./createLimit";
export { SharedAgent } from "./sharedAgents";
export { PadRelay } from "./padRelay";

const json = (body: unknown, status: number, headers: Record<string, string>) => Response.json(body, { status, headers });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const cors = corsHeaders(origin);
    if (!originAllowed(origin, url.origin)) return new Response("Forbidden origin", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    if (url.pathname === "/api/offices") {
      if (request.method !== "POST") return json({ error: "method" }, 405, cors);
      const ip = request.headers.get("CF-Connecting-IP") ?? "local";
      const limit = env.CreateLimit.get(env.CreateLimit.idFromName(ip));
      if (!(await limit.take(Date.now()))) return json({ error: "too-many" }, 429, cors);
      const code = makeCode();
      const ownerKey = makeOwnerKey();
      const room = await getServerByName(env.Office, code);
      const made = await room.fetch(
        new Request(`${url.origin}/parties/office/${code}/create`, { method: "POST", body: JSON.stringify({ owner: await sha256Hex(ownerKey) }) }),
      );
      if (!made.ok) return json({ error: "create-failed" }, 500, cors);
      return json({ code, link: `${url.origin}/join/${formatCode(code)}`, ownerKey }, 200, cors);
    }

    if (url.pathname === "/livekit/token") return handleLiveKitToken(request, env, cors);

    if (url.pathname.startsWith("/api/agents") || url.pathname.startsWith("/a/")) {
      const shared = await handleSharedAgents(request, env, url, cors);
      if (shared) return shared;
    }

    // game-room-play: a solo office's pad link, `<relayId>.<secret>`, checked the same way.
    const solo = /^\/pad\/solo\/([^/]+)\/?$/.exec(url.pathname);
    if (solo) {
      const code = decodeURIComponent(solo[1]);
      const m = PAD_CODE.exec(code);
      if (!m || parseCode(m[1]) !== m[1]) return new Response("That pad link doesn't look right.", { status: 404 });
      return Response.redirect(`${url.origin}/pad.html?s=${code}`, 302);
    }

    // game-room-server: the phone pad's link, `<officeCode>.<secret>`, both parts checked for shape.
    const pad = /^\/pad\/([^/]+)\/?$/.exec(url.pathname);
    if (pad) {
      const code = decodeURIComponent(pad[1]);
      const m = PAD_CODE.exec(code);
      if (!m || parseCode(m[1]) !== m[1]) return new Response("That pad link doesn't look right.", { status: 404 });
      return Response.redirect(`${url.origin}/pad.html?p=${code}`, 302);
    }

    const join = /^\/join\/([^/]+)\/?$/.exec(url.pathname);
    if (join) {
      const code = parseCode(decodeURIComponent(join[1]));
      if (!code) return new Response("That invite code doesn't look right.", { status: 404 });
      return Response.redirect(`${url.origin}/office.html?join=${code}`, 302);
    }

    if (url.pathname.startsWith("/parties/")) {
      const routed = await routePartykitRequest(request, env, {
        // Only canonical codes reach a room, so `abcd-...` and `ABCD...` can never be two offices,
        // and HTTP from outside never reaches `onRequest` (that is only for POST /api/offices).
        onBeforeConnect: (_req, { className, name }) => {
          if (className === "Office") return parseCode(name) === name ? undefined : new Response("No such office", { status: 404 });
          if (className === "PadRelay") return parseCode(name) === name ? undefined : new Response("No such relay", { status: 404 });
          return new Response("Not found", { status: 404 });
        },
        onBeforeRequest: () => new Response("Not found", { status: 404 }),
      });
      return routed ?? new Response("Not found", { status: 404 });
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
