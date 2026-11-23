import { describe, expect, it, vi } from "vitest";
import { createAudioOut, type AudioLike } from "../audioOut";
import { emptyCaptions, MAX_LINES, reduceCaptions, type LiveEvent } from "../captions";
import { createLiveClient, type SocketLike } from "../client";

const ev = (e: LiveEvent) => e;

function fakeAudio() {
  const started: number[] = [];
  const stopped: number[] = [];
  let id = 0;
  const ctx: AudioLike = {
    currentTime: 1,
    destination: {},
    createBuffer: (_c, length, rate) => ({ duration: length / rate, getChannelData: () => new Float32Array(length) }),
    createBufferSource: () => {
      const n = id++;
      return {
        buffer: null,
        connect() {},
        start: (at: number) => void started.push(at),
        stop: () => void stopped.push(n),
        onended: null,
      };
    },
  };
  return { ctx, started, stopped };
}

function fakeSocket() {
  const sent: unknown[] = [];
  const socket: SocketLike = {
    readyState: 0,
    binaryType: "",
    send: (d) => void sent.push(d),
    close: vi.fn(),
    onmessage: null,
    onclose: null,
    onerror: null,
    onopen: null,
  };
  const open = () => {
    socket.readyState = 1;
    socket.onopen?.();
  };
  return { socket, sent, open };
}

describe("captions", () => {
  it("joins one speaker's fragments into one line and keeps the last few", () => {
    let c = reduceCaptions(emptyCaptions, ev({ type: "companion.live.state", state: "listening" }));
    c = reduceCaptions(c, ev({ type: "companion.live.transcript", role: "user", text: "what is " }));
    c = reduceCaptions(c, ev({ type: "companion.live.transcript", role: "user", text: "this" }));
    expect(c.lines).toEqual([{ role: "user", text: "what is this" }]);
    for (let i = 0; i < 6; i++) c = reduceCaptions(c, ev({ type: "companion.live.step", text: `step ${i}` }));
    expect(c.lines).toHaveLength(MAX_LINES);
    expect(c.lines.at(-1)).toEqual({ role: "step", text: "step 5" });
  });

  it("shows one error line and folds; the next turn starts clean", () => {
    let c = reduceCaptions(emptyCaptions, ev({ type: "companion.live.error", code: "no_key", message: "Add a Gemini API key in Settings to talk." }));
    expect(c).toEqual({ lines: [], error: "Add a Gemini API key in Settings to talk.", open: false });
    c = reduceCaptions(c, ev({ type: "companion.live.state", state: "listening" }));
    expect(c.open).toBe(true);
  });

  it("closed folds without losing the lines", () => {
    let c = reduceCaptions(emptyCaptions, ev({ type: "companion.live.transcript", role: "voice", text: "Hi" }));
    c = reduceCaptions(c, ev({ type: "companion.live.closed" }));
    expect(c.open).toBe(false);
    expect(c.lines).toEqual([{ role: "polly", text: "Hi" }]);
  });
});

describe("audio out", () => {
  it("queues chunks back to back and flush stops them", () => {
    const { ctx, started, stopped } = fakeAudio();
    const out = createAudioOut(ctx, 24000);
    const chunk = new Int16Array(2400).buffer; // 0.1 s
    out.play(chunk);
    out.play(chunk);
    expect(started[0]).toBeCloseTo(1.04);
    expect(started[1]).toBeCloseTo(1.14);
    out.flush();
    expect(stopped).toHaveLength(2);
    expect(out.queued).toBe(0);
    out.play(new ArrayBuffer(0)); // nothing to play
    expect(started).toHaveLength(2);
  });
});

describe("live client", () => {
  const setup = () => {
    const s = fakeSocket();
    const audio = fakeAudio();
    const caps = vi.fn();
    const client = createLiveClient({ url: "ws://x/companion/live?token=t", audio: audio.ctx, onCaptions: caps, connect: () => s.socket });
    return { ...s, audio, caps, client };
  };

  it("holds frames until the socket opens, then sends them in order", () => {
    const { client, sent, open } = setup();
    client.keyDown();
    client.keyUp();
    expect(sent).toEqual([]);
    open();
    expect(sent.map((f) => JSON.parse(f as string).type)).toEqual(["companion.live.keydown", "companion.live.keyup"]);
  });

  it("sends microphone audio only to an open socket", () => {
    const { client, sent, open } = setup();
    client.sendAudio(new ArrayBuffer(4)); // no socket yet: dropped
    client.keyDown();
    open();
    const pcm = new ArrayBuffer(8);
    client.sendAudio(pcm);
    expect(sent.at(-1)).toBe(pcm);
    expect(sent).toHaveLength(2);
  });

  it("plays speech frames, shows transcripts, and Esc flushes and cancels", () => {
    const { client, socket, sent, open, caps, audio } = setup();
    client.keyDown();
    open();
    socket.onmessage?.({ data: new Int16Array(240).buffer });
    expect(audio.started).toHaveLength(1);
    socket.onmessage?.({ data: JSON.stringify({ type: "companion.live.transcript", role: "voice", text: "Hello" }) });
    expect(caps).toHaveBeenLastCalledWith(expect.objectContaining({ lines: [{ role: "polly", text: "Hello" }] }));
    client.cancel();
    expect(audio.stopped).toHaveLength(1);
    expect(JSON.parse(sent.at(-1) as string).type).toBe("companion.live.cancel");
  });

  it("a refused or lost socket is one plain line", () => {
    const { client, socket, caps } = setup();
    client.keyDown();
    socket.onclose?.();
    expect(caps).toHaveBeenLastCalledWith({ lines: [], error: "Polly lost the connection.", open: false });
  });

  it("keeps the backend's own error line when the socket closes after it", () => {
    const { client, socket, open, caps } = setup();
    client.keyDown();
    open();
    socket.onmessage?.({ data: JSON.stringify({ type: "companion.live.error", code: "no_network", message: "Polly cannot reach Google." }) });
    socket.onclose?.();
    expect(caps).toHaveBeenLastCalledWith(expect.objectContaining({ error: "Polly cannot reach Google." }));
  });

  it("stop tells the backend and closes", () => {
    const { client, socket, sent, open } = setup();
    client.keyDown();
    open();
    client.stop();
    expect(JSON.parse(sent.at(-1) as string).type).toBe("companion.live.stop");
    expect(socket.close).toHaveBeenCalled();
  });
});
