// The design API in memory, for the demo office and the design editor's dev page (no backend).
// Applies batches with the shared `applyOps`, echoes them as `design.ops` events with a rev, keeps
// comments, keeps uploads as blob URLs, exports JSON and HTML in the page (PNG and PDF need the
// backend), and has a stand-in agent that makes a few visible edits when a design is sent back.

import { applyOps, clone, OpError, randomId } from "../../shared/design/ops";
import type { Author, DesignDoc, DesignNode, FrameNode, Op, ParentNode, TextNode } from "../../shared/design/types";
import type { AssetInfo, DesignApi, DesignComment, DesignEvent, DesignFile } from "./designApi";
import { DesignError } from "./designError";
import { sampleDoc } from "./demoDocs";
import { buildSteps, newScreen } from "./demoBuild";
import { materialize } from "./sync";
import { frameHtmlPage, nodeHtml } from "./importExport";

export type DemoDesignApi = DesignApi & {
  /** A new version starts as a copy of the old file: same node ids, open comments carried over. */
  copy(fromItemId: string, toItemId: string): void;
  /** A picture of the file's first frame for lists (an SVG data URL), or null when there is none. */
  cover(itemId: string): Promise<string | null>;
  /** The stand-in agent: a few visible edits over about three seconds, with presence. */
  simulateAgent(itemId: string, name: string): void;
};

export const DEMO_USER: Author = { kind: "user", id: "you", name: "You" };
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sha256(buf: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

function extOf(blob: Blob, name: string): "png" | "jpg" | "webp" | "gif" | "svg" | null {
  const t = blob.type;
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (t === "image/png" || ext === "png") return "png";
  if (t === "image/jpeg" || ext === "jpg" || ext === "jpeg") return "jpg";
  if (t === "image/webp" || ext === "webp") return "webp";
  if (t === "image/gif" || ext === "gif") return "gif";
  if (t === "image/svg+xml" || ext === "svg") return "svg";
  return null;
}

function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 200, height: img.naturalHeight || 200 });
    img.onerror = () => resolve({ width: 200, height: 200 });
    img.src = url;
  });
}

function firstFrame(doc: DesignDoc): FrameNode | undefined {
  for (const page of doc.pages) for (const id of page.children) if (doc.nodes[id]?.type === "frame") return doc.nodes[id] as FrameNode;
  return undefined;
}

function walk(doc: DesignDoc, id: string, out: DesignNode[] = []): DesignNode[] {
  const n = doc.nodes[id];
  if (!n) return out;
  out.push(n);
  if (n.type === "frame" || n.type === "group") for (const c of (n as ParentNode).children) walk(doc, c, out);
  return out;
}

let shared: DemoDesignApi | null = null;


/** The demo design API (one shared instance, so the office and the editor see the same files). */
export function createDemoDesignApi(): DemoDesignApi {
  shared ??= makeDemo();
  return shared;
}

function makeDemo(): DemoDesignApi {
  const files = new Map<string, { rev: number; doc: DesignDoc }>();
  const comments = new Map<string, DesignComment>();
  const assets = new Map<string, string>();
  const listeners = new Set<(e: DesignEvent) => void>();
  const emit = (e: DesignEvent) => setTimeout(() => listeners.forEach((l) => l(e)), 0);

  const file = (itemId: string) => {
    let f = files.get(itemId);
    if (!f) {
      f = { rev: 1, doc: sampleDoc(itemId) };
      files.set(itemId, f);
    }
    return f;
  };
  const apply = (itemId: string, ops: Op[], batchId: string, by: Author) => {
    const f = file(itemId);
    let doc: DesignDoc;
    // Every new layer gets its real id before it is applied, and everyone hears the batch as
    // applied (real ids), so every editor ends up with the same ids.
    const { ops: real, ids } = materialize(ops);
    try {
      ({ doc } = applyOps(f.doc, real));
    } catch (e) {
      if (e instanceof OpError) throw new DesignError(422, e.message);
      throw e;
    }
    f.doc = doc;
    f.rev++;
    emit({ type: "design.ops", itemId, rev: f.rev, ops: real, batchId, by });
    return { rev: f.rev, ids };
  };
  const comment = (id: string) => {
    const c = comments.get(id);
    if (!c) throw new DesignError(404, "That comment is gone.");
    return c;
  };
  const save = (c: DesignComment) => {
    comments.set(c.id, c);
    emit({ type: "design.comment", comment: c });
    return clone(c);
  };
  const assetUrl = (asset: string) => assets.get(asset) ?? BLANK;

  const api: DemoDesignApi = {
    async load(itemId): Promise<DesignFile> {
      await wait(60);
      const f = file(itemId);
      return { rev: f.rev, doc: f.doc, readOnly: false };
    },
    async send(itemId, _baseRev, batchId, ops) {
      await wait(40);
      return apply(itemId, ops, batchId, DEMO_USER);
    },
    async upload(_itemId, blob, name) {
      const ext = extOf(blob, name);
      if (!ext) throw new DesignError(415, "Only PNG, JPG, WebP, GIF and SVG pictures can be added.");
      if (blob.size > 20 * 1024 * 1024) throw new DesignError(413, "That picture is over 20 MB.");
      const asset = `${await sha256(await blob.arrayBuffer())}.${ext}`;
      let url = assets.get(asset);
      if (!url) {
        url = URL.createObjectURL(blob);
        assets.set(asset, url);
      }
      const { width, height } = await imageSize(url);
      return { asset, width, height, type: blob.type || `image/${ext}` } satisfies AssetInfo;
    },
    async assetUrl(_deptId, asset) {
      return assetUrl(asset);
    },
    async exportFile(itemId, request) {
      const f = file(itemId);
      if (request.format === "json") return new Blob([JSON.stringify(f.doc, null, 2)], { type: "application/json" });
      if (request.format === "html") {
        const id = request.nodeId ?? firstFrame(f.doc)?.id;
        if (!id || !f.doc.nodes[id]) throw new DesignError(422, "There is no frame to export.");
        return new Blob([frameHtmlPage(f.doc, id, assetUrl)], { type: "text/html" });
      }
      await wait(200);
      throw new DesignError(501, `${request.format.toUpperCase()} export needs the backend. In the demo, export JSON or HTML.`);
    },
    async comments(itemId) {
      return [...comments.values()].filter((c) => c.itemId === itemId).map((c) => clone(c));
    },
    async addComment(itemId, input) {
      const text = input.text.trim();
      if (!text) throw new DesignError(422, "A comment needs some words.");
      return save({ id: randomId(), itemId, pageId: input.pageId, nodeId: input.nodeId, x: input.x, y: input.y, by: DEMO_USER, text, replies: [], state: "open", createdAt: Date.now() / 1000 });
    },
    async reply(commentId, text) {
      const c = comment(commentId);
      return save({ ...c, replies: [...c.replies, { id: randomId(), by: DEMO_USER, text: text.trim(), createdAt: Date.now() / 1000 }] });
    },
    async setCommentState(commentId, state) {
      return save({ ...comment(commentId), state });
    },
    async removeComment(commentId) {
      const c = comment(commentId);
      comments.delete(commentId);
      emit({ type: "design.comment.removed", id: commentId, itemId: c.itemId });
    },
    async restore(itemId) {
      const base = itemId.replace(/-v\d+$/, "");
      let n = 2;
      while (files.has(`${base}-v${n}`)) n++;
      const to = `${base}-v${n}`;
      api.copy(itemId, to);
      return { itemId: to };
    },
    async figmaStatus() {
      return { tokenSaved: false };
    },
    async forgetFigmaToken() {},
    async importFigma() {
      await wait(150);
      throw new DesignError(501, "Importing from Figma needs the backend. In the demo, paste Figma's Copy as SVG instead.");
    },
    subscribe(onEvent, onOpen) {
      listeners.add(onEvent);
      setTimeout(onOpen, 0);
      return () => void listeners.delete(onEvent);
    },

    copy(from, to) {
      const f = file(from);
      files.set(to, { rev: 1, doc: f.doc });
      for (const c of [...comments.values()]) if (c.itemId === from && c.state === "open") comments.set(`${c.id}-${to}`, { ...clone(c), id: `${c.id}-${to}`, itemId: to });
    },

    async cover(itemId) {
      const f = file(itemId);
      const fr = firstFrame(f.doc);
      if (!fr) return null;
      const html = nodeHtml(f.doc, fr.id, assetUrl);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${fr.w}" height="${fr.h}" viewBox="0 0 ${fr.w} ${fr.h}"><foreignObject x="0" y="0" width="${fr.w}" height="${fr.h}"><div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;-webkit-font-smoothing:antialiased">${html}</div></foreignObject></svg>`;
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    },

    simulateAgent(itemId, name) {
      void runAgent(itemId, name, true);
      // A second agent joins on another screen, so two can be seen at work at once.
      const helper = name === "Nova" ? "Kai" : "Nova";
      setTimeout(() => void runAgent(itemId, helper, false), 1600);
    },
  };

  /** Where the next new screen goes on each file's first page (two agents never share a spot). */
  const nextX = new Map<string, number>();

  async function runAgent(itemId: string, name: string, lead: boolean) {
    const by: Author = { kind: "agent", id: `agent-${name.toLowerCase()}`, name };
    const presence = (text: string) => emit({ type: "design.presence", itemId, by, text });
    const step = (ops: Op[]) => {
      try {
        apply(itemId, ops, `agent-${randomId()}`, by);
        return true;
      } catch {
        return false; /* the file changed under the stand-in; skip this step */
      }
    };
    const doc = () => file(itemId).doc;
    const page = doc().pages[0];
    const frames = page.children.map((id) => doc().nodes[id]).filter((n): n is FrameNode => n?.type === "frame");
    const desktop = frames.some((f) => f.w >= 1000);
    presence(lead ? `${name} is reading your notes` : `${name} is joining to help`);
    await wait(lead ? 900 : 600);

    // An empty first screen gets built out; otherwise a new screen goes beside the others.
    let screen: string;
    let screenName: string;
    const empty = frames.find((f) => f.children.length === 0);
    if (lead && empty) {
      screen = empty.id;
      screenName = empty.name;
    } else {
      const right = Math.max(0, ...frames.map((f) => f.x + f.w));
      const x = Math.max(right + 80, nextX.get(itemId) ?? 0);
      const w = desktop ? 1440 : 393;
      nextX.set(itemId, x + w + 80);
      screen = `s${randomId().slice(1, 9)}`;
      screenName = `${String(frames.length + 1).padStart(2, "0")} ${lead ? (desktop ? "Pricing" : "Plans") : desktop ? "Settings" : "Profile"}`;
      presence(`${name} is setting up ${screenName}`);
      if (!step([{ op: "create", parent: page.id, node: newScreen(screen, screenName, x, desktop) }])) return presence("");
      await wait(900);
    }
    for (const s of buildSteps(lead ? "pricing" : "profile", desktop, screen)) {
      presence(`${name}: ${s.say.toLowerCase()} on ${screenName}`);
      await wait(500);
      if (!step(s.ops)) break;
      await wait(1500 + Math.random() * 500);
    }

    if (lead) {
      presence(`${name}: checking spacing and contrast on ${screenName}`);
      const title = walk(doc(), screen).find((n): n is TextNode => n.type === "text" && n.size >= 26);
      if (title) step([{ op: "update", id: title.id, set: { letterSpacing: -0.8 } }]);
      await wait(900);
      const open = [...comments.values()].filter((c) => c.itemId === itemId && c.state === "open");
      if (open.length) presence(`${name} is answering ${open.length === 1 ? "your comment" : `${open.length} comments`}`);
      for (const c of open) {
        save({ ...c, state: "resolved", replies: [...c.replies, { id: randomId(), by, text: "Done: changed in this version.", createdAt: Date.now() / 1000 }] });
        await wait(250);
      }
    }
    await wait(400);
    presence("");
  }

  return api;
}

/** The shared demo instance. */
export const demoDesignApi: DemoDesignApi = createDemoDesignApi();
