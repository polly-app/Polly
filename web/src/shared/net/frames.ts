// aws-move: what API Gateway changes about a socket, shared by the server and the pages.
//
// - A frame is at most `FRAME_MAX`. A page with a bigger message (the meeting's host: boards and
//   notes, up to HOST_FRAME_MAX) asks `POST /api/frames { code, resume, size }` for an upload URL,
//   PUTs the message there, and sends `{ t: "frame-ref", key }`. The server sends a message bigger
//   than a frame as `{ t: "frame-ref", url }`, which the page fetches and handles as the message.
// - The server cannot close a socket with a code of its own: it sends `{ t: "closing", code }`
//   first, and the page acts on that code as it would on the close.

export const FRAME_MAX = 32 * 1024;

export type FrameRefIn = { t: "frame-ref"; key: string };
export type FrameRefOut = { t: "frame-ref"; url: string };
export type Closing = { t: "closing"; code: number; reason?: string };

/** A `closing` or an incoming `frame-ref`, else null. Cheap for every other message. */
export function parseSocketControl(raw: string): Closing | FrameRefOut | null {
  if (!raw.startsWith('{"t":"closing"') && !raw.startsWith('{"t":"frame-ref"')) return null;
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.t === "closing" && typeof m.code === "number" && Number.isInteger(m.code)) return { t: "closing", code: m.code, ...(typeof m.reason === "string" ? { reason: m.reason } : {}) };
    if (m.t === "frame-ref" && typeof m.url === "string" && /^https?:\/\/[^\s]+\/frames\/[^\s]+$/.test(m.url)) return { t: "frame-ref", url: m.url };
  } catch {
    // Not ours.
  }
  return null;
}
