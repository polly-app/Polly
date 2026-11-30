// Mounts the Live conversation in the overlay (see ../features.ts). The page:
//  - asks the app where the backend is (`office.backendRequest` -> `office.backend`),
//  - on `companion.ptt` down opens `/companion/live` and sends key-down; up and cancel follow,
//  - takes microphone frames from the app (`companion.mic { pcm }`, 16 kHz PCM16, base64),
//  - plays the speech and feeds every socket event into the notch reducer.

import type { BridgeMessage } from "../../shared/bridge";
import type { Feature, FeatureContext } from "../features";
import type { AudioLike } from "./audioOut";
import { emitExplainMessage } from "../explain/bus";
import { setLessonLink } from "../explain/store";
import { setGuideLink } from "../guide/store";
import { emitGuideMessage } from "../guide/bus";
import { createLiveClient, type SocketLike } from "./client";

export type BackendConfig = { url: string; token: string };

// The same loopback-only rule as office/hub/connection.ts (not imported: that file needs `window`).
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
function parseConfig(msg: BridgeMessage): BackendConfig | null {
  const url = typeof msg.url === "string" ? msg.url.replace(/\/+$/, "") : "";
  const token = typeof msg.token === "string" ? msg.token : "";
  return LOOPBACK.test(url) && token ? { url, token } : null;
}

export type LiveDeps = {
  audio?: () => AudioLike;
  connect?: (url: string) => SocketLike;
};

export const liveUrl = (c: BackendConfig) => `${c.url.replace(/^http/, "ws")}/companion/live?token=${encodeURIComponent(c.token)}`;

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

export function createLiveFeature(deps: LiveDeps = {}): Feature {
  return {
    id: "live",
    start(ctx: FeatureContext) {
      let backend: BackendConfig | null = null;
      let client: ReturnType<typeof createLiveClient> | null = null;
      let audio: AudioLike | null = null;
      let timer: ReturnType<typeof setInterval> | undefined;

      const askBackend = () => ctx.send({ type: "office.backendRequest" });
      const offBackend = ctx.subscribe((msg) => {
        const c = msg.type === "office.backend" ? parseConfig(msg) : null;
        if (!c) return;
        if (backend?.url === c.url && backend.token === c.token) return;
        backend = c;
        client?.stop();
        client = null;
      });
      // The backend may still be starting: ask until it answers, then now and again, because a
      // restarted backend comes back on a new port with a new token.
      askBackend();
      timer = setInterval(askBackend, 3000);

      const clientFor = (): ReturnType<typeof createLiveClient> | null => {
        if (client) return client;
        if (!backend) {
          askBackend();
          return null;
        }
        audio ??= deps.audio ? deps.audio() : (new AudioContext({ sampleRate: 24000 }) as unknown as AudioLike);
        client = createLiveClient({
          url: liveUrl(backend),
          audio,
          connect: deps.connect,
          onCaptions: () => undefined,
          onEvent: (e) => emitGuideMessage(e) || emitExplainMessage(e) || ctx.dispatch(e), // M9, M11: guide and explainer messages go to their features
        });
        // The lesson window reports its drawing to the brain and hushes Polly when the user takes over.
        const live = client;
        setLessonLink({
          report: (frame) => live.lessonReport(frame),
          narrate: (id, n, text) => live.narrate(id, n, text),
          hush: () => live.hush(),
          audioIdle: () => live.audioIdle(),
        });
        setGuideLink({ narrate: (id, n, text) => live.narrate(id, n, text), report: (stepId, event) => live.guideReport(stepId, event) });
        return client;
      };

      const off = ctx.subscribe((msg: BridgeMessage) => {
        if (msg.type === "companion.ptt") {
          const live = clientFor();
          if (!live) return ctx.dispatch({ type: "companion.live.error", code: "no-backend", message: "Polly is starting. Try again in a moment." });
          if (msg.action === "down") {
            // The overlay never gets a click, so its audio context may start suspended: wake it
            // on the key, or Polly's voice is queued and never heard.
            if (audio?.state === "suspended") void audio.resume?.();
            live.keyDown();
          }
          else if (msg.action === "up") live.keyUp(msg.ink === true);
          else if (msg.action === "cancel") live.cancel();
        } else if (msg.type === "companion.stopAll") {
          // Esc twice: silence Polly now and have the backend cancel the turn and the brain's run.
          client?.cancel();
        } else if (msg.type === "companion.mic" && typeof msg.pcm === "string" && client) {
          try {
            client.sendAudio(fromBase64(msg.pcm));
          } catch {
            // A bad frame is dropped.
          }
        }
      });

      return () => {
        off();
        offBackend();
        if (timer) clearInterval(timer);
        client?.stop();
        setLessonLink(null);
        setGuideLink(null);
      };
    },
  };
}

// In a browser (demo, tests) there is no app to talk to: the feature starts only in the app.
const feature = createLiveFeature();
const live: Feature = { id: feature.id, start: (ctx) => (window.webkit?.messageHandlers?.polly ? feature.start?.(ctx) : undefined) };
export default live;
