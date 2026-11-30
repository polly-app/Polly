// A small headless Chrome driver over the Chrome DevTools Protocol. No Playwright: Node 22's
// built-in WebSocket and fetch are enough. One Chrome per page, its own temp profile.
//
// GPU: on macOS Chrome is asked for ANGLE Metal; elsewhere the default GPU path. If WebGL comes
// up on SwiftShader (software), stills still work but perf numbers mean nothing, and the perf
// tools say so.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CANDIDATES = {
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
  linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"],
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ],
};

export function findChrome() {
  if (process.env.W3D_CHROME) return process.env.W3D_CHROME;
  const found = (CANDIDATES[process.platform] ?? []).find((p) => existsSync(p));
  if (!found) throw new Error("No Chrome found. Install Google Chrome, or set W3D_CHROME to a Chrome or Chromium binary.");
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Only local pages: these tools are for checking your own app, not browsing. */
export function assertLocal(url) {
  const u = new URL(url);
  if (u.protocol === "file:") return;
  if (!["http:", "https:"].includes(u.protocol)) throw new Error(`Only http(s) and file URLs: ${url}`);
  const h = u.hostname;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(h) || h.endsWith(".localhost");
  if (!local) throw new Error(`Only localhost pages (your dev server): ${u.hostname}`);
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) for (const l of this.listeners) l(msg);
    });
  }
  send(method, params = {}) {
    const id = this.next++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

class CrashedAtStart extends Error {
  constructor() {
    super("Chrome's page crashed at start (renderer sandbox unavailable here).");
  }
}

export class Page {
  /**
   * Opens `url`. Chrome's renderer sandbox is kept on. Where it cannot start (some CI boxes and
   * agent sandboxes) the first page crashes at once; then Chrome is started again without its
   * renderer sandbox (or always, with W3D_CHROME_NO_SANDBOX=1). Pages are limited to localhost.
   */
  static async open(url, opts = {}) {
    assertLocal(url);
    if (process.env.W3D_CHROME_NO_SANDBOX === "1") return Page.launch(url, opts, true);
    try {
      return await Page.launch(url, opts, false);
    } catch (e) {
      if (!(e instanceof CrashedAtStart)) throw e;
      return Page.launch(url, opts, true);
    }
  }

  static async launch(url, { width = 1280, height = 720, scale = 1, timeoutMs = 60_000 } = {}, noSandbox = false) {
    const profile = await mkdtemp(join(tmpdir(), "w3d-chrome-"));
    const gpu = process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-gpu", "--ignore-gpu-blocklist"];
    const proc = spawn(
      findChrome(),
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        `--window-size=${width},${height}`,
        `--force-device-scale-factor=${scale}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
        "--autoplay-policy=no-user-gesture-required",
        ...gpu,
        ...(noSandbox ? ["--no-sandbox"] : []),
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    let port = null;
    const start = Date.now();
    while (!port && Date.now() - start < 20_000) {
      try {
        port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0].trim();
      } catch {
        await sleep(100);
      }
    }
    if (!port) {
      proc.kill();
      throw new Error("Chrome did not start (no DevTools port in 20 s).");
    }
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = targets.find((t) => t.type === "page");
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const page = new Page(proc, profile, new Cdp(ws), { width, height, scale });
    page.sandbox = !noSandbox;
    let crashed = false;
    page.cdp.on((m) => {
      if (m.method === "Inspector.targetCrashed") crashed = true;
    });
    const enabled = await Promise.race([page.cdp.send("Page.enable").then(() => true), sleep(5000).then(() => false)]);
    if (!enabled || crashed) {
      await page.close();
      throw new CrashedAtStart();
    }
    await page.cdp.send("Runtime.enable");
    await page.cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
    page.cdp.on((m) => {
      if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) {
        page.console.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")}`.slice(0, 400));
      }
      if (m.method === "Runtime.exceptionThrown") page.console.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`.slice(0, 400));
      if (page.console.length > 100) page.console.shift();
    });
    await page.goto(url, timeoutMs);
    return page;
  }

  constructor(proc, profile, cdp, size) {
    this.proc = proc;
    this.profile = profile;
    this.cdp = cdp;
    this.size = size;
    this.console = [];
  }

  async goto(url, timeoutMs = 60_000) {
    assertLocal(url);
    const loaded = new Promise((resolve) => {
      const off = this.cdp.on((m) => {
        if (m.method === "Page.loadEventFired") {
          off();
          resolve();
        }
      });
    });
    await this.cdp.send("Page.navigate", { url });
    await Promise.race([loaded, sleep(timeoutMs)]);
  }

  /** Runs an expression in the page and returns its JSON value (promises are awaited). */
  async eval(expression, timeoutMs = 120_000) {
    const res = await Promise.race([
      this.cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }),
      sleep(timeoutMs).then(() => {
        throw new Error(`Page did not answer in ${Math.round(timeoutMs / 1000)} s.`);
      }),
    ]);
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    return res.result.value;
  }

  async waitFor(expression, timeoutMs = 60_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        if (await this.eval(`!!(${expression})`, 5000)) return true;
      } catch {
        // page still loading
      }
      await sleep(200);
    }
    return false;
  }

  async screenshot() {
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "png" });
    return Buffer.from(data, "base64");
  }

  /** The WebGL renderer string, to tell a real GPU from SwiftShader. */
  async gpu() {
    return this.eval(`(() => { const c = document.createElement("canvas"); const g = c.getContext("webgl2") || c.getContext("webgl"); if (!g) return "none"; const e = g.getExtension("WEBGL_debug_renderer_info"); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); })()`);
  }

  async close() {
    try {
      await this.cdp.send("Browser.close");
    } catch {
      // already gone
    }
    this.proc.kill();
    await sleep(200);
    await rm(this.profile, { recursive: true, force: true });
  }
}

export const isSoftware = (renderer) => /swiftshader|llvmpipe|software/i.test(String(renderer));
