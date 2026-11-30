// Headless Chrome pages on the office (design "Chrome" > "Probe findings").
//
// One installed Chrome (`channel: "chrome"`, new headless) per page: the fake camera and mic are
// launch flags, so a page with its own card and tone needs its own Chrome process. GPU: ANGLE
// Metal; when the first launch's WebGL renderer does not name Metal, every page uses SwiftShader
// instead and is marked `gpu: "swiftshader"` (perf and benchmark refuse to run on it).
//
// WebKit (`engine: "webkit"`): Playwright's own WebKit build, the nearest headless stand-in for
// the Mac app's WKWebView. playwright-core only drives an installed build and polly-dev never
// downloads one at tool time, so a missing build fails with the one command that installs it.
// The fake camera and mic are Chrome flags: a WebKit page has none of ours. Its GPU path comes from
// the same WebGL renderer probe: "metal" when the renderer names Apple or Metal, else the software
// path (marked "swiftshader" so perf and benchmark refuse it the same way).
//
// Other groups (look, perf) reach pages through `pagesOf(ctx)`.

import { existsSync } from "node:fs";
import type { Browser, BrowserContext, ConsoleMessage, Page } from "playwright-core";
import { chromium, webkit } from "playwright-core";
import type { DevContext, LogLevel } from "../context.ts";
import { DevError, errorWords } from "../run.ts";
import { writePageMedia } from "./media.ts";

export type Gpu = "metal" | "swiftshader";
export type Engine = "chrome" | "webkit";
export const ENGINES = ["chrome", "webkit"] as const;

/** The command that installs Playwright's WebKit for this package (run in tools/dev-mcp). */
export const WEBKIT_INSTALL = "pnpm exec playwright-core install webkit";

/** WebKit's GPU path from its WebGL renderer: Apple's GPU drivers are Metal on macOS. */
export const webkitGpu = (renderer: string): Gpu => (/apple|metal/i.test(renderer) ? "metal" : "swiftshader");

export const METAL_FLAGS = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
export const SWIFTSHADER_FLAGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

export function chromeArgs(gpu: Gpu, media: { wav: string; y4m: string }): string[] {
  return [
    ...(gpu === "metal" ? METAL_FLAGS : SWIFTSHADER_FLAGS),
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--disable-features=AudioServiceOutOfProcess",
    `--use-file-for-fake-audio-capture=${media.wav}`,
    `--use-file-for-fake-video-capture=${media.y4m}`,
    "--autoplay-policy=no-user-gesture-required",
  ];
}

export type PageEntry = {
  id: string;
  name: string;
  page: Page;
  browser: Browser;
  context: BrowserContext;
  /** Which browser: Chrome (the default, with fake media) or Playwright's WebKit. */
  engine: Engine;
  gpu: Gpu;
  renderer: string;
  size: { width: number; height: number; scale: number };
  openedAt: number;
  shots: number;
};

const CONSOLE_LEVEL: Record<string, LogLevel> = { error: "error", warning: "warn", debug: "debug", trace: "debug" };

async function rendererOf(browser: Browser): Promise<string> {
  const p = await browser.newPage();
  try {
    return await p.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
      if (!gl) return "no WebGL";
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    });
  } finally {
    await p.close();
  }
}

export class Pages {
  private pages = new Map<string, PageEntry>();
  private next = 1;
  /** Decided by the first launch (Metal when its renderer says so), then kept. */
  private gpu: Gpu | null = null;

  constructor(private ctx: DevContext) {
    ctx.onShutdown(() => this.closeAll());
  }

  /** A page by id, else the most recently opened one. */
  get(id?: string): PageEntry {
    if (id) {
      const p = this.pages.get(id);
      if (!p) throw new DevError(`No page "${id}". Open pages: ${[...this.pages.keys()].join(", ") || "none (call page_open)"}.`);
      return p;
    }
    const last = [...this.pages.values()].at(-1);
    if (!last) throw new DevError("No page is open. Call page_open first.");
    return last;
  }

  list(): PageEntry[] {
    return [...this.pages.values()];
  }

  /** Launches this page's browser (Chrome with its own fake media, or WebKit), and a context of the given size. */
  async launch(opts: { name?: string; width: number; height: number; scale: number; engine?: Engine }): Promise<PageEntry> {
    const engine = opts.engine ?? "chrome";
    // Checked before taking an id, so a missing WebKit leaves no gap in the page ids.
    if (engine === "webkit") requireWebkit();
    const n = this.next++;
    const id = `p${n}`;
    const name = opts.name?.trim() || id;
    let browser: Browser;
    let gpu: Gpu;
    let renderer: string;
    if (engine === "webkit") {
      browser = await this.startWebkit();
      renderer = await rendererOf(browser);
      gpu = webkitGpu(renderer);
      if (gpu !== "metal") this.ctx.log.add("polly-dev", `WebKit's renderer is "${renderer}", not Apple/Metal: perf refuses to run on this page`, "warn");
    } else {
      const media = await writePageMedia(this.ctx.run().media, id, name, n - 1);
      gpu = this.gpu ?? "metal";
      browser = await this.start(gpu, media);
      renderer = await rendererOf(browser);
      if (this.gpu === null) {
        if (gpu === "metal" && !/metal/i.test(renderer)) {
          this.ctx.log.add("polly-dev", `Chrome's renderer is "${renderer}", not Metal: falling back to SwiftShader (slow; perf refuses to run)`, "warn");
          await browser.close();
          gpu = "swiftshader";
          browser = await this.start(gpu, media);
          renderer = await rendererOf(browser);
        }
        this.gpu = gpu;
      }
    }
    const context = await browser.newContext({ viewport: { width: opts.width, height: opts.height }, deviceScaleFactor: opts.scale });
    const page = await context.newPage();
    const entry: PageEntry = { id, name, page, browser, context, engine, gpu, renderer, size: { width: opts.width, height: opts.height, scale: opts.scale }, openedAt: Date.now(), shots: 0 };
    const source = `page:${id}`;
    page.on("console", (m: ConsoleMessage) => this.ctx.log.add(source, m.text(), CONSOLE_LEVEL[m.type()] ?? "info"));
    page.on("pageerror", (e) => this.ctx.log.add(source, `pageerror: ${errorWords(e)}`, "error"));
    // Console "Failed to load resource" lines carry no URL; this one does.
    page.on("response", (r) => {
      if (r.status() >= 400) this.ctx.log.add(source, `HTTP ${r.status()} ${r.request().method()} ${r.url()}`, "warn");
    });
    page.on("crash", () => this.ctx.log.add(source, "the page crashed", "error"));
    browser.on("disconnected", () => {
      if (this.pages.delete(id)) this.ctx.log.add(source, `${engine === "webkit" ? "WebKit" : "Chrome"} went away`, "warn");
    });
    this.pages.set(id, entry);
    return entry;
  }

  private async start(gpu: Gpu, media: { wav: string; y4m: string }): Promise<Browser> {
    try {
      return await chromium.launch({ channel: "chrome", headless: true, args: chromeArgs(gpu, media) });
    } catch (e) {
      throw new DevError(`Could not start Google Chrome (channel "chrome"): ${errorWords(e).split("\n")[0]}. Install Chrome; polly-dev never downloads a browser.`);
    }
  }

  private async startWebkit(): Promise<Browser> {
    try {
      return await webkit.launch({ headless: true });
    } catch (e) {
      throw new DevError(`Could not start Playwright's WebKit: ${errorWords(e).split("\n")[0]}. If it is not installed, run \`${WEBKIT_INSTALL}\` in tools/dev-mcp; polly-dev never downloads a browser.`);
    }
  }

  async close(id: string): Promise<void> {
    const p = this.get(id);
    this.pages.delete(p.id);
    await p.browser.close().catch(() => undefined);
    this.ctx.log.add("polly-dev", `page ${p.id} closed`);
  }

  async closeAll(): Promise<void> {
    const all = [...this.pages.values()];
    this.pages.clear();
    await Promise.all(all.map((p) => p.browser.close().catch(() => undefined)));
  }
}

/** Throws a DevError naming the install command when Playwright's WebKit build is not on disk. */
export function requireWebkit(path: string = webkitPath()): void {
  if (!path || !existsSync(path))
    throw new DevError(`Playwright's WebKit is not installed${path ? ` (looked for ${path})` : ""}. Run \`${WEBKIT_INSTALL}\` in tools/dev-mcp once (it downloads WebKit into ~/Library/Caches/ms-playwright); polly-dev never downloads a browser at tool time.`);
}

function webkitPath(): string {
  try {
    return webkit.executablePath();
  } catch {
    return "";
  }
}

const byCtx = new WeakMap<DevContext, Pages>();
/** The page registry for this tool server (one per context). */
export function pagesOf(ctx: DevContext): Pages {
  let p = byCtx.get(ctx);
  if (!p) byCtx.set(ctx, (p = new Pages(ctx)));
  return p;
}
