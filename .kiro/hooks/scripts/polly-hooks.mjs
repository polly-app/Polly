#!/usr/bin/env node
// Polly's Kiro hooks: one script, one subcommand per hook (see the JSON files in .kiro/hooks/).
//
// Exit codes (Kiro hooks v1): 0 adds stdout to the agent's context; 2 blocks the event (PreToolUse,
// UserPromptSubmit, PreTaskExec); any other non-zero sends stderr to the agent as an error.
// State (session start, prompts, test runs, the current task) lives in .kiro/hooks/.state/, which
// git ignores. Nothing here reads a secret's value: secret files are only checked by name, and the
// fake-service flags are the only lines read from backend/.env.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";

const ROOT = resolve(dirname(new URL(import.meta.url).pathname), "../../..");
const STATE = join(ROOT, ".kiro/hooks/.state");
const HOME = process.env.HOME ?? "";
process.env.PATH = [`${HOME}/Library/pnpm`, `${HOME}/.local/bin`, "/opt/homebrew/bin", "/usr/local/bin", process.env.PATH].join(":");

// ---------- small helpers ----------------------------------------------------------------------

function readStdin() {
  try {
    const raw = readFileSync(0, "utf8");
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// Each Kiro session (a sub-agent is its own session) keeps its state in .state/sessions/<id>/, so a
// sub-agent's session start, or a second session in parallel, never resets another one's start time
// or test log. Events with no session id use .state/ itself.
let SESSION = "";
const sessionIdOf = (ev) => String(ev.session_id ?? ev.sessionId ?? "").replace(/[^\w.-]/g, "").replace(/^\.+/, "").slice(0, 100);
const SESSIONS = join(STATE, "sessions");

const state = {
  path: (name) => {
    mkdirSync(STATE, { recursive: true });
    if (!existsSync(join(STATE, ".gitignore"))) writeFileSync(join(STATE, ".gitignore"), "*\n");
    const dir = SESSION ? join(SESSIONS, SESSION) : STATE;
    mkdirSync(dir, { recursive: true });
    return join(dir, name);
  },
  read(name, fallback) {
    try {
      return JSON.parse(readFileSync(this.path(name), "utf8"));
    } catch {
      return fallback;
    }
  },
  write(name, value) {
    writeFileSync(this.path(name), typeof value === "string" ? value : JSON.stringify(value, null, 2));
  },
};

function sh(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, { cwd: opts.cwd ?? ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: opts.timeout ?? 20_000, maxBuffer: 16 << 20 });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}` || String(e.message) };
  }
}

const git = (...args) => sh("git", args).out ?? "";
const rel = (p) => (p ? relative(ROOT, resolve(ROOT, p)).split(sep).join("/") : "");
const tail = (text, n = 25) => text.trim().split("\n").slice(-n).join("\n");

/** Every string inside a value (tool inputs differ by tool). */
function strings(v, out = []) {
  if (typeof v === "string") out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => strings(x, out));
  return out;
}

function toolInput(ev) {
  return ev.tool_input ?? ev.toolInput ?? ev.input ?? {};
}

function eventPath(ev, argv) {
  const ti = toolInput(ev);
  return argv[0] || ev.file_path || ev.filePath || ev.path || ti.path || ti.file_path || ti.targetFile || ti.filePath || "";
}

/** Lines this file adds over HEAD (all lines for a new file). */
function addedLines(file) {
  const abs = join(ROOT, file);
  if (!existsSync(abs)) return [];
  const tracked = sh("git", ["ls-files", "--error-unmatch", file]).ok;
  if (!tracked) return readFileSync(abs, "utf8").split("\n");
  return git("diff", "-U0", "HEAD", "--", file)
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1));
}

/** Files git sees as changed or new, with their mtimes. */
function dirtyFiles() {
  const out = [];
  for (const line of git("status", "--porcelain", "-uall").split("\n")) {
    if (!line.trim()) continue;
    let f = line.slice(3);
    if (f.includes(" -> ")) f = f.split(" -> ")[1];
    f = f.replace(/^"|"$/g, "");
    const abs = join(ROOT, f);
    out.push({ file: f, mtime: existsSync(abs) ? statSync(abs).mtimeMs : Date.now(), gone: !existsSync(abs) });
  }
  return out;
}

/** Files changed since a time (this session, this task). */
const changedSince = (t) => dirtyFiles().filter((d) => d.mtime >= t && !d.file.startsWith(".kiro/hooks/.state"));

const PROJECTS = [
  { id: "tools/dev-mcp", dir: "tools/dev-mcp", kind: "node" },
  { id: "web", dir: "web", kind: "node" },
  { id: "server", dir: "server", kind: "node" },
  { id: "infra", dir: "infra", kind: "node" },
  { id: "backend", dir: "backend", kind: "python" },
  { id: "apps/macos", dir: "apps/macos", kind: "swift" },
];
const projectOf = (file) => PROJECTS.find((p) => file === p.dir || file.startsWith(`${p.dir}/`));

function block(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(2);
}
function fail(msg) {
  process.stderr.write(`${msg}\n`);
  process.exit(1);
}
function say(msg) {
  if (msg) process.stdout.write(`${msg}\n`);
  process.exit(0);
}

// ---------- guards (PreToolUse) ----------------------------------------------------------------

const GENERATED = [/(^|\/)Polly\.xcodeproj(\/|$)/, /^web\/dist(\/|$)/, /(^|\/)models-opt(\/|$)/, /(^|\/)cdk\.out(\/|$)/, /^infra\/\.build(\/|$)/];
const SECRET_FILE = (p) => {
  const b = basename(p);
  if (/\.example$/.test(b)) return false;
  return b === ".env" || /^\.env\./.test(b) || b === ".dev.vars" || /(^|\/)Polly\/settings\.json$/.test(p);
};
const KEY_PATTERNS = [
  [/AIza[0-9A-Za-z_\-]{35}/, "a Google / Gemini API key (AIza...)"],
  [/\bsk-(?:ant-|or-|proj-)?[A-Za-z0-9_\-]{24,}/, "an OpenAI / Anthropic / OpenRouter key (sk-...)"],
  [/LIVEKIT_API_SECRET\s*[=:]\s*["']?[A-Za-z0-9]{20,}/, "a LiveKit API secret"],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, "a private key"],
];
const TWILIO_SID = /\bAC[0-9a-f]{32}\b/;
const HEX32 = /\b[0-9a-f]{32}\b/g;

function keyIn(text) {
  for (const [re, what] of KEY_PATTERNS) if (re.test(text)) return what;
  const sid = text.match(TWILIO_SID);
  if (sid) {
    const others = (text.match(HEX32) ?? []).filter((h) => !sid[0].endsWith(h));
    if (others.length) return "a Twilio account SID with an auth token";
  }
  return null;
}

function guardWrite(ev, argv) {
  const ti = toolInput(ev);
  const path = rel(eventPath(ev, argv));
  if (path && GENERATED.some((re) => re.test(path))) {
    block(`Blocked: ${path} is generated. Polly.xcodeproj comes from apps/macos/project.yml (make project); web/dist from make web-build; models-opt from pnpm assets; cdk.out from cdk synth. Edit the source instead.`);
  }
  if (path && SECRET_FILE(path)) {
    block(`Blocked: ${path} holds secrets and is the owner's to edit. Put the variable name in the matching .example file instead, and ask the owner to fill in the value.`);
  }
  const content = strings(ti).filter((s) => s !== ti.path).join("\n");
  const key = keyIn(content);
  if (key && !/(^|\/)(test|tests|fixtures?)\//.test(path)) {
    block(`Blocked: this write to ${path || "a file"} contains what looks like ${key}. Keys go in settings.json (tablet), backend/.env, server/.dev.vars or Parameter Store, never in the repo. Use a placeholder or an env var name.`);
  }
  process.exit(0);
}

function guardShell(ev) {
  const cmd = strings(toolInput(ev)).join("\n");
  // infra/package.json has deploy and destroy scripts: catch them however the folder is named
  // (pnpm --dir infra deploy, pnpm -C infra run destroy, npm --prefix infra run deploy,
  // cd infra && pnpm destroy), as well as cdk itself and make server-deploy.
  const infraScript = /\binfra\b/.test(cmd) && /\b(pnpm|npm|yarn)\b[^\n;&|]*\s(run\s+)?(deploy|destroy)(\s|$|[;&|])/.test(cmd);
  if (infraScript || /\bcdk\s+(deploy|destroy)\b|\bmake\s+server-deploy\b/.test(cmd)) {
    block("Blocked: deploying or destroying the AWS stack changes the live site every shared office uses and costs money. Ask the owner; they run make server-deploy (or STAGE=test) themselves.");
  }
  if (/\baws\s+[\w-]+\s+[\w-]*(delete|remove|terminate|rm)\b|\baws\s+s3\s+(rm|rb)\b/.test(cmd)) {
    block("Blocked: a destructive AWS CLI call. Read-only aws commands are fine; ask the owner to run deletes.");
  }
  if (/\b(pkill|killall)\b[^\n;&|]*\bPolly\b/.test(cmd) && !/polly-backend|dev\.ts|vite/.test(cmd)) {
    block("Blocked: killing the Polly app that way can leave its backend and agents running. Quit it with `osascript -e 'quit app \"Polly\"'`, or use `make run`, which quits the old app first.");
  }
  if (/(^|[\s;&|/])blender(\s|$)/.test(cmd) && !/--disable-autoexec/.test(cmd)) {
    block("Blocked: run Blender as `blender -b --factory-startup --disable-autoexec ...` so a downloaded .blend cannot run its own scripts (#3d-assets).");
  }
  if (/(>>?|tee\s+(-a\s+)?)\s*\S*(\.env|\.dev\.vars)(\s|$)/.test(cmd) && !/\.example/.test(cmd)) {
    block("Blocked: writing to .env or .dev.vars from the shell. Those files are the owner's.");
  }
  process.exit(0);
}

// ---------- checks on save (PostFileSave) ------------------------------------------------------

const TOKEN_FILES = ["apps/macos/Polly/App/Brand.swift", "web/src/shared/base.css", "web/src/shared/brand.ts", "web/src/office/ui/puffy.css"];

function brandHexes() {
  const src = readFileSync(join(ROOT, "web/src/shared/brand.ts"), "utf8");
  const map = {};
  for (const m of src.matchAll(/^\s*(\w+):\s*"#([0-9a-fA-F]{6})"/gm)) map[m[1]] = m[2].toLowerCase();
  return map;
}

function isPink(hex) {
  const r = parseInt(hex.slice(0, 2), 16) / 255, g = parseInt(hex.slice(2, 4), 16) / 255, b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 0.12) return false;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return s > 0.35 && l > 0.3 && l < 0.92 && h >= 295 && h <= 350;
}

function designRules(file, lines, problems) {
  if (!/^(web\/src|apps\/macos\/Polly)\//.test(file) || TOKEN_FILES.includes(file)) return;
  if (!/\.(css|ts|tsx|swift|html)$/.test(file)) return;
  const brand = Object.entries(brandHexes()).filter(([k]) => k !== "white" && k !== "notch");
  lines.forEach((line) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    for (const m of line.matchAll(/(?:#|0x)([0-9a-fA-F]{6})\b/g)) {
      const hex = m[1].toLowerCase();
      const name = brand.find(([, v]) => v === hex)?.[0];
      if (name) problems.push(`brand colour ${m[0]} hard-coded; use ${file.endsWith(".swift") ? `Brand.${name}` : file.endsWith(".css") ? `var(--polly-${name})` : `brand.${name}`} (tech hard rule 2)`);
      else if (isPink(hex)) problems.push(`${m[0]} reads as pink; Polly has no pink anywhere (#design)`);
    }
    if (/\bpink\b/i.test(line) && !/no pink/i.test(line)) problems.push(`"pink" in: ${line.trim().slice(0, 80)}`);
    if (/(status|live|online|pulse|presence)[-_]?dot|\.pf-dot\b|className=["'`][^"'`]*\bdot\b/i.test(line)) problems.push(`a status dot: ${line.trim().slice(0, 80)} (no status or pulsing dots; state is a word)`);
    if (/@keyframes\s+[\w-]*(pulse|blink|ping|throb)|animation(-name)?\s*:[^;]*\b[\w-]*(pulse|blink|ping|throb)\b/i.test(line)) problems.push(`a pulse/blink animation: ${line.trim().slice(0, 80)} (nothing pulses, #design)`);
  });
}

function brandSync(file, problems) {
  if (!TOKEN_FILES.slice(0, 3).includes(file)) return;
  const ts = brandHexes();
  const css = {}, swift = {};
  for (const m of readFileSync(join(ROOT, TOKEN_FILES[1]), "utf8").matchAll(/--polly-([\w-]+):\s*#([0-9a-fA-F]{6})/g)) css[m[1]] = m[2].toLowerCase();
  for (const m of readFileSync(join(ROOT, TOKEN_FILES[0]), "utf8").matchAll(/static let (\w+)\s*=\s*Color\(hex:\s*0x([0-9a-fA-F]{6})/g)) swift[m[1]] ??= m[2].toLowerCase();
  for (const [name, hex] of Object.entries(ts)) {
    if (css[name] !== hex) problems.push(`brand.ts ${name} #${hex} but base.css --polly-${name} is ${css[name] ? `#${css[name]}` : "missing"}`);
    if (swift[name] !== hex) problems.push(`brand.ts ${name} #${hex} but Brand.swift ${name} is ${swift[name] ? `0x${swift[name].toUpperCase()}` : "missing"}`);
  }
}

function companionSwitch(file, problems) {
  if (!/^backend\/src\/polly_backend\/companion\/.*routes\.py$/.test(file) || basename(file) === "routes.py") return;
  const src = readFileSync(join(ROOT, file), "utf8");
  if (/APIRouter\(/.test(src) && !/APIRouter\([^)]*require_companion_on/s.test(src)) {
    problems.push(`${file}: its APIRouter has no Depends(require_companion_on). Every companion route and socket sits behind the off switch (companion hard rule 1).`);
  }
}

function speechBan(file, lines, problems) {
  if (!/^(web\/src|apps\/macos)\//.test(file)) return;
  if (lines.some((l) => /webkitSpeechRecognition|\bSpeechRecognition\s*\(|SFSpeechRecognizer/.test(l) && !/^\s*(\/\/|\*)/.test(l))) {
    problems.push(`${file}: speech recognition API. The Mac app has no NSSpeechRecognitionUsageDescription and TCC kills it; captions go through the host's backend (tech hard rule 7).`);
  }
}

function pureNet(file, lines, problems) {
  if (!/^web\/src\/shared\/net\//.test(file)) return;
  const src = readFileSync(join(ROOT, file), "utf8");
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
    if (/^(react|react-dom|three|@react-three\/|node:|@aws-sdk\/|aws-lambda|ws$|livekit|partysocket|fs$|path$)/.test(m[1])) problems.push(`${file} imports "${m[1]}"; shared/net must stay pure (no DOM, React, Three, Node or AWS)`);
  }
  lines.forEach((l) => {
    if (!/^\s*(\/\/|\*)/.test(l) && /\b(window|document|localStorage|sessionStorage|navigator|HTMLElement|requestAnimationFrame|process\.env)\b/.test(l)) problems.push(`${file}: uses a DOM or Node global: ${l.trim().slice(0, 80)}`);
  });
}

function harnessComplete(file, problems) {
  if (file !== "backend/src/polly_backend/harnesses.py") return;
  const src = readFileSync(join(ROOT, file), "utf8");
  const brain = readFileSync(join(ROOT, "backend/src/polly_backend/companion/brain.py"), "utf8");
  const modes = brain.match(/PERMISSION_MODES[^{]*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  for (const m of src.matchAll(/Harness\(\s*id="([^"]+)"/g)) {
    const id = m[1];
    if (id === "practice") continue;
    const logo = ["svg", "png", "webp"].some((x) => existsSync(join(ROOT, `web/public/logos/harness/${id}.${x}`)));
    if (!logo) problems.push(`harness "${id}" has no logo in web/public/logos/harness/${id}.svg (and its CREDITS / HarnessLogo entry)`);
    if (!new RegExp(`"${id}"\\s*:`).test(modes)) problems.push(`harness "${id}" has no row in PERMISSION_MODES (companion/brain.py): the brain needs its ask-first or read-only mode`);
  }
}

function keyClash(file, lines) {
  if (!/^web\/src\/.*\.tsx?$/.test(file)) return [];
  const keys = new Set();
  for (const l of lines) for (const m of l.matchAll(/(?:onShortcut\(\s*|code\s*===?\s*)["'`]((?:Key|Digit)[A-Z0-9])["'`]/g)) keys.add(m[1]);
  const notes = [];
  for (const k of keys) {
    const hits = sh("git", ["grep", "-l", "-E", `(onShortcut\\(\\s*|code\\s*===?\\s*)["'\`]${k}["'\`]`, "--", "web/src"]).out?.split("\n").filter((f) => f && f !== file) ?? [];
    if (hits.length) notes.push(`${k} is also taken in ${hits.slice(0, 4).join(", ")}. Check they never fire at the same time (structure: search onShortcut( before taking a key).`);
  }
  return notes;
}

function checkRules(ev, argv) {
  const file = rel(eventPath(ev, argv));
  if (!file || !existsSync(join(ROOT, file))) process.exit(0);
  const lines = addedLines(file);
  const problems = [];
  designRules(file, lines, problems);
  brandSync(file, problems);
  companionSwitch(file, problems);
  speechBan(file, lines, problems);
  pureNet(file, lines, problems);
  harnessComplete(file, problems);
  const warnings = keyClash(file, lines);
  if (problems.length) fail(`Polly rules, ${file}:\n- ${[...new Set(problems)].join("\n- ")}${warnings.length ? `\nAlso (warning): ${warnings.join(" ")}` : ""}`);
  say(warnings.length ? `Key check (warning only), ${file}: ${warnings.join(" ")}` : "");
}

// ---------- ruff and related tests (PostFileSave) ----------------------------------------------

function vitestRelated(project, files) {
  const inProject = files.map((f) => relative(project.dir, f));
  return sh("pnpm", ["exec", "vitest", "related", "--run", "--passWithNoTests", ...inProject], { cwd: join(ROOT, project.dir), timeout: 170_000 });
}

function checkTests(ev, argv) {
  const file = rel(eventPath(ev, argv));
  if (!file || !existsSync(join(ROOT, file))) process.exit(0);
  const project = projectOf(file);
  if (!project) process.exit(0);
  if (project.kind === "python" && file.endsWith(".py")) {
    const r = sh("uv", ["run", "ruff", "check", relative("backend", file)], { cwd: join(ROOT, "backend"), timeout: 60_000 });
    if (!r.ok) fail(`ruff, ${file}:\n${tail(r.out)}`);
    say("");
  }
  if (project.kind === "node" && /\.(ts|tsx|mts)$/.test(file) && !file.endsWith(".d.ts")) {
    if (!existsSync(join(ROOT, project.dir, "node_modules"))) say(`(vitest skipped: ${project.dir}/node_modules is missing)`);
    const r = vitestRelated(project, [file]);
    logTests(`vitest related ${file}`, [project.id]);
    if (!r.ok) fail(`vitest related, ${file}:\n${tail(r.out, 40)}`);
    say("");
  }
  process.exit(0);
}

// ---------- new model (PostFileCreate) ---------------------------------------------------------

function checkModel(ev, argv) {
  const file = rel(eventPath(ev, argv));
  const m = file.match(/^web\/public\/models\/(.+\.glb)$/);
  if (!m) process.exit(0);
  const src = m[1];
  const problems = [];
  let dir = dirname(join(ROOT, file)), credits = null;
  while (dir.startsWith(join(ROOT, "web/public/models"))) {
    if (existsSync(join(dir, "CREDITS.md"))) { credits = join(dir, "CREDITS.md"); break; }
    dir = dirname(dir);
  }
  const name = basename(src, ".glb");
  if (!credits) problems.push(`no CREDITS.md in ${dirname(file)} or above: add one with the source, author and licence of ${basename(src)}`);
  else if (!readFileSync(credits, "utf8").includes(name)) problems.push(`${rel(credits)} does not mention ${name}: add its source, author and licence`);
  const manifest = readFileSync(join(ROOT, "web/scripts/assets/manifest.json"), "utf8");
  if (!manifest.includes(`"src":"${src}"`) && !manifest.includes(`"src": "${src}"`)) problems.push(`web/scripts/assets/manifest.json has no {"src":"${src}", ...} entry, so pnpm assets will not build it into models-opt`);
  if (problems.length) fail(`New model ${file}:\n- ${problems.join("\n- ")}\nSee #3d-assets for licences and the conversion recipe.`);
  process.exit(0);
}

// ---------- test log (PostToolUse shell) -------------------------------------------------------

function logTests(cmd, areas) {
  const log = state.read("tests.json", []);
  log.push({ at: Date.now(), cmd: cmd.slice(0, 200), areas });
  state.write("tests.json", log.slice(-100));
}

function afterShell(ev) {
  const ti = toolInput(ev);
  const cmd = strings(ti).join(" ");
  // pnpm test and pnpm --dir web test / pnpm -C server run typecheck alike.
  const pnpmCheck = /\bpnpm\b[^\n;&|]*?\s(run\s+)?(test|typecheck)(\s|$|[;&|])/;
  if (!pnpmCheck.test(cmd) && !/\b(pytest|vitest|make\s+test|xcodebuild\s+test|swift\s+test|ruff\s+check|tsc\b)/.test(cmd)) process.exit(0);
  const where = `${cmd} ${ti.cwd ?? ti.working_dir ?? ev.cwd ?? ""}`;
  const areas = PROJECTS.filter((p) => new RegExp(`(^|[\\s/=])${p.dir.replace("/", "\\/")}(\\b|/)`).test(where)).map((p) => p.id);
  if (!areas.length && /pytest|ruff/.test(cmd)) areas.push("backend");
  if (/xcodebuild|swift\s+test/.test(cmd)) areas.push("apps/macos");
  logTests(cmd, [...new Set(areas)]);
  process.exit(0);
}

// ---------- docs and specs that cover files ----------------------------------------------------

function coveringDocs(files) {
  const dirs = new Set();
  for (const f of files) {
    const parts = f.split("/");
    for (let i = parts.length - 1; i >= 2; i--) dirs.add(`${parts.slice(Math.max(0, i - 2), i).join("/")}/`);
    dirs.add(basename(f));
  }
  const needles = [...dirs].filter((d) => d.length > 6 && !/^(src|web|backend|polly_backend)\/$/.test(d));
  const steering = [], specs = [];
  const steeringDir = join(ROOT, ".kiro/steering");
  for (const doc of readdirSync(steeringDir).filter((d) => d.endsWith(".md"))) {
    const text = readFileSync(join(steeringDir, doc), "utf8");
    if (needles.some((n) => text.includes(n))) steering.push(`.kiro/steering/${doc}`);
  }
  const specDir = join(ROOT, ".kiro/specs");
  for (const s of readdirSync(specDir)) {
    const design = join(specDir, s, "design.md"), tasks = join(specDir, s, "tasks.md");
    if (!existsSync(design)) continue;
    const open = existsSync(tasks) && /^\s*- \[ \]/m.test(readFileSync(tasks, "utf8"));
    if (!open) continue;
    const text = readFileSync(design, "utf8");
    const hits = needles.filter((n) => text.includes(n)).length;
    if (hits) specs.push({ s, hits });
  }
  specs.sort((a, b) => b.hits - a.hits);
  return { steering, specs: specs.slice(0, 6).map((x) => `.kiro/specs/${x.s}`) };
}

// ---------- session start: the morning brief ---------------------------------------------------

function fakeFlags() {
  const on = new Set(Object.keys(process.env).filter((k) => /^POLLY_\w*(FAKE|PRACTICE_HARNESS)$/.test(k) && process.env[k] === "1"));
  const envFile = join(ROOT, "backend/.env");
  if (existsSync(envFile)) {
    // Only the stand-in switches are read; no other line of the file is looked at or kept.
    for (const line of readFileSync(envFile, "utf8").split("\n")) {
      const m = line.match(/^\s*(POLLY_\w*(?:FAKE|PRACTICE_HARNESS))\s*=\s*["']?(1|true)["']?\s*$/i);
      if (m) on.add(`${m[1]} (backend/.env)`);
    }
  }
  return [...on];
}

function listener(port) {
  const r = sh("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"]);
  if (!r.ok || !r.out.trim()) return null;
  const pid = r.out.match(/^p(\d+)/m)?.[1];
  const name = r.out.match(/^c(.+)$/m)?.[1];
  const age = pid ? sh("ps", ["-o", "etime=", "-p", pid]).out?.trim() : "";
  return `${name ?? "?"} pid ${pid ?? "?"}, up ${age || "?"}`;
}

/** Drops session state folders untouched for a week. */
function pruneSessions() {
  if (!existsSync(SESSIONS)) return;
  const cutoff = Date.now() - 7 * 24 * 3_600_000;
  for (const id of readdirSync(SESSIONS)) {
    const dir = join(SESSIONS, id);
    if (id !== SESSION && statSync(dir).mtimeMs < cutoff) rmSync(dir, { recursive: true, force: true });
  }
}

function sessionStart() {
  const now = Date.now();
  pruneSessions();
  state.write("session.json", { start: now, lastStopFingerprint: "" });
  state.write("tests.json", []);
  const branch = git("branch", "--show-current").trim() || "(detached)";
  const head = git("log", "-1", "--format=%h %cr").trim();
  const dirty = dirtyFiles();
  const byArea = {};
  for (const d of dirty) {
    const a = projectOf(d.file)?.id ?? d.file.split("/").slice(0, d.file.startsWith(".kiro") ? 2 : 1).join("/");
    byArea[a] = (byArea[a] ?? 0) + 1;
  }
  const ports = [
    [8765, "backend (make backend-dev)"],
    [5173, "Vite web dev"],
    [8787, "multiplayer server (pnpm dev)"],
  ]
    .map(([p, what]) => [p, what, listener(p)])
    .filter(([, , l]) => l);
  const fakes = fakeFlags();
  const out = [
    "Polly session brief (from .kiro/hooks):",
    `- Branch ${branch}, HEAD ${head}.`,
    dirty.length ? `- Unsaved work: ${dirty.length} files. ${Object.entries(byArea).map(([a, n]) => `${a} ${n}`).join(", ")}. Some may be another session's; do not commit or revert files you did not change.` : "- Working tree clean.",
    ports.length ? `- Already running: ${ports.map(([p, w, l]) => `${p} ${w}: ${l}`).join("; ")}. A backend on 8765 from an earlier day may be stale; reuse it or ask before killing it.` : "- Nothing is listening on 8765, 5173 or 8787.",
    fakes.length ? `- Stand-ins on: ${fakes.join(", ")}.` : "- No stand-in (fake) switches are set in this shell or backend/.env. Real keys may be used; set POLLY_*_FAKE=1 for tests.",
    "- Manual docs: #3d-*, #livekit-voice, #daytona-sandboxes, #dev-mcp. Specs: .kiro/specs/README.md.",
  ];
  say(out.join("\n"));
}

// ---------- prompts (UserPromptSubmit) ---------------------------------------------------------

function promptSubmit(ev) {
  const text = process.env.USER_PROMPT ?? ev.prompt ?? ev.user_prompt ?? "";
  const prompts = state.read("prompts.json", []);
  prompts.push({ at: Date.now(), text: String(text).replace(/\s+/g, " ").slice(0, 300) });
  state.write("prompts.json", prompts.slice(-5));
  process.exit(0);
}

// ---------- stop: the finish check -------------------------------------------------------------

function typecheck(project, files) {
  if (project.kind === "node") {
    if (!existsSync(join(ROOT, project.dir, "node_modules"))) return { ok: true, note: `${project.dir}: node_modules missing, typecheck skipped` };
    const r = sh("pnpm", ["typecheck"], { cwd: join(ROOT, project.dir), timeout: 240_000 });
    return r.ok ? { ok: true } : { ok: false, out: `${project.dir} typecheck:\n${tail(r.out, 30)}` };
  }
  if (project.kind === "python") {
    const py = files.filter((f) => f.endsWith(".py") && existsSync(join(ROOT, f))).map((f) => relative("backend", f));
    if (!py.length) return { ok: true };
    const r = sh("uv", ["run", "ruff", "check", ...py], { cwd: join(ROOT, "backend"), timeout: 60_000 });
    return r.ok ? { ok: true } : { ok: false, out: `backend ruff:\n${tail(r.out, 30)}` };
  }
  return { ok: true, note: "apps/macos changed: not built here; run make build before saying it compiles" };
}

function finishCheck() {
  const session = state.read("session.json", { start: Date.now() - 3_600_000, lastStopFingerprint: "" });
  const changed = changedSince(session.start).filter((d) => !d.gone);
  if (!changed.length) process.exit(0);
  const fingerprint = changed.map((d) => `${d.file}@${Math.round(d.mtime)}`).sort().join("|");
  if (fingerprint === session.lastStopFingerprint) process.exit(0);
  state.write("session.json", { ...session, lastStopFingerprint: fingerprint });

  const files = changed.map((d) => d.file);
  const projects = [...new Set(files.map((f) => projectOf(f)).filter(Boolean))];
  const errors = [], notes = [];
  for (const p of projects) {
    const r = typecheck(p, files.filter((f) => projectOf(f) === p));
    if (!r.ok) errors.push(r.out);
    if (r.note) notes.push(r.note);
  }
  const tests = state.read("tests.json", []);
  const untested = projects.filter((p) => {
    const last = Math.max(...changed.filter((d) => projectOf(d.file) === p).map((d) => d.mtime));
    return !tests.some((t) => t.at >= last && t.areas.includes(p.id));
  });
  const docs = coveringDocs(files.filter((f) => !f.startsWith(".kiro/")));
  const lines = [`Finish check: ${files.length} files changed this session (${projects.map((p) => p.id).join(", ") || "docs only"}).`];
  if (untested.length) lines.push(`- No test run after the last change in: ${untested.map((p) => p.id).join(", ")}. Say so plainly in your report; do not call it tested.`);
  if (docs.steering.length) lines.push(`- Steering that covers these files: ${docs.steering.join(", ")}. Update them if behaviour, paths or rules changed.`);
  if (docs.specs.length) lines.push(`- Open specs that cover them: ${docs.specs.join(", ")}. Tick tasks you finished; fix the design if the build differs.`);
  notes.forEach((n) => lines.push(`- ${n}`));
  if (errors.length) fail(`${lines.join("\n")}\n\nTypecheck failed:\n${errors.join("\n\n")}`);
  say(lines.join("\n"));
}

// ---------- spec tasks (PreTaskExec / PostTaskExec) --------------------------------------------

function taskInfo(ev) {
  const all = strings(ev).join("\n");
  const spec = ev.spec ?? ev.spec_name ?? ev.specName ?? all.match(/\.kiro\/specs\/([\w.-]+)/)?.[1] ?? null;
  const title = String(ev.task ?? ev.task_title ?? ev.taskTitle ?? ev.title ?? ev.task_id ?? ev.taskId ?? "");
  return { spec, title, all };
}

function findTask(spec, title, all) {
  const tasksFile = join(ROOT, ".kiro/specs", spec, "tasks.md");
  if (!existsSync(tasksFile)) return null;
  const lines = readFileSync(tasksFile, "utf8").split("\n");
  const id = (title.match(/^\s*(\d+(?:\.\d+)*)/) ?? all.match(/\btask\s*(\d+(?:\.\d+)*)/i))?.[1];
  let at = lines.findIndex((l) => /^\s*- \[[ x~-]\]/.test(l) && ((id && new RegExp(`\\]\\s*${id.replace(/\./g, "\\.")}[.\\s]`).test(l)) || (title.length > 8 && l.includes(title.slice(0, 40)))));
  if (at < 0) return null;
  const indent = lines[at].match(/^\s*/)[0].length;
  const block = [lines[at]];
  for (let i = at + 1; i < lines.length && !(lines[i].trim().startsWith("- [") && lines[i].match(/^\s*/)[0].length <= indent); i++) block.push(lines[i]);
  const reqs = [...block.join("\n").matchAll(/_?Requirements?:\s*([^_\n]+)_?/gi)].map((m) => m[1].trim());
  return { line: lines[at].trim(), reqs };
}

function preTask(ev) {
  const { spec, title, all } = taskInfo(ev);
  state.write("task.json", { at: Date.now(), spec, title });
  if (!spec) say("Spec task starting. Read its requirements.md and design.md first, and the steering docs they name.");
  const t = findTask(spec, title, all);
  const docs = readdirSync(join(ROOT, ".kiro/steering")).filter((d) => d.endsWith(".md") && readFileSync(join(ROOT, ".kiro/steering", d), "utf8").includes(spec));
  say([
    `Spec task, ${spec}: ${t?.line ?? (title || "(task not matched in tasks.md)")}`,
    t?.reqs.length ? `- Requirements: ${t.reqs.join("; ")}. Read those in .kiro/specs/${spec}/requirements.md.` : `- Read .kiro/specs/${spec}/requirements.md for this task's requirements.`,
    `- Design: .kiro/specs/${spec}/design.md.${docs.length ? ` Steering that names it: ${docs.map((d) => `#${d.replace(/\.md$/, "")}`).join(", ")}.` : ""}`,
  ].join("\n"));
}

const THREE_D = /^(web\/src\/office\/(world|interior|characters|heli|departments\/(world|interior))\/|web\/public\/(models|lightmaps|textures)\/|web\/scripts\/(bake|ao|agents|characters)\/)/;

function postTask() {
  const task = state.read("task.json", { at: Date.now() - 1_800_000, spec: null });
  const changed = changedSince(task.at).filter((d) => !d.gone).map((d) => d.file);
  const lines = [`Spec task done${task.spec ? ` (${task.spec})` : ""}: ${changed.length} files changed.`];
  const failures = [];
  const byProject = new Map();
  for (const f of changed) {
    const p = projectOf(f);
    if (p) byProject.set(p, [...(byProject.get(p) ?? []), f]);
  }
  for (const [p, files] of byProject) {
    if (p.kind === "node") {
      const ts = files.filter((f) => /\.(ts|tsx|mts)$/.test(f) && !f.endsWith(".d.ts"));
      if (!ts.length || !existsSync(join(ROOT, p.dir, "node_modules"))) continue;
      const r = vitestRelated(p, ts);
      logTests(`vitest related (task) ${p.dir}`, [p.id]);
      if (r.ok) lines.push(`- ${p.dir}: related vitest tests passed.`);
      else failures.push(`${p.dir} vitest related:\n${tail(r.out, 30)}`);
    } else if (p.kind === "python") {
      const stems = files.filter((f) => f.includes("/polly_backend/")).map((f) => f.split("/polly_backend/")[1].split("/")[0].replace(/\.py$/, ""));
      const tests = [...new Set(stems)].flatMap((s) => readdirSync(join(ROOT, "backend/tests")).filter((t) => t.startsWith(`test_${s}`)).map((t) => `tests/${t}`));
      if (!tests.length) { lines.push("- backend: no matching tests/test_<area>*.py; run the right pytest files by hand."); continue; }
      const r = sh("uv", ["run", "pytest", "-q", "-x", ...tests], { cwd: join(ROOT, "backend"), timeout: 240_000 });
      logTests(`pytest (task) ${tests.join(" ")}`, ["backend"]);
      if (r.ok) lines.push(`- backend: ${tests.length} pytest files passed.`);
      else failures.push(`backend pytest:\n${tail(r.out, 30)}`);
    } else if (p.kind === "swift") lines.push("- apps/macos changed: run make build (and the PollyTests) before saying it works.");
  }
  if (task.spec) lines.push(`- Tick this task in .kiro/specs/${task.spec}/tasks.md in the same change, and fix design.md if what you built differs.`);
  if (changed.some((f) => THREE_D.test(f))) lines.push("- 3D files changed: check the look and the budget with polly-dev (#dev-mcp, #3d-verification): screenshot the area, read draw calls and triangles against #3d-performance, and say the numbers.");
  if (failures.length) fail(`${lines.join("\n")}\n\nTests failed:\n${failures.join("\n\n")}`);
  say(lines.join("\n"));
}

// ---------- compaction memory ------------------------------------------------------------------

function preCompact() {
  const session = state.read("session.json", { start: Date.now() - 3_600_000 });
  const prompts = state.read("prompts.json", []);
  const task = state.read("task.json", null);
  const tests = state.read("tests.json", []).slice(-5);
  const files = changedSince(session.start).map((d) => d.file);
  const note = [
    "Keep in the summary (Polly compaction memory):",
    `- Branch ${git("branch", "--show-current").trim()}. Files changed this session (${files.length}): ${files.slice(0, 25).join(", ")}${files.length > 25 ? ", ..." : ""}.`,
    prompts.length ? `- The owner's last asks, oldest first: ${prompts.map((p) => `"${p.text.slice(0, 160)}"`).join(" | ")}` : "",
    task?.spec ? `- Current spec task: ${task.spec} ${task.title}.` : "",
    tests.length ? `- Last checks run: ${tests.map((t) => t.cmd.slice(0, 80)).join("; ")}.` : "- No tests run this session yet.",
  ].filter(Boolean).join("\n");
  state.write("compaction.md", note);
  say(note);
}

function postCompact() {
  if (!existsSync(join(STATE, "compaction.md"))) process.exit(0);
  say(`Restored after compaction:\n${readFileSync(join(STATE, "compaction.md"), "utf8")}`);
}

// ---------- Polly says done --------------------------------------------------------------------

function pollyDone() {
  const prompts = state.read("prompts.json", []);
  const last = prompts.at(-1);
  if (!last || Date.now() - last.at < 120_000 || process.platform !== "darwin") process.exit(0);
  const mins = Math.round((Date.now() - last.at) / 60_000);
  const ask = last.text.slice(0, 80).replace(/["\\]/g, "'");
  const child = spawn("sh", ["-c", `osascript -e 'display notification "${ask.replace(/'/g, "")}" with title "Polly: done" subtitle "Finished after ${mins} min"' ; afplay /System/Library/Sounds/Glass.aiff`], { detached: true, stdio: "ignore" });
  child.unref();
  process.exit(0);
}

// ---------- agent guards (.kiro/agents) --------------------------------------------------------

// Downloads land in a scratch inbox outside the repo (polly-assets agent). Nothing in it runs.
const INBOX = /(^|[\s"'=:])(~|\$HOME|\/[^\s"']*)?\/?\.cache\/polly-assets\/inbox\b|polly-assets\/inbox\//;

function guardDownloads(ev) {
  const cmd = strings(toolInput(ev)).join("\n");
  if (!INBOX.test(cmd)) process.exit(0);
  const runs = [
    // An interpreter whose script (first non-flag argument) is in the inbox. Our own scripts may
    // take inbox files as arguments.
    /(^|[\s;&|(])(bash|sh|zsh|source|\.|python3?|node|deno|bun|ruby|perl|osascript|open)\s+(-\S+\s+)*["']?[^\s"';&|]*polly-assets\/inbox/,
    /\bchmod\s+[^\n;&|]*\+x[^\n;&|]*polly-assets\/inbox/,
    /(^|[\s;&|])\.?\/?[^\s;&|]*polly-assets\/inbox\/[^\s;&|]+\.(sh|command|py|js|mjs|app|pkg|exe|bin)(\s|$)/,
    /\b(npm|pnpm|yarn|pip3?|uv)\s+(install|i|add|run)\b[^\n;&|]*polly-assets\/inbox/,
    /\bcd\s+[^\n;&|]*polly-assets\/inbox[^\n;&|]*(&&|;)\s*(npm|pnpm|yarn|pip3?|make|\.\/)/,
  ];
  if (runs.some((r) => r.test(cmd))) {
    block("Blocked: that runs something from the download inbox. Downloads are data: unpack, inspect and convert them with our own scripts (gltf_inspect, Blender with --disable-autoexec), never run what they ship.");
  }
  process.exit(0);
}

// polly-dev starts with every stand-in on. Turning one off means real accounts and real money.
function guardFakes(ev) {
  const off = toolInput(ev)?.fakes?.off ?? [];
  if (off.length && process.env.POLLY_DEV_ALLOW_REAL !== "1") {
    block(`Blocked: stack_up with fakes.off (${off.join(", ")}) uses real accounts. Keep the stand-ins on. If the owner wants a real run, they start the agent with POLLY_DEV_ALLOW_REAL=1.`);
  }
  process.exit(0);
}

// Stop hook for polly-world: 3D changes need a perf report taken after them.
const WORLD = /^web\/(src\/office\/(world|interior|characters|heli|perf|departments\/world)\/|src\/office\/OfficeScene\.tsx|public\/(models|lightmaps)\/)/;

function worldCheck() {
  const session = state.read("session.json", { start: Date.now() - 3_600_000 });
  const changed = changedSince(session.start).filter((d) => !d.gone && WORLD.test(d.file));
  if (!changed.length) process.exit(0);
  const last = Math.max(...changed.map((d) => d.mtime));
  const runs = join(ROOT, "tools/dev-mcp/.runs");
  let newest = 0;
  if (existsSync(runs)) {
    for (const run of readdirSync(runs)) {
      const perf = join(runs, run, "perf");
      if (!existsSync(perf)) continue;
      for (const f of readdirSync(perf)) newest = Math.max(newest, statSync(join(perf, f)).mtimeMs);
    }
  }
  if (newest >= last) process.exit(0);
  say(`World check: ${changed.length} 3D files changed (${changed.slice(0, 4).map((d) => d.file).join(", ")}${changed.length > 4 ? ", ..." : ""}) and no polly-dev perf report is newer than the last change. Run perf (and perf_compare against the baseline) and a contact sheet before calling it done, or say plainly that it is unmeasured.`);
}

// ---------- dispatch ---------------------------------------------------------------------------

const [cmd, ...argv] = process.argv.slice(2);
const ev = readStdin();
SESSION = sessionIdOf(ev);
const handlers = {
  "guard-write": () => guardWrite(ev, argv),
  "guard-shell": () => guardShell(ev),
  "check-rules": () => checkRules(ev, argv),
  "check-tests": () => checkTests(ev, argv),
  "check-model": () => checkModel(ev, argv),
  "after-shell": () => afterShell(ev),
  "session-start": () => sessionStart(),
  "prompt-submit": () => promptSubmit(ev),
  "finish-check": () => finishCheck(),
  "pre-task": () => preTask(ev),
  "post-task": () => postTask(),
  "pre-compact": () => preCompact(),
  "post-compact": () => postCompact(),
  "polly-done": () => pollyDone(),
  "guard-downloads": () => guardDownloads(ev),
  "guard-fakes": () => guardFakes(ev),
  "world-check": () => worldCheck(),
};
try {
  (handlers[cmd] ?? (() => fail(`polly-hooks: unknown command ${cmd}`)))();
} catch (e) {
  // A broken check must never block work: report it and let the event through.
  process.stderr.write(`polly-hooks ${cmd} failed: ${e?.message ?? e}\n`);
  process.exit(cmd?.startsWith("guard") ? 0 : 1);
}
