// A 4-view picture of one model: a tiny 127.0.0.1 server serves three.js and the model to a
// headless Chrome page, which renders front, side, 3/4 and back 3/4; sharp tiles them.

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { Page } from "./chrome.mjs";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".json": "application/json" };

/** Serves files under `root` (no escaping it) plus one extra file at `/model.glb`. */
export function serve(root, model) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      const file = url.pathname === "/model.glb" && model ? model : normalize(join(root, decodeURIComponent(url.pathname)));
      if (file !== model && !file.startsWith(root + sep)) throw new Error("outside root");
      if (!(await stat(file)).isFile()) throw new Error("not a file");
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ server, port: server.address().port })));
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);

export async function thumbs(modelPath, outPath, { tile = 384 } = {}) {
  const model = resolve(modelPath);
  await stat(model);
  const { server, port } = await serve(APP, model);
  let page;
  try {
    page = await Page.open(`http://127.0.0.1:${port}/viewer/thumbs.html`, { width: tile, height: tile });
    if (!(await page.waitFor("window.thumbsReady", 30_000))) throw new Error(`Viewer did not load. ${page.console.join(" | ")}`);
    const res = await page.eval(`window.renderThumbs(${tile})`, 120_000);
    const label = 28;
    const tiles = await Promise.all(
      res.views.map(async (v) => {
        const img = Buffer.from(v.png.split(",")[1], "base64");
        const text = Buffer.from(`<svg width="${tile}" height="${label}"><rect width="100%" height="100%" fill="#ffffff"/><text x="10" y="19" font-family="Helvetica, Arial" font-size="14" fill="#17151f">${esc(v.name)}</text></svg>`);
        return sharp({ create: { width: tile, height: tile + label, channels: 3, background: "#ffffff" } })
          .composite([{ input: text, top: 0, left: 0 }, { input: img, top: label, left: 0 }])
          .png()
          .toBuffer();
      }),
    );
    const head = 34;
    const title = Buffer.from(`<svg width="${tile * 2}" height="${head}"><rect width="100%" height="100%" fill="#17151f"/><text x="12" y="22" font-family="Helvetica, Arial" font-size="15" fill="#ffffff">${esc(modelPath.split(sep).pop())}  ·  ${res.size.join(" x ")} (model units)</text></svg>`);
    await sharp({ create: { width: tile * 2, height: head + (tile + label) * 2, channels: 3, background: "#ffffff" } })
      .composite([
        { input: title, top: 0, left: 0 },
        ...tiles.map((t, i) => ({ input: t, top: head + Math.floor(i / 2) * (tile + label), left: (i % 2) * tile })),
      ])
      .png()
      .toFile(outPath);
    return { path: outPath, size: res.size, gpu: await page.gpu(), console: page.console };
  } finally {
    await page?.close();
    server.close();
  }
}
