// Agents tools (spec dev-mcp, requirement 8): agents_list, agent_send, agent_events, agent_cancel,
// approvals_list, approval_answer. Talks to the stack's backend only (ctx.stack.requireBackend()).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { BackendAddress, DevContext } from "../context.ts";
import { DevError, PACKAGE_DIR } from "../run.ts";
import { checkHarness, checkTable, harnessCatalog } from "./acpCheck.ts";
import { readTap, replaySteps, summarize, tapFiles } from "./acpLog.ts";
import { api, EventStream, type AgentRecord, type ApprovalWire } from "./client.ts";
import { ScriptSteps, scriptName } from "./script.ts";
import { OfficeTrace } from "./trace.ts";
import { TurnFolder, type WsEvent } from "./turn.ts";

/** Recorded turns kept in the repo, for agent_script({ replay }). */
export const REPLAYS_DIR = join(PACKAGE_DIR, "replays");

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export const DEFAULT_TIMEOUT_MS = 120_000;
const CANCEL_WAIT_MS = 10_000;
const PRACTICE = "practice";
const PRACTICE_NAME = "Practice";
// Raw events repeat the whole message with each chunk: room for a turn or two.
const RAW_MAX_CHARS = 1_000_000;

/** An agent as agents_list shows it. */
const brief = (a: AgentRecord) => ({
  id: a.id,
  name: a.name,
  harness: a.harness,
  role: a.role,
  ...(a.title ? { title: a.title } : {}),
  state: a.state,
  ...(a.currentTask ? { currentTask: a.currentTask } : {}),
  ...(a.stateDetail ? { stateDetail: a.stateDetail } : {}),
});

const approvalBrief = (a: ApprovalWire) => ({
  id: a.id,
  agentId: a.agentId,
  kind: a.kind ?? "permission",
  title: a.title,
  ...(a.detail ? { detail: a.detail.slice(0, 1000) } : {}),
  options: a.options ?? [],
  ...(a.card ? { card: { type: a.card.type, options: a.card.options, fields: a.card.fields, note: a.card.note } } : {}),
});

/** A `/ws` event shortened for agent_events: a streamed message keeps only its new text. */
function compact(e: WsEvent): WsEvent {
  if (e.type !== "agent.message") return e;
  return { type: e.type, agentId: e.agentId, messageId: e.messageId, role: e.role, delta: e.delta, done: e.done };
}

export function register(server: McpServer, ctx: DevContext): void {
  const stream = new EventStream(ctx);
  /** The turn being followed per agent, until it ends (a timed-out wait keeps it). */
  const active = new Map<string, { folder: TurnFolder; off: () => void }>();
  let scripts = 0;
  ctx.onShutdown(() => stream.close());

  async function connect(): Promise<BackendAddress> {
    const b = ctx.stack.requireBackend();
    await stream.ensure(b);
    return b;
  }

  function follow(agentId: string, initialState: string): TurnFolder {
    active.get(agentId)?.off();
    const folder = new TurnFolder(agentId, initialState);
    const off = stream.listen((e) => {
      if (folder.push(e)) {
        off();
        if (active.get(agentId)?.folder === folder) active.delete(agentId);
      }
    });
    active.set(agentId, { folder, off });
    return folder;
  }

  /** Resolves when the turn ends, (optionally) waits on an approval, or `timeoutMs` passes. */
  function waitFor(folder: TurnFolder, timeoutMs: number, stopOnApproval: boolean) {
    const ready = () => folder.done || (stopOnApproval && folder.waiting);
    if (ready()) return Promise.resolve(folder.result());
    return new Promise<ReturnType<TurnFolder["result"]>>((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve(folder.result(true));
      }, timeoutMs);
      // Registered after the folder's own listener, so the folder has seen the event first.
      const off = stream.listen(() => {
        if (!ready()) return;
        clearTimeout(timer);
        off();
        resolve(folder.result());
      });
    });
  }

  /** The agent asked for, or a practice-harness agent (made, and the office switched, when needed). */
  async function pickAgent(b: BackendAddress, agentId?: string): Promise<{ agent: AgentRecord; created: boolean; switched?: string }> {
    let agents = await api.agents(b);
    if (agentId) {
      const agent = agents.find((a) => a.id === agentId);
      if (!agent) throw new DevError(`No agent ${agentId}. Agents: ${agents.map((a) => `${a.id} (${a.name})`).join(", ") || "none"}.`);
      return { agent, created: false };
    }
    // Every agent runs on the office's one harness (manager.create ignores a harness asked
    // for), so a practice agent needs the office on the practice harness.
    let switched: string | undefined;
    const office = (await api.officeHarness(b)).harness;
    if (office !== PRACTICE) {
      if (!(await api.harnesses(b)).some((h) => h.id === PRACTICE))
        throw new DevError(`The office runs on ${office} and the practice harness is off (POLLY_PRACTICE_HARNESS). Pass an agentId to talk to ${office} for real.`);
      await api.setOfficeHarness(b, PRACTICE);
      switched = `office harness ${office} -> ${PRACTICE} (in this backend's data folder)`;
      agents = await api.agents(b);
    }
    const found = agents.find((a) => a.name === PRACTICE_NAME && a.role === "member");
    if (found) return { agent: found, created: false, switched };
    return { agent: await api.create(b, { name: PRACTICE_NAME, harness: PRACTICE }), created: true, switched };
  }

  const withHint = (turn: ReturnType<TurnFolder["result"]>) => ({
    ...turn,
    ...(!turn.ended && turn.approvals.some((a) => a.status === "pending")
      ? { waitingOn: "approval", next: "approval_answer({id, choice}) continues this turn and waits for it" }
      : {}),
    ...(turn.ended === "timeout" ? { next: "still running: agent_events for more, agent_cancel to stop" } : {}),
  });

  server.registerTool(
    "agents_list",
    { description: "The office's agents on the stack's backend: id, name, harness, role, state, current task." },
    ctx.safe(async () => {
      const b = await connect();
      const [office, agents] = await Promise.all([api.officeHarness(b), api.agents(b)]);
      return ctx.result({ officeHarness: office.harness, agents: agents.map(brief) });
    }),
  );

  server.registerTool(
    "agent_send",
    {
      description:
        "Send an agent a message as the user does. With wait (default) returns the folded turn: {reply, steps:[{kind,title,status,added?,removed?,body?}], plan, approvals, ended:'done'|'cancelled'|'timeout'}. Returns early, without `ended`, when the turn raises an approval: answer it with approval_answer. No agentId: the first agent on the practice harness, created (\"Practice\") when there is none. On the practice harness, a message with write/make/create/file asks a permission and writes a note; 'slow' runs 30 s (to try agent_cancel).",
      inputSchema: {
        agentId: z.string().optional().describe("Default: a practice-harness agent (made if missing)."),
        text: z.string().min(1),
        wait: z.boolean().optional().describe("Wait for the turn (default true). False: returns the messageId; read agent_events."),
        timeoutMs: z.number().int().min(1000).max(600_000).optional().describe(`Default ${DEFAULT_TIMEOUT_MS}.`),
      },
    },
    ctx.safe(async ({ agentId, text, wait = true, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
      const b = await connect();
      const { agent, created, switched } = await pickAgent(b, agentId);
      const folder = follow(agent.id, stream.state(agent.id) ?? agent.state);
      const { messageId } = await api.send(b, agent.id, text);
      folder.start(messageId);
      const head = {
        agent: { id: agent.id, name: agent.name, harness: agent.harness },
        ...(agent.harness !== PRACTICE ? { realHarness: `${agent.harness} runs on its own account: real model calls` } : {}),
        ...(created ? { created: true } : {}),
        ...(switched ? { switched } : {}),
      };
      if (!wait) return ctx.result({ ...head, messageId, since: stream.lastSeq, next: "agent_events({agentId, since}) for what happens" });
      return ctx.result({ ...head, turn: withHint(await waitFor(folder, timeoutMs, true)) });
    }),
  );

  server.registerTool(
    "agent_events",
    {
      description:
        "The raw /ws events polly-dev heard for one agent since it connected (up to 1000 kept per agent), oldest first. Each has a seq; pass the last one as `since` for only newer ones. Streamed message chunks show only their new text (delta).",
      inputSchema: {
        agentId: z.string(),
        since: z.number().int().min(0).optional(),
        limit: z.number().int().min(1).max(1000).optional().describe("Newest N of them (default 200)."),
        raw: z.boolean().optional().describe("Events exactly as sent (each message chunk with the whole message so far)."),
      },
    },
    ctx.safe(async ({ agentId, since = 0, limit = 200, raw = false }) => {
      await connect();
      const all = stream.events(agentId, since);
      const kept = all.slice(-limit);
      return ctx.result({
        agentId,
        state: stream.state(agentId),
        count: kept.length,
        ...(all.length > kept.length ? { dropped: all.length - kept.length } : {}),
        last: kept.at(-1)?.seq ?? since,
        events: kept.map((k) => ({ seq: k.seq, t: new Date(k.t).toISOString(), ...(raw ? k.event : compact(k.event)) })),
      }, raw ? RAW_MAX_CHARS : undefined);
    }),
  );

  server.registerTool(
    "agent_cancel",
    {
      description: "Stop the agent's turn (as the chat's stop button) and return the folded turn once it ends (up to 10 s).",
      inputSchema: { agentId: z.string() },
    },
    ctx.safe(async ({ agentId }) => {
      const b = await connect();
      const followed = active.get(agentId)?.folder;
      followed?.cancelled();
      await api.cancel(b, agentId);
      if (!followed) return ctx.result({ ok: true, agentId, note: "no turn sent by polly-dev was being followed" });
      return ctx.result({ ok: true, turn: withHint(await waitFor(followed, CANCEL_WAIT_MS, false)) });
    }),
  );

  server.registerTool(
    "approvals_list",
    { description: "Every pending approval (Needs you): agents' permission requests with their options, and question cards (kind 'question') with their choices or fields." },
    ctx.safe(async () => {
      const b = await connect();
      return ctx.result({ approvals: (await api.approvals(b)).map(approvalBrief) });
    }),
  );

  server.registerTool(
    "approval_answer",
    {
      description:
        "Answer a pending approval. Permission: choice is 'allow', 'deny', or an option's id or label. Question card: choice is the answer (an option, a JSON list of options, a form's values as JSON by label, or words). With wait (default) returns the agent's turn after the answer.",
      inputSchema: {
        id: z.string(),
        choice: z.string().min(1),
        wait: z.boolean().optional(),
        timeoutMs: z.number().int().min(1000).max(600_000).optional().describe(`Default ${DEFAULT_TIMEOUT_MS}.`),
      },
    },
    ctx.safe(async ({ id, choice, wait = true, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
      const b = await connect();
      const pending = await api.approvals(b);
      const ap = pending.find((a) => a.id === id);
      if (!ap) throw new DevError(`No pending approval ${id}. Pending: ${pending.map((a) => `${a.id} (${a.title})`).join(", ") || "none"}.`);
      let folder: TurnFolder | undefined;
      if (ap.kind === "question") {
        // The answer comes to the agent as a new user message, which starts a new turn.
        if (wait) {
          folder = follow(ap.agentId, stream.state(ap.agentId) ?? "idle");
          folder.start(null);
        }
        await api.decide(b, id, { decision: "answer", text: choice });
      } else {
        const options = ap.options ?? [];
        const low = choice.toLowerCase();
        const option = options.find((o) => o.id === choice) ?? options.find((o) => o.label.toLowerCase() === low);
        if (!option && low !== "allow" && low !== "deny")
          throw new DevError(`"${choice}" is not allow, deny or one of: ${options.map((o) => `${o.id} (${o.label})`).join(", ")}.`);
        const decision = option ? (option.kind.startsWith("reject") ? "deny" : "allow") : low;
        await api.decide(b, id, option ? { decision, optionId: option.id } : { decision });
        folder = active.get(ap.agentId)?.folder;
        folder?.answered(id, decision);
      }
      if (!wait || !folder) return ctx.result({ ok: true, id, agentId: ap.agentId, ...(wait ? { note: "no turn of this agent was being followed; read agent_events" } : {}) });
      return ctx.result({ ok: true, id, turn: withHint(await waitFor(folder, timeoutMs, true)) });
    }),
  );

  server.registerTool(
    "agent_script",
    {
      description:
        'Make a practice-harness agent act out a turn you write, over real ACP, and return the folded turn like agent_send. Steps (one key each): {say}, {think}, {plan:[{content,status}]}, {tool:{title,kind?,status?,output?,diff?:{path,old?,new}}}, {file:{path,text}} (writes in the agent\'s folder), {permission:{title,options?,onDeny?}}, {mcp:{server,tool,args,title?,required?}} (a real call to one of the session\'s tool servers: polly-chief give_studio_work, polly-ui question cards, polly-team messages...), {wait:ms}, {fail:"words"} (the prompt fails), {crash:code} (the harness process exits mid-turn), {hang:true} (until agent_cancel), {stop:"max_tokens"|"refusal"|...}. replay: play a recording made by acp_replay_make instead. No agentId: the Practice agent (made if missing).',
      inputSchema: {
        agentId: z.string().optional().describe("An agent on the practice harness. Default: the Practice agent."),
        steps: z.array(z.record(z.string(), z.unknown())).min(1).max(200).optional(),
        replay: z.string().optional().describe("A recording in tools/dev-mcp/replays (acp_replay_make), by name."),
        name: z.string().max(60).optional().describe("Script file name in the run's scripts folder. Default script-<n>."),
        wait: z.boolean().optional().describe("Wait for the turn (default true)."),
        timeoutMs: z.number().int().min(1000).max(600_000).optional().describe(`Default ${DEFAULT_TIMEOUT_MS}.`),
      },
    },
    ctx.safe(async ({ agentId, steps, replay, name, wait = true, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
      if (!steps === !replay) throw new DevError("Pass steps or replay (one of them).");
      let list: unknown[];
      if (replay) {
        const path = join(REPLAYS_DIR, `${scriptName(replay)}.json`);
        if (!existsSync(path)) throw new DevError(`No replay ${path}. Make one with acp_replay_make.`);
        list = (JSON.parse(readFileSync(path, "utf8")) as { steps: unknown[] }).steps;
      } else list = steps!;
      const parsed = ScriptSteps.safeParse(list);
      if (!parsed.success) throw new DevError(`steps: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "step"}: ${i.message}`).join("; ")}`);
      const b = await connect();
      const { agent, created, switched } = await pickAgent(b, agentId);
      if (agent.harness !== PRACTICE) throw new DevError(`${agent.name} runs on ${agent.harness}; scripts play only on the practice harness.`);
      scripts++;
      const file = scriptName(name ?? replay ?? `script-${scripts}`);
      writeFileSync(join(ctx.run().scripts, `${file}.json`), `${JSON.stringify({ steps: parsed.data }, null, 2)}\n`);
      const folder = follow(agent.id, stream.state(agent.id) ?? agent.state);
      const { messageId } = await api.send(b, agent.id, `script:${file}`);
      folder.start(messageId);
      const head = { agent: { id: agent.id, name: agent.name }, script: file, ...(created ? { created: true } : {}), ...(switched ? { switched } : {}) };
      if (!wait) return ctx.result({ ...head, messageId, since: stream.lastSeq });
      return ctx.result({ ...head, turn: withHint(await waitFor(folder, timeoutMs, true)) });
    }),
  );

  server.registerTool(
    "office_trace",
    {
      description:
        "Send one message (default: to the Chief of Staff) and follow the whole office until it is quiet: every agent that worked, when, on what, its tool steps and reply, the approvals raised, and who handed work to whom (a message one agent passes to another is credited to the agent whose tool step was running then, e.g. give_studio_work). Returns early when an approval waits on the user. Use with agent_script on the practice harness to test hand-offs without model calls.",
      inputSchema: {
        text: z.string().min(1).optional().describe("The message. Or steps."),
        steps: z.array(z.record(z.string(), z.unknown())).min(1).max(200).optional().describe("A script (as agent_script) the first agent plays instead of a message; it must be on the practice harness."),
        agentId: z.string().optional().describe("Who gets the message. Default: the Chief of Staff."),
        quietMs: z.number().int().min(500).max(60_000).optional().describe("How long no agent may be working before the trace ends. Default 4000."),
        timeoutMs: z.number().int().min(2000).max(900_000).optional().describe("Default 180000."),
      },
    },
    ctx.safe(async ({ text, steps, agentId, quietMs = 4000, timeoutMs = 180_000 }) => {
      if (!text === !steps) throw new DevError("Pass text or steps (one of them).");
      const b = await connect();
      const agents = await api.agents(b);
      const to = agentId ? agents.find((a) => a.id === agentId) : agents.find((a) => a.role === "chief");
      if (!to) throw new DevError(agentId ? `No agent ${agentId}.` : "The office has no Chief of Staff (role chief).");
      if (steps) {
        const parsed = ScriptSteps.safeParse(steps);
        if (!parsed.success) throw new DevError(`steps: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "step"}: ${i.message}`).join("; ")}`);
        if (to.harness !== PRACTICE) throw new DevError(`${to.name} runs on ${to.harness}; scripts play only on the practice harness.`);
        scripts++;
        const file = `trace-${scripts}`;
        writeFileSync(join(ctx.run().scripts, `${file}.json`), `${JSON.stringify({ steps: parsed.data }, null, 2)}\n`);
        text = `script:${file}`;
      }
      const trace = new OfficeTrace(agents.map((a) => ({ id: a.id, name: a.name, role: a.role, state: stream.state(a.id) ?? a.state })));
      const off = stream.listen((e) => trace.push(e));
      try {
        const { messageId } = await api.send(b, to.id, text!);
        trace.sentByUs(messageId);
        const ended = await new Promise<"quiet" | "approval" | "timeout">((done) => {
          const tick = setInterval(() => {
            const now = Date.now();
            if (trace.pendingApprovals().length) return finish("approval");
            if (now - trace.t0 > timeoutMs) return finish("timeout");
            if (trace.started && trace.busy().length === 0 && now - trace.lastEventAt > quietMs) return finish("quiet");
            if (!trace.started && now - trace.t0 > Math.max(quietMs, 15_000)) return finish("quiet");
          }, 200);
          const finish = (why: "quiet" | "approval" | "timeout") => {
            clearInterval(tick);
            done(why);
          };
        });
        return ctx.result({
          ended,
          to: { id: to.id, name: to.name },
          ms: Date.now() - trace.t0,
          tree: trace.tree(to.id),
          handoffs: trace.handoffs,
          turns: trace.turns,
          approvals: trace.approvals,
          ...(ended === "approval" ? { next: "approvals_list / approval_answer, then office_trace again or agent_events" } : {}),
          ...(ended === "timeout" ? { stillWorking: trace.busy() } : {}),
        }, 60_000);
      } finally {
        off();
      }
    }),
  );

  server.registerTool(
    "acp_log",
    {
      description:
        "The raw ACP JSON-RPC between the backend and each harness process, from the tap every harness runs through under polly-dev (backend agents/acp_tap.py; env and headers values are hidden). Without file: lists the tap files (agent, harness, pid, exited). With agentId or file: that process's lines in a few words each (method, id, update kind, text). full: the messages as sent.",
      inputSchema: {
        agentId: z.string().optional().describe("The newest tap of this agent."),
        file: z.string().optional().describe("A tap file name or path from the list."),
        method: z.string().optional().describe('Only lines whose method or update kind contains this, e.g. "session/prompt", "tool_call", "permission".'),
        dir: z.enum(["in", "out", "err"]).optional().describe("in: backend to harness; out: harness to backend; err: stderr."),
        last: z.number().int().min(1).max(2000).optional().describe("The newest N lines (default 120)."),
        full: z.boolean().optional(),
      },
    },
    ctx.safe(async ({ agentId, file, method, dir, last = 120, full = false }) => {
      const files = tapFiles(ctx.run().acp);
      if (!agentId && !file)
        return ctx.result({ folder: ctx.run().acp, files: files.map((f) => ({ file: basename(f.path), agentId: f.agentId, harness: f.harness, pid: f.child, lines: f.lines, startedAt: new Date(f.startedAt * 1000).toISOString(), exited: f.exited })) });
      const pick = file ? files.find((f) => basename(f.path) === basename(file) || f.path === file) : files.find((f) => f.agentId === agentId);
      if (!pick) throw new DevError(`No tap ${file ?? `for agent ${agentId}`} in ${ctx.run().acp}. A tap starts when the agent's harness starts (its first message).`);
      let lines = readTap(pick.path);
      if (dir) lines = lines.filter((l) => l.dir === dir);
      let shown = lines.map((l) => ({ l, s: summarize(l) }));
      if (method) shown = shown.filter(({ s }) => s.what.includes(method));
      const total = shown.length;
      shown = shown.slice(-last);
      return ctx.result({
        file: basename(pick.path),
        agentId: pick.agentId,
        harness: pick.harness,
        total,
        lines: full ? shown.map(({ l }) => l) : shown.map(({ s }) => s),
      }, full ? 200_000 : 40_000);
    }),
  );

  server.registerTool(
    "acp_replay_make",
    {
      description:
        "Turn one recorded turn from an ACP tap (any harness: a real Claude Code, Kiro or Codex turn the owner ran once) into a practice script saved in tools/dev-mcp/replays/<name>.json, so agent_script({ replay }) plays the same text, thoughts, plan, tool steps, diffs, permission asks and stop again with no model call. MCP tool calls replay as tool steps only.",
      inputSchema: {
        name: z.string().min(1).max(60),
        agentId: z.string().optional().describe("The newest tap of this agent."),
        file: z.string().optional().describe("A tap file from acp_log."),
        turn: z.number().int().optional().describe("Which session/prompt, from 1; -1 the last (default)."),
        replace: z.boolean().optional(),
      },
    },
    ctx.safe(async ({ name, agentId, file, turn = -1, replace = false }) => {
      const files = tapFiles(ctx.run().acp);
      const pick = file ? files.find((f) => basename(f.path) === basename(file) || f.path === (isAbsolute(file) ? file : resolve(file))) : files.find((f) => !agentId || f.agentId === agentId);
      if (!pick) throw new DevError(`No tap ${file ?? (agentId ? `for agent ${agentId}` : "")} in ${ctx.run().acp}.`);
      let made;
      try {
        made = replaySteps(readTap(pick.path), turn);
      } catch (e) {
        throw new DevError((e as Error).message);
      }
      mkdirSync(REPLAYS_DIR, { recursive: true });
      const path = join(REPLAYS_DIR, `${scriptName(name)}.json`);
      if (existsSync(path) && !replace) throw new DevError(`${path} exists; pass replace: true.`);
      const recording = { from: { harness: pick.harness, file: basename(pick.path), turn }, prompt: made.prompt, stopReason: made.stopReason, steps: made.steps };
      writeFileSync(path, `${JSON.stringify(recording, null, 2)}\n`);
      return ctx.result({ ok: true, path, harness: pick.harness, steps: made.steps.length, kinds: [...new Set(made.steps.map((s) => Object.keys(s)[0]))], stopReason: made.stopReason, next: `agent_script({ replay: "${scriptName(name)}" })` });
    }),
  );

  server.registerTool(
    "harness_check",
    {
      description:
        "Run the same short ACP check on each harness straight from polly-dev and compare them: initialize (protocol, agent info, capabilities, sign-in methods), session/new (modes, models and other options), timings. prompt: also send one short prompt and test session/cancel; on any harness but practice that is a real model call on the owner's account, so it needs real: true and the owner's go-ahead. Starting a harness and opening a session make no model call.",
      inputSchema: {
        harnesses: z.array(z.string()).optional().describe('Harness ids. Default ["practice"]. "installed" checks every installed one.'),
        prompt: z.boolean().optional(),
        real: z.boolean().optional().describe("Allow prompt on real harnesses (model calls). Only with the owner's go-ahead."),
        timeoutMs: z.number().int().min(2000).max(180_000).optional().describe("Per call. Default 45000."),
      },
    },
    ctx.safe(async ({ harnesses = [PRACTICE], prompt = false, real = false, timeoutMs = 45_000 }) => {
      const catalog = harnessCatalog(ctx.repoRoot);
      const wanted = harnesses.includes("installed") ? catalog.harnesses.filter((h) => h.installed) : harnesses.map((id) => {
        const h = catalog.harnesses.find((x) => x.id === id);
        if (!h) throw new DevError(`No harness ${id}. Harnesses: ${catalog.harnesses.map((x) => x.id).join(", ")}.`);
        return h;
      });
      if (prompt && !real && wanted.some((h) => h.id !== PRACTICE))
        throw new DevError("prompt on a real harness makes a model call on the owner's account: pass real: true, and only with the owner's go-ahead.");
      const results = [];
      for (const h of wanted) {
        const isPractice = h.id === PRACTICE;
        results.push(
          await checkHarness(h, {
            path: catalog.path,
            prompt,
            timeoutMs,
            promptText: isPractice ? "hello" : "Reply with the single word ok. Do not use any tools.",
            cancelText: isPractice ? "slow" : "Count from 1 to 200, one number per line. Do not use any tools.",
          }),
        );
      }
      return ctx.result({ table: checkTable(results), results }, 40_000);
    }),
  );

  server.registerTool(
    "agent_kill",
    {
      description:
        "Kill one agent's harness process (found from its ACP tap) to test how the office recovers: mid-turn, the chat should show the failure and the next message start a new session. Returns the agent's state as heard over /ws a few seconds later. Only processes polly-dev's backend started.",
      inputSchema: {
        agentId: z.string(),
        signal: z.enum(["SIGKILL", "SIGTERM"]).optional().describe("Default SIGKILL."),
        waitMs: z.number().int().min(0).max(30_000).optional().describe("How long to listen after. Default 3000."),
      },
    },
    ctx.safe(async ({ agentId, signal = "SIGKILL", waitMs = 3000 }) => {
      await connect();
      // A session that just failed is started again with the next message: give it a moment.
      let tap = null;
      for (const t0 = Date.now(); Date.now() - t0 < 5000; await new Promise((r) => setTimeout(r, 200))) {
        tap = tapFiles(ctx.run().acp).find((f) => f.agentId === agentId && f.exited === null && f.child !== null && alive(f.child));
        if (tap) break;
      }
      if (!tap?.child) throw new DevError(`No running harness process for ${agentId} (it starts with the agent's first message; see acp_log).`);
      const since = stream.lastSeq;
      try {
        process.kill(tap.child, signal);
      } catch (e) {
        throw new DevError(`Could not signal pid ${tap.child}: ${(e as Error).message}`);
      }
      ctx.log.add("polly-dev", `agent_kill: ${signal} to ${tap.harness} pid ${tap.child} (agent ${agentId})`, "warn");
      await new Promise((r) => setTimeout(r, waitMs));
      const events = stream.events(agentId, since).map((k) => {
        const e = k.event;
        if (e.type === "agent.updated") {
          const a = e.agent as { state?: string; stateDetail?: string };
          return { seq: k.seq, type: e.type, state: a.state, detail: a.stateDetail };
        }
        if (e.type === "agent.message") return { seq: k.seq, type: e.type, role: e.role, delta: e.delta };
        return { seq: k.seq, type: e.type };
      });
      return ctx.result({ ok: true, killed: { pid: tap.child, harness: tap.harness, signal }, state: stream.state(agentId), events, next: "agent_send again to see the agent start a new session" });
    }),
  );
}
