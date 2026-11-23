import { afterEach, describe, expect, it, vi } from "vitest";
import type { BridgeMessage } from "../../../shared/bridge";
import type { FeatureContext } from "../../features";
import { initialNotch, reduceNotch, type NotchEvent, type NotchState } from "../../notch/reducer";
import type { AudioLike } from "../audioOut";
import type { SocketLike } from "../client";
import { createLiveFeature, liveUrl } from "../register";

const audio: AudioLike = {
  currentTime: 1,
  destination: {},
  createBuffer: (_c, length, rate) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
  createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {}, onended: null }),
};

function setup() {
  const sent: unknown[] = [];
  const urls: string[] = [];
  const socket: SocketLike = {
    readyState: 1,
    binaryType: "",
    send: (d) => void sent.push(d),
    close: vi.fn(),
    onmessage: null,
    onclose: null,
    onerror: null,
    onopen: null,
  };
  const ask = vi.fn();
  let state: NotchState = initialNotch;
  const listeners = new Set<(m: BridgeMessage) => void>();
  const ctx: FeatureContext = {
    dispatch: (e: NotchEvent) => void (state = reduceNotch(state, e)),
    send: (m) => void ask(m),
    subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
  };
  // The page routes `companion.ptt` to the reducer too (main.tsx); do the same here.
  const app = (m: BridgeMessage) => {
    if (m.type === "companion.ptt") ctx.dispatch(m as NotchEvent);
    listeners.forEach((l) => l(m));
  };
  const stop = createLiveFeature({
    audio: () => audio,
    connect: (u) => (urls.push(u), socket),
  }).start!(ctx) as () => void;
  const server = (e: object) => socket.onmessage?.({ data: JSON.stringify(e) });
  return { app, sent, urls, server, ask, stop, state: () => state, backend: () => app({ type: "office.backend", url: "http://127.0.0.1:9", token: "t k" }) };
}

afterEach(() => vi.useRealTimers());

describe("the Live feature in the overlay", () => {
  it("asks the app for the backend and builds the socket address from the answer", () => {
    expect(liveUrl({ url: "http://127.0.0.1:9", token: "t k" })).toBe("ws://127.0.0.1:9/companion/live?token=t%20k");
    const t = setup();
    expect(t.ask).toHaveBeenCalledWith({ type: "office.backendRequest" });
    t.backend();
    t.app({ type: "companion.ptt", action: "down" });
    expect(t.urls).toEqual(["ws://127.0.0.1:9/companion/live?token=t%20k"]);
  });

  it("a real turn drives Listening, Thinking, Speaking and the step rows in the notch", () => {
    const t = setup();
    t.backend();
    t.app({ type: "companion.ptt", action: "down" });
    expect(t.state().phase).toBe("listening");
    expect(t.sent.map((f) => JSON.parse(f as string).type)).toEqual(["companion.live.keydown"]);
    t.app({ type: "companion.mic", pcm: btoa("\u0001\u0002\u0003\u0004") });
    expect((t.sent.at(-1) as ArrayBuffer).byteLength).toBe(4);
    t.app({ type: "companion.ptt", action: "up" });
    expect(JSON.parse(t.sent.at(-1) as string).type).toBe("companion.live.keyup");
    expect(t.state().phase).toBe("thinking");
    t.server({ type: "companion.live.state", state: "thinking" });
    t.server({ type: "companion.live.step", text: "Reading the page" });
    expect(t.state().phase).toBe("thinking");
    expect(t.state().captions.lines).toContainEqual({ role: "step", text: "Reading the page" });
    t.server({ type: "companion.live.state", state: "speaking" });
    t.server({ type: "companion.live.transcript", role: "voice", text: "Done." });
    expect(t.state().phase).toBe("speaking");
    expect(t.state().captions.lines.at(-1)).toEqual({ role: "polly", text: "Done." });
    t.server({ type: "companion.live.closed" });
    expect(t.state().phase).toBe("idle");
  });

  it("Esc sends cancel; a lost socket shows one error line", () => {
    const t = setup();
    t.backend();
    t.app({ type: "companion.ptt", action: "down" });
    t.app({ type: "companion.ptt", action: "cancel" });
    expect(JSON.parse(t.sent.at(-1) as string).type).toBe("companion.live.cancel");
    t.app({ type: "companion.ptt", action: "down" });
    t.server({ type: "companion.live.error", code: "x", message: "Polly cannot reach Google." });
    expect(t.state().captions.error).toBe("Polly cannot reach Google.");
  });

  it("with no backend answer yet, a key press shows a plain line", () => {
    const t = setup();
    t.app({ type: "companion.ptt", action: "down" });
    expect(t.state().captions.error).toMatch(/starting/);
  });
});
