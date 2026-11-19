// The one place that sets up a frame for agent-made pages (games). The page runs scripts but gets
// an opaque origin (no `allow-same-origin`), so it cannot read Polly's storage, the bridge or the
// backend token, and it is loaded from a short-lived signed address that carries no token. Messages
// from it are trusted only from that frame's window and only in the shapes below.

/** Scripts only: no same origin, no forms, no popups, no top navigation. */
export const SANDBOX = "allow-scripts";

/** What Polly may ask the page (the game template answers these). Pages that do not answer are
 * fine: the editor falls back. */
export type FrameRequest = { type: "polly.pause" } | { type: "polly.resume" } | { type: "polly.restart" };

/** A picture of the page's current frame, sent in answer to `polly.pause`. */
export type FrameSnapshot = { type: "polly.paused"; image: string };

const MAX_IMAGE = 8_000_000;

/** The snapshot in a message, when the message came from `frame` and is well formed; else null. */
export function readSnapshot(event: MessageEvent, frame: HTMLIFrameElement | null): FrameSnapshot | null {
  if (!frame || event.source !== frame.contentWindow) return null;
  const data = event.data as { type?: unknown; image?: unknown } | null;
  if (!data || typeof data !== "object" || data.type !== "polly.paused") return null;
  if (typeof data.image !== "string" || data.image.length > MAX_IMAGE || !/^data:image\/(png|jpeg|webp);base64,/.test(data.image)) return null;
  return { type: "polly.paused", image: data.image };
}

/** Sends a request to the page. The target is `*` because a sandboxed page has an opaque origin. */
export function ask(frame: HTMLIFrameElement | null, request: FrameRequest) {
  frame?.contentWindow?.postMessage(request, "*");
}

/** Asks the page to pause and waits up to `ms` for its snapshot; null when it does not answer. */
export function pauseAndSnapshot(frame: HTMLIFrameElement | null, ms = 1000): Promise<string | null> {
  return new Promise((resolve) => {
    if (!frame) return resolve(null);
    const done = (image: string | null) => {
      clearTimeout(timer);
      removeEventListener("message", onMessage);
      resolve(image);
    };
    const onMessage = (e: MessageEvent) => {
      const snap = readSnapshot(e, frame);
      if (snap) done(snap.image);
    };
    const timer = setTimeout(() => done(null), ms);
    addEventListener("message", onMessage);
    ask(frame, { type: "polly.pause" });
  });
}

/** Only addresses a frame may load: the backend's signed paths (http on this Mac) or the demo's pages. */
export function frameSrcAllowed(src: string): boolean {
  if (src.startsWith("data:text/html")) return true;
  try {
    const url = new URL(src);
    return (url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "127.0.0.1" || url.hostname === "localhost") && url.pathname.startsWith("/signed/");
  } catch {
    return false;
  }
}
