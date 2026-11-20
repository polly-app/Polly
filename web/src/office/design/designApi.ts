// How the design editor talks to the backend about one design file: load it, send batches of
// ops, upload assets, export, comments. Events arrive on the shared `/ws` stream
// (`design.ops`, `design.presence`, `design.comment`, `design.comment.removed`).
// Routes: backend/src/polly_backend/departments/design/routes.py.

import { api, type BackendInfo, openSocket } from "../agents/backend";
import type { Author, DesignDoc, Op } from "../../shared/design/types";
import { DesignError } from "./designError";

export type DesignFile = { rev: number; doc: DesignDoc; readOnly: boolean };
export type OpsAnswer = { rev: number; ids: Record<string, string> };
export type AssetInfo = { asset: string; width: number; height: number; type: string };
export type ExportFormat = "png" | "pdf" | "html" | "json";
export type ExportRequest = { nodeId?: string; format: ExportFormat; scale?: 1 | 2 | 3 };

/** Times are seconds since 1970, as everywhere in the kit. */
export type CommentReply = { id: string; by: Author; text: string; createdAt: number };
export type DesignComment = {
  id: string;
  itemId: string;
  /** The page it is on. */
  pageId: string;
  /** The frame or layer it is pinned to; null for a spot on the page. */
  nodeId: string | null;
  /** Pixels from the node's top-left corner (or the page's origin when nodeId is null). */
  x: number;
  y: number;
  by: Author;
  text: string;
  replies: CommentReply[];
  state: "open" | "resolved";
  createdAt: number;
};
export type NewComment = { pageId: string; nodeId: string | null; x: number; y: number; text: string };

/** Bringing a Figma file (or one frame of it, by the link's node-id) in as layers. */
export type FigmaImportRequest = { url: string; token?: string; remember?: boolean; pageId?: string };
export type FigmaImportAnswer = { rev: number; pageId: string; nodeIds: string[]; warnings: string[] };

export type DesignEvent =
  | { type: "design.ops"; itemId: string; rev: number; ops: Op[]; batchId: string; by: Author }
  | { type: "design.presence"; itemId: string; by: Author; text: string }
  | { type: "design.comment"; comment: DesignComment }
  | { type: "design.comment.removed"; id: string; itemId: string };

/** A refused batch or request: `message` is a plain sentence to show. */
export { DesignError };

export interface DesignApi {
  load(itemId: string): Promise<DesignFile>;
  /** Applies a batch; rejects with a `DesignError` (422) when it is refused. */
  send(itemId: string, baseRev: number, batchId: string, ops: Op[]): Promise<OpsAnswer>;
  upload(itemId: string, file: Blob, name: string): Promise<AssetInfo>;
  /** An asset's picture as a URL the page can show (a blob URL; the caller does not revoke it). */
  assetUrl(deptId: string, asset: string): Promise<string>;
  /** The exported file. */
  exportFile(itemId: string, request: ExportRequest): Promise<Blob>;
  comments(itemId: string): Promise<DesignComment[]>;
  addComment(itemId: string, comment: NewComment): Promise<DesignComment>;
  reply(commentId: string, text: string): Promise<DesignComment>;
  setCommentState(commentId: string, state: DesignComment["state"]): Promise<DesignComment>;
  removeComment(commentId: string): Promise<void>;
  /** A new version made from this (older) one; answers the new item's id. */
  restore(itemId: string): Promise<{ itemId: string }>;
  subscribe(onEvent: (event: DesignEvent) => void, onOpen: () => void, onClose: () => void): () => void;
  /** Whether a Figma personal access token is saved on this Mac. */
  figmaStatus(): Promise<{ tokenSaved: boolean }>;
  forgetFigmaToken(): Promise<void>;
  /** Imports from a Figma link into the file; rejects with a `DesignError` and a plain reason. */
  importFigma(itemId: string, request: FigmaImportRequest): Promise<FigmaImportAnswer>;
}

const enc = encodeURIComponent;
const DESIGN_EVENTS = new Set(["design.ops", "design.presence", "design.comment", "design.comment.removed"]);

/** Reads one `/ws` message as a design event, or null. Shapes are checked, not trusted. */
export function readDesignEvent(raw: unknown): DesignEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.type !== "string" || !DESIGN_EVENTS.has(e.type)) return null;
  const author = (a: unknown): a is Author => !!a && typeof a === "object" && typeof (a as Author).id === "string" && typeof (a as Author).name === "string";
  switch (e.type) {
    case "design.ops":
      return typeof e.itemId === "string" && typeof e.rev === "number" && Array.isArray(e.ops) && typeof e.batchId === "string" && author(e.by) ? (e as DesignEvent) : null;
    case "design.presence":
      return typeof e.itemId === "string" && author(e.by) && typeof e.text === "string" ? (e as DesignEvent) : null;
    case "design.comment":
      return e.comment && typeof e.comment === "object" && typeof (e.comment as DesignComment).id === "string" ? (e as DesignEvent) : null;
    case "design.comment.removed":
      return typeof e.id === "string" && typeof e.itemId === "string" ? (e as DesignEvent) : null;
  }
  return null;
}

export function createDesignApi(info: BackendInfo): DesignApi {
  const call = <T>(method: string, path: string, body?: unknown) => api<T>(info, method, path, body);
  const auth = { Authorization: `Bearer ${info.token}` };
  const assets = new Map<string, Promise<string>>();
  const failed = async (res: Response): Promise<never> => {
    let message = `The backend answered ${res.status}.`;
    try {
      const body = (await res.json()) as { detail?: unknown };
      if (typeof body.detail === "string") message = body.detail;
    } catch {
      /* not JSON */
    }
    throw new DesignError(res.status, message);
  };
  return {
    load: (itemId) => call<DesignFile>("GET", `/designs/${enc(itemId)}`),
    async send(itemId, baseRev, batchId, ops) {
      const res = await fetch(`${info.url}/designs/${enc(itemId)}/ops`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({ baseRev, batchId, ops }),
      });
      if (!res.ok) return failed(res);
      return (await res.json()) as OpsAnswer;
    },
    async upload(itemId, file, name) {
      const form = new FormData();
      form.append("file", file, name);
      const res = await fetch(`${info.url}/designs/${enc(itemId)}/assets`, { method: "POST", headers: auth, body: form });
      if (!res.ok) return failed(res);
      return (await res.json()) as AssetInfo;
    },
    assetUrl(deptId, asset) {
      const key = `${deptId}/${asset}`;
      let url = assets.get(key);
      if (!url) {
        url = fetch(`${info.url}/design-assets/${enc(deptId)}/${enc(asset)}`, { headers: auth }).then(async (res) => {
          if (!res.ok) return failed(res);
          return URL.createObjectURL(await res.blob());
        });
        url.catch(() => assets.delete(key));
        assets.set(key, url);
      }
      return url;
    },
    async exportFile(itemId, request) {
      const res = await fetch(`${info.url}/designs/${enc(itemId)}/export`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!res.ok) return failed(res);
      return res.blob();
    },
    comments: (itemId) => call<DesignComment[]>("GET", `/designs/${enc(itemId)}/comments`),
    addComment: (itemId, comment) => call<DesignComment>("POST", `/designs/${enc(itemId)}/comments`, comment),
    reply: (commentId, text) => call<DesignComment>("POST", `/design-comments/${enc(commentId)}/replies`, { text }),
    setCommentState: (commentId, state) => call<DesignComment>("PUT", `/design-comments/${enc(commentId)}`, { state }),
    removeComment: async (commentId) => void (await call("DELETE", `/design-comments/${enc(commentId)}`)),
    restore: (itemId) => call<{ itemId: string }>("POST", `/designs/${enc(itemId)}/restore`),
    async figmaStatus() {
      const res = await fetch(`${info.url}/designs/figma`, { headers: auth });
      if (!res.ok) return failed(res);
      return (await res.json()) as { tokenSaved: boolean };
    },
    async forgetFigmaToken() {
      const res = await fetch(`${info.url}/designs/figma/token`, { method: "DELETE", headers: auth });
      if (!res.ok) return failed(res);
    },
    async importFigma(itemId, request) {
      const res = await fetch(`${info.url}/designs/${enc(itemId)}/import/figma`, {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!res.ok) return failed(res);
      return (await res.json()) as FigmaImportAnswer;
    },
    subscribe(onEvent, onOpen, onClose) {
      const socket = openSocket(info, {
        onEvent: (e) => {
          const event = readDesignEvent(e);
          if (event) onEvent(event);
        },
        onOpen,
        onClose,
      });
      return () => socket.close();
    },
  };
}
