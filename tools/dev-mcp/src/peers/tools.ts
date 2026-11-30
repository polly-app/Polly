// peers tools (spec dev-mcp, requirement 9): office_share, peers_add, peers_do, peers_list,
// peers_remove. Bots are people in a shared office on the local multiplayer server (bot.ts), over
// the real presence socket. The invite code and owner key never leave this process: results show
// `codeHint` only (and scrub() removes the code anywhere else).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { codeHint, formatCode, NAME_MAX, parseCode, type Space } from "@polly/net";
import { z } from "zod";
import type { DevContext } from "../context.ts";
import { DevError, errorWords } from "../run.ts";
import { Bot, BOT_ORIGIN, type OpenSocket, type Step } from "./bot.ts";
import { lobbySpot } from "./paths.ts";

/** The shared office polly-dev made, kept in this process. */
export type SharedOffice = { code: string; ownerKey: string | null; server: string; at: number };

let office: SharedOffice | null = null;
const bots = new Map<string, Bot>();
let nextBot = 1;

/** The office from office_share, for other tool groups (a page joins it with `?join=<code>`). */
export const sharedOffice = (): SharedOffice | null => office;
/** The query a page adds to join the shared office (holds the full code: never put it in a result unscrubbed). */
export const pageJoinQuery = (): string | null => (office ? `join=${office.code}` : null);

const NAMES = ["Ava", "Ben", "Chloe", "Dev", "Esme", "Finn", "Gia", "Hugo", "Iris", "Jon", "Kira", "Leo", "Mia", "Noor", "Omar"];
const AVATARS = ["Business_Female_01", "Business_Male_01", "Female_Adult_03", "Male_Adult_02", "Female_Adult_08", "Male_Adult_05", "Business_Female_03", "Business_Male_04"];
/** The HQ lobby floor's height (floorY(0, LOTS[0].baseY): plaza 4 + 0.25 + 0.02 lobby skin). */
const LOBBY_Y = 4.27;
const LOBBY: Space = { k: "building", id: "hq", level: 0 };
/** One office holds 16 people; leave room for a page or two. */
const MAX_BOTS = 15;

const xz = z.tuple([z.number(), z.number()]);
const stepSchema = z
  .object({
    walk: z.array(xz).min(1).max(64).optional().describe("World [x, z] points, walked in straight lines at walking speed (3.3 m/s)."),
    run: z.boolean().optional().describe("With walk: run (6.5 m/s)."),
    speed: z.number().min(0.2).max(10).optional().describe("With walk: metres a second."),
    floor: z.number().int().min(0).max(99).optional().describe("Ride the lift to this level (1.5 s standing still, then the space changes). 28 is the Meeting floor, 27 the CEO office/boardroom."),
    building: z.string().optional().describe("With floor: 'hq' (default), a tower id, or 'island' to go outside."),
    at: xz.optional().describe("With floor: where the bot stands on arrival (default: where it is)."),
    y: z.number().optional().describe("With floor: the floor's height in metres (default: unchanged; read it from a page's state)."),
    talk: z.boolean().optional().describe("Talking flag: the `talk` clip while standing. No audio: a voice needs a page."),
    sit: z.boolean().optional().describe("Sit down (`sit` clip) where the bot is, or stand up."),
    yaw: z.number().optional().describe("With sit: facing, radians."),
    seat: z.union([z.number().int().min(1).max(11), z.literal("mine")]).optional().describe("Walk to a Meeting floor seat and sit; 'mine' is the seat the room gave this bot."),
    wait: z.number().int().min(0).max(60_000).optional().describe("Do nothing for this many ms."),
    meeting: z
      .enum(["start", "invite", "let-in", "join", "leave", "ask", "end"])
      .optional()
      .describe("start (host: title, invite), invite / let-in (host: ids), join (ride to 28, walk into the hall, take the seat given), leave (walk out of the hall), ask (ask the host to be let in, from the Meeting floor), end (host)."),
    title: z.string().optional().describe("With meeting: start."),
    invite: z.array(z.string()).optional().describe("With meeting: start. Bot ids ('b2') or presence ids."),
    ids: z.array(z.string()).optional().describe("With meeting: invite / let-in. Bot ids or presence ids."),
    screen: z.enum(["claim", "release"]).optional().describe("Take or give back a screen lock (no media is shared: a real share needs a page)."),
    n: z.number().int().min(1).max(4).optional().describe("With screen: a Meeting floor screen 1 to 4; none means the boardroom's (or the meeting's default)."),
  })
  .strict();
type StepArgs = z.infer<typeof stepSchema>;

const ACTIONS = ["walk", "floor", "talk", "sit", "seat", "wait", "meeting", "screen"] as const;

/** A tool step as a bot step; exactly one action each. */
export function toStep(a: StepArgs): Step {
  const set = ACTIONS.filter((k) => a[k] !== undefined);
  if (set.length !== 1) throw new DevError(`Each step needs exactly one of ${ACTIONS.join(", ")}; got ${set.length ? set.join(" + ") : "none"}: ${JSON.stringify(a)}`);
  if (a.walk) return { walk: a.walk, run: a.run, speed: a.speed };
  if (a.floor !== undefined) return { floor: a.floor, building: a.building, at: a.at, y: a.y };
  if (a.talk !== undefined) return { talk: a.talk };
  if (a.sit !== undefined) return { sit: a.sit, yaw: a.yaw };
  if (a.seat !== undefined) return { seat: a.seat };
  if (a.wait !== undefined) return { wait: a.wait };
  if (a.screen) return { screen: a.screen, n: a.n as 1 | 2 | 3 | 4 | undefined };
  switch (a.meeting) {
    case "start":
      return { meeting: "start", title: a.title, invite: a.invite };
    case "invite":
    case "let-in":
      if (!a.ids?.length) throw new DevError(`meeting: ${a.meeting} needs ids.`);
      return { meeting: a.meeting, ids: a.ids };
    default:
      return { meeting: a.meeting! };
  }
}

export function register(server: McpServer, ctx: DevContext, open?: OpenSocket): void {
  const requireOffice = (): SharedOffice => {
    if (!office) throw new DevError("No shared office yet. Call office_share first.");
    return office;
  };
  const botOf = (id: string): Bot => {
    const b = bots.get(id);
    if (!b) throw new DevError(`No bot ${id}. Bots: ${[...bots.keys()].join(", ") || "none"}.`);
    return b;
  };
  // A bot id ("b2") as that bot's presence id; anything else is taken as a presence id.
  const lookup = (id: string): string => {
    const b = bots.get(id);
    if (!b) return id;
    if (!b.selfId) throw new Error(`${id} is not in the office yet`);
    return b.selfId;
  };
  const botByPresence = (presenceId: string): string | null => [...bots.values()].find((b) => b.selfId === presenceId)?.id ?? null;
  const removeAll = () => {
    for (const b of bots.values()) b.close();
    bots.clear();
  };
  ctx.onShutdown(removeAll);

  server.registerTool(
    "office_share",
    {
      description:
        "Make a shared office on the local multiplayer server (POST /api/offices) and keep its invite in polly-dev. Returns codeHint only. Bots from peers_add join it; a page joins it with the join query (polly-dev fills in the code: it is never shown). A new office_share replaces the old one and drops its bots.",
    },
    ctx.safe(async () => {
      const base = ctx.stack.requireServer();
      ctx.assertLocalUrl(base);
      const res = await fetch(`${base}/api/offices`, { method: "POST", headers: { Origin: BOT_ORIGIN } });
      const text = await res.text();
      if (!res.ok) throw new DevError(`POST /api/offices answered ${res.status}: ${text.slice(0, 200)}${res.status === 429 ? " (20 offices an hour per IP)" : ""}`);
      const body = JSON.parse(text) as { code?: unknown; ownerKey?: unknown };
      const code = typeof body.code === "string" ? parseCode(body.code) : null;
      if (!code || code !== body.code) throw new DevError("POST /api/offices answered no valid invite code.");
      ctx.addSecret(code);
      ctx.addSecret(formatCode(code));
      const ownerKey = typeof body.ownerKey === "string" ? body.ownerKey : null;
      ctx.addSecret(ownerKey);
      removeAll();
      office = { code, ownerKey, server: base, at: Date.now() };
      ctx.log.add("polly-dev", `office_share: made office ${codeHint(code)} on ${base}`);
      return ctx.result({
        ok: true,
        codeHint: codeHint(code),
        server: base,
        // Scrubbed in this result; page tools read the real query from sharedOffice()/pageJoinQuery().
        joinQuery: `?join=${code}`,
        link: `${base}/join/<code>`,
        note: "The page joins with ?join=<code> on office.html (InvitePane's JoinPrompt asks for a name). Bots cannot share media: a voice or a screen share needs a page.",
      });
    }),
  );

  server.registerTool(
    "peers_add",
    {
      description: `Add bots to the shared office: each is one presence socket (hello with name, look and resume token), sending state every 100 ms when it changed past the office page's threshold. They start in the HQ lobby. Returns each bot's id ('b1'...) and presence id once welcomed. At most ${MAX_BOTS}.`,
      inputSchema: {
        count: z.number().int().min(1).max(MAX_BOTS),
        names: z.array(z.string().min(1).max(NAME_MAX)).optional().describe("Display names, in order (default: Ava, Ben, ...)."),
        avatars: z.array(z.string()).optional().describe("Avatar ids from the character catalog (default: a few Rocketbox ids)."),
      },
    },
    ctx.safe(async ({ count, names, avatars }) => {
      const o = requireOffice();
      if (bots.size + count > MAX_BOTS) throw new DevError(`That makes ${bots.size + count} bots; at most ${MAX_BOTS} (an office holds 16 people).`);
      const added: Bot[] = [];
      for (let i = 0; i < count; i++) {
        const n = nextBot++;
        const id = `b${n}`;
        const [x, zz] = lobbySpot(n - 1);
        const bot = new Bot({
          id,
          name: names?.[i] ?? NAMES[(n - 1) % NAMES.length],
          avatar: avatars?.[i] ?? AVATARS[(n - 1) % AVATARS.length],
          server: o.server,
          code: o.code,
          start: { x, y: LOBBY_Y, z: zz, yaw: 0, anim: "idle", spd: 0, air: 0, sp: LOBBY },
          open,
          lookup,
          log: (text, level) => ctx.log.add(`bot:${id}`, text, level),
        });
        bot.connect(); // throws on a name or look the server would refuse
        bots.set(id, bot);
        added.push(bot);
      }
      const settled = await Promise.allSettled(added.map((b) => b.whenLive()));
      const failed = settled.flatMap((s, i) => (s.status === "rejected" ? [`${added[i].id}: ${errorWords(s.reason)}`] : []));
      return ctx.result({
        ok: failed.length === 0,
        bots: added.map((b) => ({ id: b.id, name: b.name, presenceId: b.selfId, status: b.status, error: b.error })),
        ...(failed.length ? { failed } : {}),
      });
    }),
  );

  server.registerTool(
    "peers_do",
    {
      description:
        "Queue steps for a bot, in order; each step has exactly one action: walk, floor (lift ride), talk, sit, seat, wait, meeting (start / invite / let-in / join / leave / ask / end), screen (claim / release). Messages are checked with the server's own @polly/net guards first, so one the server would drop fails here. Bots have no media: a voice or a share needs a page. With wait (default) returns when the steps finish (at most timeoutMs).",
      inputSchema: {
        id: z.string().describe("Bot id, e.g. 'b1'."),
        steps: z.array(stepSchema).min(1).max(50),
        wait: z.boolean().optional().describe("Wait for the steps to finish (default true)."),
        replace: z.boolean().optional().describe("Drop the bot's queued steps first (default false)."),
        timeoutMs: z.number().int().min(100).max(120_000).optional().describe("Default 30000."),
      },
    },
    ctx.safe(async ({ id, steps, wait, replace, timeoutMs }) => {
      const bot = botOf(id);
      if (bot.status !== "live" && bot.status !== "reconnecting") throw new DevError(`${id} is ${bot.status}${bot.error ? ` (${bot.error})` : ""}; add a new bot.`);
      const list = steps.map(toStep);
      if (replace) bot.cancel();
      bot.error = null;
      bot.do(list);
      if (wait !== false) {
        const until = Date.now() + (timeoutMs ?? 30_000);
        while (!bot.idle && Date.now() < until && bot.open) await sleep(50);
      }
      // One more tick's worth so the last state has gone out.
      await sleep(150);
      const v = bot.view(botByPresence);
      return bot.error ? ctx.fail(bot.error, { bot: v }) : ctx.result({ ok: true, done: bot.idle, bot: v });
    }),
  );

  server.registerTool(
    "peers_list",
    { description: "Every bot: position, space, clip, talking, what it is doing, and what it hears (each other person's last state and how long ago, the meeting, the boardroom screen's holder, asks to join)." },
    ctx.safe(async () =>
      ctx.result({
        office: office ? { codeHint: codeHint(office.code), server: office.server } : null,
        bots: [...bots.values()].map((b) => b.view(botByPresence)),
      }),
    ),
  );

  server.registerTool(
    "peers_remove",
    { description: "Disconnect one bot (the others hear `left`), or every bot when no id is given.", inputSchema: { id: z.string().optional() } },
    ctx.safe(async ({ id }) => {
      const ids = id ? [botOf(id).id] : [...bots.keys()];
      for (const k of ids) {
        bots.get(k)?.close();
        bots.delete(k);
      }
      return ctx.result({ ok: true, removed: ids, left: [...bots.keys()] });
    }),
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** For tests: forget the office and the bots. */
export function resetPeers(): void {
  for (const b of bots.values()) b.close();
  bots.clear();
  office = null;
  nextBot = 1;
}
