// Agent share links: one Durable Object per shared agent, keyed by the link's id. It keeps the
// agent's package (what Polly's backend built: look, instructions, apps by name, schedules,
// skills; never memory, chats or sign-ins) and the SHA-256 of the key that may change or remove
// it. The key is made here and handed once to whoever shared the agent; nobody signs in.
//
// | Route                  | What it does                                                   |
// | POST   /api/agents     | Stores a package. Answers its id, link and key                 |
// | GET    /api/agents/<id>| The package, for "Add from link"                               |
// | PUT    /api/agents/<id>| Replaces the package (Authorization: Bearer <key>)             |
// | DELETE /api/agents/<id>| Turns the link off (Authorization: Bearer <key>)               |
// | GET    /a/<id>         | The link's page: the agent's card and "Add to Polly"            |

import { DurableObject } from "cloudflare:workers";
import { makeOwnerKey, sameHex, sha256Hex } from "./owner";

/** The biggest package a link holds, in bytes of JSON. */
export const MAX_PACKAGE_BYTES = 1_000_000;
/** Durable Object values are capped: a package is stored in pieces of this many bytes. */
const CHUNK = 100_000;
export const SHARE_ID = /^[A-Za-z0-9_-]{22}$/;

type Meta = { keyHash: string; createdAt: number; updatedAt: number; chunks: number };
export type Stored = { pkg: string; createdAt: number; updatedAt: number };

export class SharedAgent extends DurableObject<Env> {
  private async write(pkg: string, meta: Omit<Meta, "chunks">): Promise<void> {
    const bytes = new TextEncoder().encode(pkg);
    const old = await this.ctx.storage.get<Meta>("meta");
    const chunks = Math.max(1, Math.ceil(bytes.length / CHUNK));
    const entries: Record<string, unknown> = { meta: { ...meta, chunks } };
    for (let i = 0; i < chunks; i++) entries[`c${i}`] = bytes.slice(i * CHUNK, (i + 1) * CHUNK);
    await this.ctx.storage.put(entries);
    if (old && old.chunks > chunks) await this.ctx.storage.delete(Array.from({ length: old.chunks - chunks }, (_, i) => `c${chunks + i}`));
  }

  /** Stores a new package; false when this id is already taken. */
  async create(pkg: string, keyHash: string, now: number): Promise<boolean> {
    if (await this.ctx.storage.get<Meta>("meta")) return false;
    await this.write(pkg, { keyHash, createdAt: now, updatedAt: now });
    return true;
  }

  async read(): Promise<Stored | null> {
    const meta = await this.ctx.storage.get<Meta>("meta");
    if (!meta) return null;
    const parts = await this.ctx.storage.get<Uint8Array>(Array.from({ length: meta.chunks }, (_, i) => `c${i}`));
    const total = new Uint8Array([...parts.values()].reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (let i = 0; i < meta.chunks; i++) {
      const p = parts.get(`c${i}`);
      if (!p) return null;
      total.set(p, at);
      at += p.length;
    }
    return { pkg: new TextDecoder().decode(total), createdAt: meta.createdAt, updatedAt: meta.updatedAt };
  }

  /** "ok", "missing" or "forbidden". */
  async update(pkg: string, keyHash: string, now: number): Promise<"ok" | "missing" | "forbidden"> {
    const meta = await this.ctx.storage.get<Meta>("meta");
    if (!meta) return "missing";
    if (!sameHex(meta.keyHash, keyHash)) return "forbidden";
    await this.write(pkg, { keyHash: meta.keyHash, createdAt: meta.createdAt, updatedAt: now });
    return "ok";
  }

  async remove(keyHash: string): Promise<"ok" | "missing" | "forbidden"> {
    const meta = await this.ctx.storage.get<Meta>("meta");
    if (!meta) return "missing";
    if (!sameHex(meta.keyHash, keyHash)) return "forbidden";
    await this.ctx.storage.deleteAll();
    return "ok";
  }
}

/** 16 random bytes as 22 URL-safe characters. */
export function makeShareId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A package as Polly's backend builds it (`sharing/package.py`), checked only for its shape:
 *  the app that adds the agent checks every field again. */
export function checkPackage(text: string): string | null {
  if (new TextEncoder().encode(text).length > MAX_PACKAGE_BYTES) return "too-big";
  let pkg: unknown;
  try {
    pkg = JSON.parse(text);
  } catch {
    return "not-json";
  }
  if (!pkg || typeof pkg !== "object") return "not-a-package";
  const p = pkg as { format?: unknown; version?: unknown; agent?: { name?: unknown } };
  if (p.format !== "polly-agent" || p.version !== 1) return "not-a-package";
  if (!p.agent || typeof p.agent.name !== "string" || !p.agent.name.trim() || p.agent.name.length > 60) return "not-a-package";
  return null;
}

const bearer = (request: Request): string => {
  const h = request.headers.get("Authorization") ?? "";
  const m = /^Bearer\s+([0-9a-f]{32})$/i.exec(h.trim());
  return m ? m[1].toLowerCase() : "";
};

const json = (body: unknown, status: number, headers: Record<string, string>) =>
  Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } });

/** Reads the body as text, refusing more than the package limit (plus room for the wrapper). */
async function bodyText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_PACKAGE_BYTES + 1024) return null;
  const text = await request.text();
  return new TextEncoder().encode(text).length > MAX_PACKAGE_BYTES + 1024 ? null : text;
}

/** The package inside `{ "package": {...} }`, as JSON text, or why not. */
async function packageOf(request: Request): Promise<{ text: string } | { error: string; status: number }> {
  const raw = await bodyText(request);
  if (raw === null) return { error: "too-big", status: 413 };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return { error: "not-json", status: 400 };
  }
  const pkg = body && typeof body === "object" ? (body as { package?: unknown }).package : undefined;
  if (pkg === undefined) return { error: "no-package", status: 400 };
  const text = JSON.stringify(pkg);
  const bad = checkPackage(text);
  return bad ? { error: bad, status: bad === "too-big" ? 413 : 400 } : { text };
}

export async function handleSharedAgents(request: Request, env: Env, url: URL, cors: Record<string, string>): Promise<Response | null> {
  if (url.pathname === "/api/agents") {
    if (request.method !== "POST") return json({ error: "method" }, 405, cors);
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    const limit = env.CreateLimit.get(env.CreateLimit.idFromName(`share:${ip}`));
    if (!(await limit.take(Date.now()))) return json({ error: "too-many" }, 429, cors);
    const got = await packageOf(request);
    if ("error" in got) return json({ error: got.error }, got.status, cors);
    const key = makeOwnerKey();
    const keyHash = await sha256Hex(key);
    for (let tries = 0; tries < 3; tries++) {
      const id = makeShareId();
      const stub = env.SharedAgent.get(env.SharedAgent.idFromName(id));
      if (await stub.create(got.text, keyHash, Date.now())) return json({ id, link: `${url.origin}/a/${id}`, key }, 200, cors);
    }
    return json({ error: "create-failed" }, 500, cors);
  }

  const api = /^\/api\/agents\/([^/]+)\/?$/.exec(url.pathname);
  if (api) {
    const id = decodeURIComponent(api[1]);
    if (!SHARE_ID.test(id)) return json({ error: "not-found" }, 404, cors);
    const stub = env.SharedAgent.get(env.SharedAgent.idFromName(id));
    if (request.method === "GET") {
      const stored = await stub.read();
      if (!stored) return json({ error: "not-found" }, 404, cors);
      return new Response(`{"id":${JSON.stringify(id)},"createdAt":${stored.createdAt},"updatedAt":${stored.updatedAt},"package":${stored.pkg}}`, {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }
    const key = bearer(request);
    if (request.method === "PUT") {
      if (!key) return json({ error: "forbidden" }, 403, cors);
      const got = await packageOf(request);
      if ("error" in got) return json({ error: got.error }, got.status, cors);
      const done = await stub.update(got.text, await sha256Hex(key), Date.now());
      return done === "ok" ? json({ id, link: `${url.origin}/a/${id}` }, 200, cors) : json({ error: done === "missing" ? "not-found" : "forbidden" }, done === "missing" ? 404 : 403, cors);
    }
    if (request.method === "DELETE") {
      if (!key) return json({ error: "forbidden" }, 403, cors);
      const done = await stub.remove(await sha256Hex(key));
      if (done === "forbidden") return json({ error: "forbidden" }, 403, cors);
      // Gone already counts as done.
      return new Response(null, { status: 204, headers: cors });
    }
    return json({ error: "method" }, 405, cors);
  }

  const page = /^\/a\/([^/]+)\/?$/.exec(url.pathname);
  if (page) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    const id = decodeURIComponent(page[1]);
    const stored = SHARE_ID.test(id) ? await env.SharedAgent.get(env.SharedAgent.idFromName(id)).read() : null;
    return new Response(sharePage(id, stored), {
      status: stored ? 200 : 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        // The page runs no script of anyone's: only its own inline copy button.
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  return null;
}

// --- The link's page ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const str = (v: unknown, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 30) : []);
/** An app's slug in words: "googlecalendar" stays one word, "google_sheets" becomes two. */
const appWords = (slug: string) => slug.split(/[_-]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** The banner colours the office draws (web `agents/banner/pattern.ts`): deep, mid, light. */
const TONES: Record<string, [string, string, string]> = {
  purple: ["#4b3bd6", "#7d6ff5", "#c9c2ff"],
  lilac: ["#7b5fd1", "#a993ec", "#e3dbfb"],
  blue: ["#2f6fd8", "#5aa2ff", "#c7defc"],
  lime: ["#5f8f12", "#9cc93a", "#e2f4b3"],
  yellow: ["#b98200", "#efb92a", "#fbe7a6"],
  pink: ["#c23d82", "#ec74b2", "#f9cfe5"],
  orange: ["#c25a12", "#f08a3c", "#fbd6b6"],
  teal: ["#0f7f78", "#2fb3a8", "#bfece6"],
};
/** A character id, safe to put in a path on this site. */
const LOOK = /^[A-Za-z0-9_-]{1,80}$/;

/** The page a share link opens: the agent's pass (as in Polly: banner, face, name, title, what it
 *  carries, the link on its stub) and "Add to Polly". Every value from the package is escaped;
 *  nothing from it becomes a link, a style or a script, and the face is only ever one of the
 *  characters this site serves. */
export function sharePage(id: string, stored: Stored | null): string {
  let title = "Polly agent";
  let tones = TONES.purple;
  let card: string;
  if (!stored) {
    card = `<section class="gone"><p class="eyebrow">Share link</p><h1>This link is off</h1><p>Whoever shared this agent turned the link off, or it never existed. Ask them for a new one.</p></section>`;
  } else {
    let pkg: Record<string, unknown> = {};
    try {
      pkg = JSON.parse(stored.pkg) as Record<string, unknown>;
    } catch {
      pkg = {};
    }
    const agent = (pkg.agent ?? {}) as Record<string, unknown>;
    const profile = (agent.profile ?? {}) as Record<string, unknown>;
    const banner = (agent.banner ?? {}) as Record<string, unknown>;
    tones = TONES[str(banner.color, 20)] ?? TONES.purple;
    const name = str(agent.name, 60) || "An agent";
    const role = str(agent.title, 60) || "Agent";
    const summary = str(profile.summary, 300);
    const look = str(agent.look, 80);
    const apps = list(pkg.apps).map((a) => str((a as Record<string, unknown>)?.app, 40)).filter(Boolean);
    const skills = list(pkg.skills).map((s) => str((s as Record<string, unknown>)?.name, 64)).filter(Boolean);
    const schedules = list(pkg.schedules).length;
    title = `${name}, ${role} · Polly`;
    const stat = (n: number, one: string) => `<div><dd>${n}</dd><dt>${n === 1 ? one : `${one}s`}</dt></div>`;
    const face = LOOK.test(look)
      ? `<img src="/models/characters/portraits/${look}.webp" alt="" width="108" height="108" onerror="this.remove()">`
      : "";
    const carries = [
      apps.length ? `<li><b>Apps</b><span>${apps.map((a) => esc(appWords(a))).join(", ")}</span><small>By name only. You sign in to your own.</small></li>` : "",
      skills.length ? `<li><b>Skills</b><span>${skills.map(esc).join(", ")}</span></li>` : "",
      schedules ? `<li><b>Schedules</b><span>${schedules}</span><small>They arrive paused.</small></li>` : "",
    ].join("");
    card = `<article class="pass">
<div class="art"><span class="slot"></span></div>
<div class="face"><span class="tile">${face}</span></div>
<div class="id"><h1>${esc(name)}</h1><p class="role">${esc(role)}</p>${summary ? `<p class="sum">${esc(summary)}</p>` : ""}</div>
<dl class="stats">${stat(apps.length, "app")}${stat(skills.length, "skill")}${stat(schedules, "schedule")}</dl>
<div class="stub"><span class="label">Share link</span><span class="link"><span id="host"></span><b>${esc(id)}</b></span></div>
</article>
<section class="side">
<p class="eyebrow">Shared agent</p>
<h2>Add ${esc(name)} to your Polly</h2>
<p class="lead">Polly shows everything ${esc(name)} comes with before it joins. It runs on your own agent harness with your own apps; the person who shared it sees nothing of yours.</p>
${carries ? `<ul class="carries">${carries}</ul>` : ""}
<div class="actions"><a class="go" href="polly://agent/${id}">Add to Polly</a><button type="button" id="copy">Copy link</button></div>
<p class="fine">If nothing happens, open Polly, go to the Marketplace, choose <b>Add from link</b> and paste this page's address.</p>
</section>
<script>document.getElementById("host").textContent=location.host+"/a/";document.getElementById("copy").onclick=function(){var b=this;navigator.clipboard.writeText(location.href).then(function(){b.textContent="Copied";setTimeout(function(){b.textContent="Copy link"},2000)})}</script>`;
  }
  const [deep, mid, light] = tones;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
@font-face{font-family:Urbanist;src:url(/fonts/Urbanist.ttf) format("truetype");font-weight:100 900;font-display:swap}
@font-face{font-family:Anton;src:url(/fonts/Anton-Regular.ttf) format("truetype");font-display:swap}
:root{color-scheme:light;--ink:#17151f;--muted:#6c6979;--faint:#9a97a6;--line:rgb(23 21 31/.09);--deep:${deep};--mid:${mid};--light:${light};--stage:color-mix(in srgb,var(--mid) 7%,#f6f6f9)}
*{box-sizing:border-box}html,body{margin:0}
body{min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:0 16px 48px;color:var(--ink);font:400 15px/1.5 Urbanist,-apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;
background:radial-gradient(90% 50% at 50% 0%,color-mix(in srgb,var(--mid) 18%,transparent),transparent 70%),radial-gradient(circle at 1px 1px,rgb(23 21 31/.07) 1px,transparent 1.4px) 0 0/18px 18px,var(--stage)}
header{width:100%;max-width:960px;display:flex;align-items:center;justify-content:space-between;padding:22px 4px}
.brand{font-weight:800;font-size:20px;letter-spacing:-.02em}.brand span{color:var(--mid)}
.tag{color:var(--muted);font-size:13px}
main{width:100%;max-width:960px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:56px;align-items:center;margin-top:24px}
.lanyard{position:relative;display:flex;flex-direction:column;align-items:center}
.lanyard::before{content:"";width:14px;height:64px;border-radius:0 0 4px 4px;background:linear-gradient(90deg,var(--deep),var(--mid) 45%,var(--deep));opacity:.9}
.pass{width:300px;margin-top:-6px;border-radius:22px;background:#fff;box-shadow:0 0 0 1px rgb(23 21 31/.06),0 2px 4px rgb(16 14 30/.04),0 28px 56px -24px rgb(16 14 30/.4);transform-origin:50% 0;animation:hang .7s cubic-bezier(.2,.9,.25,1.15) both}
@keyframes hang{from{opacity:0;transform:translateY(-16px) rotate(-3deg)}60%{opacity:1}to{transform:none}}
.art{position:relative;height:108px;border-radius:22px 22px 0 0;overflow:hidden;background:
repeating-conic-gradient(from 45deg,var(--deep) 0 25%,var(--mid) 0 50%) 0 0/16px 16px;}
.art::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,transparent 30%,color-mix(in srgb,var(--light) 55%,transparent));mix-blend-mode:screen}
.slot{position:absolute;z-index:1;top:12px;left:50%;width:50px;height:8px;border-radius:999px;background:var(--stage);box-shadow:inset 0 1px 2px rgb(0 0 0/.28);transform:translateX(-50%)}
.face{display:flex;justify-content:center;margin-top:-58px;position:relative;z-index:1}
.tile{display:block;width:108px;height:108px;border-radius:28px;overflow:hidden;background:linear-gradient(160deg,var(--light),#fff);box-shadow:0 0 0 4px #fff,0 10px 22px -10px rgb(16 14 30/.45)}
.tile img{display:block;width:100%;height:100%;object-fit:cover;object-position:50% 12%}
.id{display:grid;justify-items:center;gap:3px;margin-top:14px;padding:0 22px;text-align:center}
h1{margin:0;font-size:24px;font-weight:800;line-height:1.15;letter-spacing:-.02em;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.role{margin:0;color:color-mix(in srgb,var(--mid) 72%,var(--ink));font-weight:650;font-size:14px}
.sum{margin:6px 0 0;color:var(--muted);font-size:13px;line-height:1.45}
.stats{display:grid;grid-template-columns:repeat(3,1fr);margin:16px 18px 0;border-radius:14px;background:#f7f7fa;box-shadow:inset 0 0 0 1px rgb(23 21 31/.05)}
.stats div{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 4px 9px}.stats div+div{border-left:1px solid rgb(23 21 31/.06)}
.stats dd{margin:0;font:400 22px/1 Anton,sans-serif}.stats dt{color:var(--faint);font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.stub{position:relative;display:grid;gap:5px;margin-top:18px;padding:14px 22px 18px;border-top:1.5px dashed rgb(23 21 31/.14)}
.stub::before,.stub::after{content:"";position:absolute;top:-10px;width:18px;height:18px;border-radius:50%;background:var(--stage)}.stub::before{left:-9px}.stub::after{right:-9px}
.label{color:var(--faint);font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.link{display:flex;min-width:0;overflow:hidden;font:500 12px/1.35 ui-monospace,"SF Mono",Menlo,monospace;white-space:nowrap}.link span{color:var(--faint);flex:none}.link b{overflow:hidden;text-overflow:ellipsis}
.side{max-width:460px;animation:rise .5s .15s cubic-bezier(.2,0,0,1) both}@keyframes rise{from{opacity:0;transform:translateY(8px)}}
.eyebrow{margin:0;color:color-mix(in srgb,var(--mid) 70%,var(--ink));font-size:11.5px;font-weight:700;letter-spacing:.07em;text-transform:uppercase}
h2{margin:10px 0 0;font-size:34px;line-height:1.08;font-weight:800;letter-spacing:-.03em}
.lead{margin:14px 0 0;color:var(--muted);font-size:15px;line-height:1.55}
.carries{margin:22px 0 0;padding:0;list-style:none;border-radius:14px;background:#fff;box-shadow:inset 0 0 0 1px var(--line)}
.carries li{display:grid;grid-template-columns:90px minmax(0,1fr);column-gap:12px;padding:11px 14px;font-size:14px}.carries li+li{border-top:1px solid var(--line)}
.carries b{font-weight:700}.carries span{color:var(--ink)}.carries small{grid-column:2;color:var(--faint);font-size:12.5px}
.actions{display:flex;gap:10px;margin-top:24px}
.actions a,.actions button{display:inline-flex;align-items:center;height:46px;padding:0 22px;border:0;border-radius:12px;font:700 15px/1 inherit;text-decoration:none;cursor:pointer;transition:transform .12s}
.actions a:active,.actions button:active{transform:translateY(1px)}
.go{background:var(--ink);color:#fff;box-shadow:0 1px 2px rgb(16 14 30/.18),inset 0 1px 0 rgb(255 255 255/.14)}
.go:hover{background:color-mix(in srgb,var(--ink) 86%,white)}
button{background:#fff;color:var(--ink);box-shadow:inset 0 0 0 1px rgb(23 21 31/.14)}button:hover{background:#f5f5f8}
.fine{margin:16px 0 0;color:var(--faint);font-size:13px;line-height:1.5}.fine b{color:var(--muted)}
.gone{grid-column:1/-1;justify-self:center;max-width:440px;padding:32px;border-radius:20px;background:#fff;box-shadow:0 0 0 1px var(--line),0 20px 40px -24px rgb(16 14 30/.3);text-align:center}
.gone h1{white-space:normal;margin-top:8px}.gone p:last-child{color:var(--muted)}
@media (max-width:760px){main{grid-template-columns:1fr;gap:28px;justify-items:center;margin-top:0}.side{text-align:center}.carries{text-align:left}.actions{justify-content:center;flex-wrap:wrap}h2{font-size:28px}}
@media (prefers-reduced-motion:reduce){.pass,.side{animation:none}}
</style></head><body>
<header><span class="brand">Polly<span>.</span></span><span class="tag">Your AI office</span></header>
<main>${stored ? `<div class="lanyard">${card.split("<section class=\"side\">")[0]}</div><section class="side">${card.split("<section class=\"side\">")[1]}` : card}</main>
</body></html>`;
}
