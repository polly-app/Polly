// The Polly multiplayer Worker.
//
// | Route                    | What it does                                                     |
// | POST /api/offices        | Makes an office: a fresh invite code, marked created on its room |
// | GET  /join/<code>        | 302 to /office.html?join=<code> (the page is built with base ./) |
// | /parties/office/<code>   | WebSocket into that office's OfficeRoom                          |
// | POST /livekit/token      | A LiveKit token for someone in the office (voice.ts)              |
// | /parties/game/<match>    | WebSocket into a match's GameRoom (?t=<token>)                   |
// | GET  /paddle/<code>      | 302 to /paddle.html?c=<code>: a phone paddle's pairing link      |
// | POST /api/paddle/redeem  | { code } -> { name, token, seat } for the phone, once            |
// | anything else            | The built web office (web/dist) from static assets               |

import { getServerByName, routePartykitRequest } from "partyserver";
import { formatCode, makeCode, MATCH_NAME, PAIR_CODE, parseCode } from "@polly/net";
import { corsHeaders, originAllowed } from "./origin";
import { handleLiveKitToken } from "./voice";

export { OfficeRoom } from "./officeRoom";
export { CreateLimit } from "./createLimit";
export { GameRoom } from "./gameRoom";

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
      const room = await getServerByName(env.Office, code);
      const made = await room.fetch(new Request(`${url.origin}/parties/office/${code}/create`, { method: "POST" }));
      if (!made.ok) return json({ error: "create-failed" }, 500, cors);
      return json({ code, link: `${url.origin}/join/${formatCode(code)}` }, 200, cors);
    }

    if (url.pathname === "/livekit/token") return handleLiveKitToken(request, env, cors);
    // game-floor: phone paddle pairing ------------------------------------------------------------
    const paddle = /^\/paddle\/([^/]+)\/?$/.exec(url.pathname);
    if (paddle) {
      const code = decodeURIComponent(paddle[1]).toLowerCase();
      if (!PAIR_CODE.test(code)) return new Response("That pairing link doesn't look right.", { status: 404 });
      return Response.redirect(`${url.origin}/paddle.html?c=${code}`, 302);
    }
    if (url.pathname === "/api/paddle/redeem") {
      if (request.method !== "POST") return json({ error: "method" }, 405, cors);
      const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
      const m = typeof body?.code === "string" ? PAIR_CODE.exec(body.code) : null;
      if (!m) return json({ error: "expired" }, 404, cors);
      const room = await getServerByName(env.Game, m[1]);
      const res = await room.fetch(new Request(`${url.origin}/parties/game/${m[1]}/internal/redeem`, { method: "POST", body: JSON.stringify({ code: body?.code }) }));
      if (!res.ok) return json({ error: "expired" }, 404, cors);
      return json(await res.json(), 200, cors);
    }
    // -----------------------------------------------------------------------------------------------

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
          if (className === "Game") return MATCH_NAME.test(name) ? undefined : new Response("No such match", { status: 404 }); // game-floor
          return new Response("Not found", { status: 404 });
        },
        onBeforeRequest: () => new Response("Not found", { status: 404 }),
      });
      return routed ?? new Response("Not found", { status: 404 });
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
