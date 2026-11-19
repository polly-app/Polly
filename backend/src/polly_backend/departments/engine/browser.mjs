// Headless Chrome for the studio: measure where elements are at some moments (`layout`) and
// play-test a game (`play`). Run by the backend as `node browser.mjs <args.json>`; prints one
// JSON line. Uses puppeteer-core from the HyperFrames install. The page may load only files
// inside its own folder: every other request is blocked.
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve, sep } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const args = JSON.parse(readFileSync(process.argv[2], "utf8"));
const require = createRequire(args.hyperframes);
const puppeteer = (await import(pathToFileURL(require.resolve("puppeteer-core")).href)).default;

const root = resolve(args.root) + sep;
const browser = await puppeteer.launch({
  executablePath: args.chrome,
  headless: true,
  args: ["--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio"],
});
const out = { errors: [], snapshots: {}, at: {} };
const started = Date.now();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: args.width, height: args.height, deviceScaleFactor: 1 });
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    let ok = url.startsWith("data:") || url.startsWith("blob:");
    if (url.startsWith("file://")) {
      try {
        ok = resolve(fileURLToPath(url)).startsWith(root);
      } catch {
        ok = false;
      }
    }
    (ok ? req.continue() : req.abort("blockedbyclient")).catch(() => {});
  });
  page.on("pageerror", (e) => out.errors.push(String(e && e.message ? e.message : e).slice(0, 300)));
  page.on("console", (m) => {
    if (m.type() === "error") out.errors.push(m.text().slice(0, 300));
  });
  await page.evaluateOnNewDocument(() => {
    window.__timelines = window.__timelines || {};
  });
  await page.goto(pathToFileURL(args.page).href, { waitUntil: "load", timeout: 30000 });

  if (args.mode === "layout") {
    for (const t of args.times) {
      out.at[String(t)] = await page.evaluate((t) => {
        for (const tl of Object.values(window.__timelines || {})) {
          try { tl.seek(t, false); } catch {}
        }
        for (const el of document.querySelectorAll("[data-start]")) {
          if (el.hasAttribute("data-composition-id")) continue;
          const s = parseFloat(el.getAttribute("data-start") || "0");
          const d = parseFloat(el.getAttribute("data-duration") || "NaN");
          const e = parseFloat(el.getAttribute("data-end") || "NaN");
          const end = !isNaN(e) ? e : !isNaN(d) ? s + d : Infinity;
          el.style.visibility = t >= s && t < end ? "" : "hidden";
        }
        const bg = (el) => {
          for (let n = el; n; n = n.parentElement) {
            const c = getComputedStyle(n).backgroundColor;
            if (c && c !== "transparent" && !/rgba\(.*,\s*0\)$/.test(c)) return c;
          }
          return getComputedStyle(document.body).backgroundColor || "rgb(255, 255, 255)";
        };
        const rows = [];
        for (const el of document.querySelectorAll("[id]")) {
          if (el.hasAttribute("data-composition-id") || el.tagName === "SCRIPT") continue;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden" || cs.display === "none" || r.width === 0 || r.height === 0) continue;
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
          let textBox = null;
          if (own) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const tr = range.getBoundingClientRect();
            textBox = [tr.x, tr.y, tr.width, tr.height];
          }
          rows.push({
            id: el.id,
            at: t,
            box: [r.x, r.y, r.width, r.height],
            textBox,
            text: own ? el.textContent.trim().slice(0, 200) : "",
            scroll: [el.scrollWidth, el.scrollHeight],
            client: [el.clientWidth, el.clientHeight],
            color: cs.color,
            background: bg(el),
            fontSize: parseFloat(cs.fontSize),
            bold: parseInt(cs.fontWeight, 10) >= 600,
          });
        }
        return rows;
      }, t);
    }
  } else if (args.mode === "play") {
    mkdirSync(args.out, { recursive: true });
    await new Promise((r) => setTimeout(r, 300));
    for (const step of args.steps) {
      if (step.press) {
        const key = step.press === "Space" ? " " : step.press.replace(/^Key/, "").replace(/^Digit/, "");
        await page.keyboard.down(key.length === 1 ? key : step.press);
        await new Promise((r) => setTimeout(r, step.ms));
        await page.keyboard.up(key.length === 1 ? key : step.press);
      } else if (step.click) {
        await page.mouse.click(step.click[0] * args.width, step.click[1] * args.height);
      } else if (step.type) {
        await page.keyboard.type(step.type);
      } else if (step.wait !== undefined) {
        await new Promise((r) => setTimeout(r, step.wait));
      } else if (step.seek !== undefined) {
        await page.evaluate((s) => window.__game && window.__game.seek && window.__game.seek(s), step.seek);
      } else if (step.snap) {
        const file = join(args.out, step.snap + ".png");
        await page.screenshot({ path: file });
        out.snapshots[step.snap] = file;
      }
    }
  }
} catch (e) {
  out.errors.push(String(e && e.message ? e.message : e).slice(0, 300));
} finally {
  await browser.close().catch(() => {});
}
out.seconds = (Date.now() - started) / 1000;
process.stdout.write(JSON.stringify(out) + "\n");
