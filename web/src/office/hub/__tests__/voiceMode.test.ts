// Voice mode (spec voice-mode): the caption clock, the chat's record of a call, answers by voice,
// and the mic going quiet when muted.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Activity } from "../../agents/types";
import { blocks } from "../chat/agui";
import type { ChatItem } from "../chat/chatModel";
import { readEvent } from "../engineShapes";
import { applyEvent, EMPTY_HUB } from "../hubState";
import { callTime, SECONDS_PER_WORD, splitCaption, spokenWords, workText } from "../voice/captionClock";
import { startVoice } from "../voice/voiceClient";

describe("caption clock", () => {
  it("marks no word before the audio and every word once it has played", () => {
    expect(spokenWords(6, null, 5)).toBe(0);
    expect(spokenWords(6, { start: 10, end: 13 }, 9)).toBe(0);
    expect(spokenWords(6, { start: 10, end: 13 }, 13.1)).toBe(6);
  });

  it("follows the audio, never faster than a speaking pace", () => {
    // Three seconds of audio for six words: half way through, three words.
    expect(spokenWords(6, { start: 10, end: 13 }, 11.5)).toBe(3);
    // The whole sentence arrived with a second of audio: paced, not all at once.
    const total = 20;
    const n = spokenWords(total, { start: 0, end: 1 }, 0.9);
    expect(n).toBe(Math.floor((0.9 / (total * SECONDS_PER_WORD)) * total));
    expect(n).toBeLessThan(5);
  });

  it("splits the caption into said and ahead", () => {
    expect(splitCaption("Rhea finished the research", 2)).toEqual({ said: "Rhea finished", ahead: "the research" });
    expect(splitCaption("  one   two ", 9)).toEqual({ said: "one two", ahead: "" });
  });

  it("shows the call time and the work line in words", () => {
    expect(callTime(7_000)).toBe("0:07");
    expect(callTime(102_000)).toBe("1:42");
    expect(callTime(3_725_000)).toBe("1:02:05");
    const now = 1_000_000;
    expect(workText({ line: "working", who: "Chief", since: (now - 38_000) / 1000 }, now)).toBe("Chief is working · 0:38");
    expect(workText({ line: "waiting", who: "Chief" })).toBe("Waiting for your answer");
    expect(workText({ line: "reconnecting" })).toBe("Reconnecting");
    expect(workText(null)).toBe("");
  });
});

describe("the chat's record of a call", () => {
  const call = (id: string, title: string, ts: number, extra: Partial<Activity> = {}): ChatItem => ({
    kind: "activity",
    ts,
    activity: { id, kind: "call", title, status: "done", detail: "", files: [], ts, ...extra },
  });
  const message = (id: string, role: "user" | "agent", text: string, ts: number, via?: string): ChatItem => ({
    kind: "message",
    ts,
    message: { id, role, text, streaming: false, ts, ...(via ? { via } : {}) },
  });

  it("draws dividers, folds the lines under the end, and labels what the voice passed on", () => {
    const out = blocks([
      call("call-1-start", "started", 100),
      message("m1", "user", "Research three competitors.", 101, "voice"),
      message("m2", "agent", "On it.", 102),
      message("m3", "user", "Typed one.", 103),
      call("call-1-end", "ended", 200, { minutes: 1, lines: [{ role: "you", text: "Research three competitors", ts: 101 }] }),
    ]);
    expect(out.map((b) => b.kind)).toEqual(["call", "user", "reply", "user", "call"]);
    const [start, said, , typed, end] = out;
    expect(start).toMatchObject({ kind: "call", which: "started", ts: 100 });
    expect(said).toMatchObject({ kind: "user", said: "voice" });
    expect(typed).not.toHaveProperty("said");
    expect(end).toMatchObject({ kind: "call", which: "ended", minutes: 1, lines: [{ role: "you" }] });
  });

  it("labels what Polly in the notch handed over", () => {
    const out = blocks([message("m1", "user", "Bug report: Checkout button does nothing", 101, "companion"), message("m2", "agent", "Rhea is on it.", 102)]);
    expect(out[0]).toMatchObject({ kind: "user", said: "companion" });
  });
});

describe("answers by voice", () => {
  it("are remembered for the chat, clicks are not", () => {
    const approval = { id: "ap1", agentId: "rhea", kind: "approval" as const, title: "Open 3 websites?", detail: "", options: [], createdAt: 1 };
    const asked = applyEvent(EMPTY_HUB, { type: "approval.requested", approval });
    const clicked = applyEvent(asked, { type: "approval.resolved", approvalId: "ap1", decision: "once" });
    expect(clicked.approvals).toEqual([]);
    expect(clicked.answered ?? []).toEqual([]);
    const event = readEvent({ type: "approval.resolved", id: "ap1", decision: "allow", by: "voice", label: "Allow once" });
    expect(event).toMatchObject({ by: "voice", label: "Allow once" });
    const byVoice = applyEvent(asked, event!);
    expect(byVoice.answered).toMatchObject([{ approvalId: "ap1", agentId: "rhea", label: "Allow once" }]);
  });

  it("call entries do not become the agent's activity line", () => {
    expect(readEvent({ type: "agent.activity", agentId: "rhea", activity: { kind: "call", title: "started" } })).toBeNull();
  });
});

describe("mute mic", () => {
  const sent: unknown[] = [];
  let port: { onmessage: ((m: { data: Float32Array }) => void) | null };

  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    binaryType = "";
    onmessage: ((m: { data: string | ArrayBuffer }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      sockets.push(this);
    }
    send(data: unknown) {
      sent.push(data);
    }
    close() {}
  }
  const sockets: FakeSocket[] = [];
  const node = () => ({ connect: (x: unknown) => x ?? node(), gain: { value: 1 } });

  beforeEach(() => {
    sent.length = 0;
    sockets.length = 0;
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("URL", { createObjectURL: () => "blob:x" });
    vi.stubGlobal("Blob", class {});
    vi.stubGlobal(
      "AudioContext",
      class {
        sampleRate = 16000;
        state = "running";
        currentTime = 0;
        destination = {};
        audioWorklet = { addModule: async () => {} };
        createGain = node;
        createMediaStreamSource = () => ({ connect: () => {} });
        close = async () => {};
      },
    );
    vi.stubGlobal(
      "AudioWorkletNode",
      class {
        port = { onmessage: null };
        constructor() {
          port = this.port;
        }
        connect() {
          return { connect: () => {} };
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("posts no frames while muted and tells the backend once", async () => {
    const line = await startVoice("ws://x", { event: () => {}, closed: () => {} });
    sockets[0].onmessage?.({ data: JSON.stringify({ type: "voice.ready", agentId: "a", agentName: "A", inputRate: 16000, outputRate: 24000 }) });
    const frame = () => port.onmessage?.({ data: new Float32Array(320) });
    frame();
    const binary = () => sent.filter((d) => d instanceof ArrayBuffer).length;
    expect(binary()).toBe(1);
    line.muteMic(true);
    line.muteMic(true);
    frame();
    frame();
    expect(binary()).toBe(1);
    expect(sent.filter((d) => typeof d === "string").map((d) => JSON.parse(d as string))).toEqual([{ type: "voice.mute", mic: true }]);
    line.muteMic(false);
    frame();
    expect(binary()).toBe(2);
  });
});
