// The whole server in one Node process, the way API Gateway and CloudFront present it: the same
// paths, the same 32 KB frame cap, `closing` before a socket is dropped, and blobs under
// `/frames/`. `dev.ts` runs it on localhost:8787; the tests start one on a free port.

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import { WebSocket, WebSocketServer } from "ws";
import { handleHttp, socketHome } from "../http";
import { originAllowed } from "../origin";
import { type Blobs, FRAME_MAX, type LiveKitKeys, type Ports, type Sender, type Wake, type Waker } from "../ports";
import { connected, disconnected, message, woke } from "../runtime/runtime";
import { MemoryStore } from "./store";

export type LocalOptions = {
  port: number;
  /** The address to listen on. Default 127.0.0.1; `dev.ts` listens on every interface (phones on the LAN). */
  host?: string;
  /** The address pages use (links, the Origin a guest sends). Default: http://localhost:<port>. */
  publicOrigin?: string;
  /** A built web office to serve (`web/dist`), as CloudFront serves it from S3. */
  webRoot?: string;
  liveKit?: LiveKitKeys | null;
  quiet?: boolean;
};

export type LocalServer = { url: string; ports: Ports; close(): Promise<void> };

class SocketSender implements Sender {
  readonly sockets = new Map<string, WebSocket>();
  async send(connId: string, data: string): Promise<"ok" | "gone"> {
    const ws = this.sockets.get(connId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return "gone";
    ws.send(data);
    return "ok";
  }
  async close(connId: string, code: number, reason: string) {
    const ws = this.sockets.get(connId);
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: "closing", code, reason }));
    // API Gateway's deleteConnection closes with no code of ours: the page reads it from `closing`.
    ws.close(1000);
  }
}

class TimerWaker implements Waker {
  readonly timers = new Set<ReturnType<typeof setTimeout>>();
  constructor(private readonly ports: () => Ports) {}
  async at(w: Wake) {
    const t = setTimeout(
      () => {
        this.timers.delete(t);
        void woke(this.ports(), w).catch((e) => this.ports().log(`wake failed: ${String(e)}`));
      },
      Math.max(0, w.at - Date.now()),
    );
    this.timers.add(t);
  }
}

class MemoryBlobs implements Blobs {
  readonly map = new Map<string, string>();
  readonly uploads = new Map<string, number>();
  constructor(private readonly origin: () => string) {}
  async put(key: string, body: string) {
    this.map.set(key, body);
  }
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async delete(key: string) {
    this.map.delete(key);
  }
  async signPut(key: string, size: number) {
    this.uploads.set(key, size);
    return `${this.origin()}/upload/${key}`;
  }
  publicUrl(key: string) {
    return `${this.origin()}/${key}`;
  }
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".glb": "model/gltf-binary",
  ".ktx2": "image/ktx2",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".mp4": "video/mp4",
  ".wasm": "application/wasm",
};

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return Buffer.concat(parts);
}

export async function startLocalServer(opts: LocalOptions): Promise<LocalServer> {
  let origin = opts.publicOrigin ?? "";
  const sender = new SocketSender();
  const blobs = new MemoryBlobs(() => base);
  let base = "";
  const ports: Ports = {
    store: new MemoryStore(),
    sender,
    waker: null as unknown as Waker,
    blobs,
    get publicOrigin() {
      return origin;
    },
    liveKit: async () => opts.liveKit ?? null,
    log: (line) => {
      if (!opts.quiet) console.log(line);
    },
  };
  const waker = new TimerWaker(() => ports);
  ports.waker = waker;

  const server = createServer((req, res) => void serve(req, res));
  async function serve(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? "/", base);
      // Blobs, as CloudFront serves `/frames/*` and S3 takes a presigned PUT.
      if (url.pathname.startsWith("/upload/") && req.method === "PUT") {
        const key = decodeURIComponent(url.pathname.slice("/upload/".length));
        const size = blobs.uploads.get(key);
        const b = await body(req);
        if (size === undefined || b.length !== size) return void res.writeHead(403).end();
        blobs.uploads.delete(key);
        await blobs.put(key, b.toString("utf8"));
        return void res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end();
      }
      if (url.pathname.startsWith("/upload/") && req.method === "OPTIONS") {
        return void res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "PUT", "Access-Control-Allow-Headers": "Content-Type" }).end();
      }
      if (url.pathname.startsWith("/frames/") && req.method === "GET") {
        const got = await blobs.get(decodeURIComponent(url.pathname.slice(1)));
        if (got === null) return void res.writeHead(404).end();
        return void res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" }).end(got);
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      const hasBody = req.method !== "GET" && req.method !== "HEAD";
      const request = new Request(url, { method: req.method, headers, body: hasBody ? new Uint8Array(await body(req)) : undefined });
      const answer = await handleHttp(ports, request);
      if (answer) {
        const h: Record<string, string> = {};
        answer.headers.forEach((v, k) => (h[k] = v));
        res.writeHead(answer.status, h);
        return void res.end(Buffer.from(await answer.arrayBuffer()));
      }
      if (opts.webRoot && (req.method === "GET" || req.method === "HEAD")) {
        const path = normalize(join(opts.webRoot, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)));
        if (path.startsWith(normalize(opts.webRoot)) && existsSync(path) && statSync(path).isFile()) {
          res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" });
          return void createReadStream(path).pipe(res);
        }
      }
      res.writeHead(404).end("Not found");
    } catch (e) {
      ports.log(`http failed: ${String(e)}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: FRAME_MAX });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", base);
    const m = /^\/parties\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
    const home = m ? socketHome(m[1], decodeURIComponent(m[2])) : socketHome(url.searchParams.get("kind"), url.searchParams.get("code"));
    const fromPage = typeof req.headers.origin === "string" ? req.headers.origin : null;
    if (!home || !originAllowed(fromPage, origin)) {
      socket.write(`HTTP/1.1 ${home ? 403 : 404} ${home ? "Forbidden" : "Not Found"}\r\nConnection: close\r\n\r\n`);
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const id = crypto.randomUUID();
      sender.sockets.set(id, ws);
      // One socket's messages run in order, as their pages expect; different sockets run at once.
      let chain: Promise<unknown> = connected(ports, id, home, false).catch((e) => ports.log(`connect failed: ${String(e)}`));
      ws.on("message", (data, isBinary) => {
        if (isBinary) return;
        const text = data.toString();
        chain = chain.then(() => message(ports, id, text)).catch((e) => ports.log(`message failed: ${String(e)}`));
      });
      // Over the frame cap (or a broken socket): ws closes it (1009), as API Gateway drops it.
      ws.on("error", (e) => ports.log(`socket: ${e.message}`));
      ws.on("close", () => {
        sender.sockets.delete(id);
        chain = chain.then(() => disconnected(ports, id)).catch((e) => ports.log(`disconnect failed: ${String(e)}`));
      });
    });
  });

  await new Promise<void>((resolve) => (opts.host === "*" ? server.listen(opts.port, resolve) : server.listen(opts.port, opts.host ?? "127.0.0.1", resolve)));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : opts.port;
  base = `http://127.0.0.1:${port}`;
  if (!origin) origin = `http://localhost:${port}`;

  return {
    url: base,
    ports,
    close: async () => {
      for (const t of waker.timers) clearTimeout(t);
      waker.timers.clear();
      for (const ws of sender.sockets.values()) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
