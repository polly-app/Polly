// The page's side of the companion's Live conversation, over the backend's `/companion/live`.
//
// The backend holds the Gemini session and the key. This file sends the key presses and the
// microphone frames the app hands over (16 kHz mono PCM16), and plays the speech that comes back.
// The socket opens when the page needs it and the backend opens the Gemini session on the first
// key-down; the session closes by itself 20 s after the last reply, and the next key-down opens
// it again.

import { createAudioOut, type AudioLike } from "./audioOut";
import { emptyCaptions, reduceCaptions, type Captions, type LiveEvent } from "./captions";

export type SocketLike = {
  readyState: number;
  binaryType: string;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(): void;
  onmessage: ((m: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  onopen: (() => void) | null;
};

const OPEN = 1;

export type LiveClientOptions = {
  /** `ws://127.0.0.1:<port>/companion/live?token=...` */
  url: string;
  audio: AudioLike;
  onCaptions(c: Captions): void;
  /** Every event from the socket, and a synthetic error when the socket is lost. */
  onEvent?(e: LiveEvent): void;
  /** For tests; defaults to `WebSocket`. */
  connect?: (url: string) => SocketLike;
};

export function createLiveClient(opts: LiveClientOptions) {
  const out = createAudioOut(opts.audio);
  let captions = emptyCaptions;
  let ws: SocketLike | null = null;
  // Frames sent before the socket is open wait here (a key-down is the usual one).
  const waiting: (string | ArrayBuffer)[] = [];

  const set = (c: Captions) => {
    captions = c;
    opts.onCaptions(c);
  };

  const open = (): SocketLike => {
    if (ws) return ws;
    const socket = (opts.connect ?? ((u) => new WebSocket(u) as unknown as SocketLike))(opts.url);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      for (const frame of waiting.splice(0)) socket.send(frame);
    };
    socket.onmessage = (m) => {
      if (typeof m.data !== "string") return out.play(m.data as ArrayBuffer);
      let event: LiveEvent;
      try {
        event = JSON.parse(m.data) as LiveEvent;
      } catch {
        return;
      }
      if (event.type === "companion.live.interrupted") out.flush();
      set(reduceCaptions(captions, event));
      opts.onEvent?.(event);
    };
    const lost = () => {
      if (ws !== socket) return;
      ws = null;
      out.flush();
      // A refused socket (the companion is off) or a lost backend is one plain line.
      if (!captions.error) {
        set({ lines: [], error: "Polly lost the connection.", open: false });
        opts.onEvent?.({ type: "companion.live.error", code: "lost", message: "Polly lost the connection." });
      }
    };
    socket.onclose = lost;
    socket.onerror = lost;
    ws = socket;
    return socket;
  };

  const send = (frame: string | ArrayBuffer) => {
    const socket = open();
    if (socket.readyState === OPEN) socket.send(frame);
    else waiting.push(frame);
  };
  const control = (kind: string, extra: Record<string, unknown> = {}) => send(JSON.stringify({ type: `companion.live.${kind}`, ...extra }));

  return {
    keyDown: () => {
      // A new turn: an error line of the last one is not carried over.
      if (captions.error) captions = emptyCaptions;
      control("keydown");
    },
    /** `ink`: the user drew on the screen during the hold; the backend sends a picture with the marks. */
    keyUp: (ink = false) => control("keyup", ink ? { ink: true } : {}),
    /** The lesson window's report on a drawing (did it run, its warnings, a picture of it). */
    lessonReport: (frame: Record<string, unknown>) => control("lesson", frame),
    /** The lesson window: say this step's line now (what she is saying stops first). */
    narrate: (id: string, n: number, text: string) => {
      out.flush();
      control("narrate", { id, n, text });
    },
    /** How a walkthrough step ended (the brain waits on it). */
    guideReport: (stepId: string, event: string) => control("guide", { stepId, event }),
    /** The lesson's speaker was turned off: stop her being heard now. */
    hush: () => {
      out.flush();
      control("hush");
    },
    /** Nothing of Polly's voice is still playing. */
    audioIdle: () => out.queued === 0,
    /** Esc: stop speaking and cancel what is running. */
    cancel: () => {
      out.flush();
      control("cancel");
    },
    /** One block of microphone audio. While the socket is still opening (the first key-down) it
     * waits with the key-down, so the first words are not lost; with no socket it is dropped. */
    sendAudio(pcm: ArrayBuffer) {
      if (!ws) return;
      if (ws.readyState === OPEN) ws.send(pcm);
      else if (waiting.length < 400) waiting.push(pcm); // about 8 s of 20 ms frames
    },
    stop() {
      if (!ws) return;
      if (ws.readyState === OPEN) ws.send(JSON.stringify({ type: "companion.live.stop" }));
      const socket = ws;
      ws = null;
      socket.close();
      out.flush();
    },
  };
}
