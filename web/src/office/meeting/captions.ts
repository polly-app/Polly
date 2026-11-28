// Captions on the host's page (spec meeting-notes, spike choice B). While the host's agent is in
// and the transcript is on, the host's page hears the LiveKit mic of each person present who has
// not stopped captions (and not the agent floor's holder: the meeting voice already writes what
// they say), cuts it into spoken segments, gets the words from its own backend, and sends each line
// to the room as `caption`. The room passes it back as `caption-line` (agentBridge.ts writes it to
// the record). Guests' pages run none of this: their mic is in the call already.
//
//   LiveKit mic -> worklet -> 16 kHz PCM -> segmenter (energy gate) -> hearer (POST /hear) -> room
//
// The segmenter and the hearer are behind small interfaces, so tests use a fake hearer and feed
// PCM straight in.

import { captionTargets } from "../../shared/net";
import { createDownsampler } from "../hub/voice/pcm";
import { WORKLET } from "../hub/voice/voiceClient";
import { hubStore } from "../hub/hubStore";
import { presence, savedName, peers } from "../multiplayer/session";
import { micTrack, tapCaptions } from "../voice/lkSession";
import { agentRoom } from "./agentStore";
import { meetingApi } from "./meetingApi";
import { meetingBackend } from "./meetingBackend";
import { meetingStore } from "./meetingStore";

import { createSegmenter, pcmBase64, RATE, type Segment } from "./captionSegments";

export { createSegmenter, pcmBase64, RATE, SEGMENTS, type Segment, type SegmenterOptions } from "./captionSegments";

/** Turns a segment into words. The backend's, or a fake in tests. */
export interface CaptionHearer {
  hear(meetingId: string, speaker: string, name: string, pcm: Int16Array): Promise<string>;
}

export const backendHearer: CaptionHearer = {
  async hear(meetingId, speaker, name, pcm) {
    const out = await hubStore.request<{ text?: unknown }>("POST", `/meetings/${encodeURIComponent(meetingId)}/hear`, { speaker, name, pcm: pcmBase64(pcm), rate: RATE });
    return typeof out?.text === "string" ? out.text : "";
  },
};

let hearer: CaptionHearer = backendHearer;
export function setHearer(h: CaptionHearer): void {
  hearer = h;
}

/** What the captions moved this meeting (the spike's numbers, read in the end-to-end run). */
export const captionStats = { segments: 0, bytes: 0, lines: 0, failed: 0 };

// --- The host's page -------------------------------------------------------------------------

type Tap = { id: string; track: MediaStreamTrack; src: MediaStreamAudioSourceNode; node: AudioWorkletNode; seg: ReturnType<typeof createSegmenter> };

let ctx: AudioContext | null = null;
let sink: GainNode | null = null;
let ready: Promise<void> | null = null;
const taps = new Map<string, Tap>();
let timer: ReturnType<typeof setInterval> | null = null;
let inFlight = 0;
const MAX_IN_FLIGHT = 3;
const queue: { meetingId: string; speaker: string; seg: Segment }[] = [];

/** The meeting the taps, the queue and the counts belong to: a new meeting starts them clean. */
let current: string | null = null;
/** The meeting already told captions are failing (once per meeting), and the one the service refused outright. */
let noticeFor: string | null = null;
let refusedFor: string | null = null;

const me = (): string | null => presence.get().selfId;
const nameOf = (id: string): string => (id === me() ? savedName() || "Host" : (presence.get().people.find((p) => p.id === id)?.name ?? peers.get(id)?.name ?? "Someone"));

function audio(): AudioContext {
  // A closed context never runs again (and WebKit's "interrupted" one only on resume): a new one.
  if (!ctx || ctx.state === "closed") {
    ctx = new AudioContext();
    sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    ready = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })));
  }
  if (ctx.state !== "running") void ctx.resume().catch(() => undefined);
  return ctx;
}

/** The people this page should hear now (none unless it hosts with its backend and the transcript is on). */
export function wanted(): string[] {
  const view = meetingStore.get().view;
  if (!view || view.hostId !== me() || hubStore.get().status.source !== "backend") return [];
  if (view.endingAt !== null || meetingBackend.get().record?.captions?.ready === false || refusedFor === view.id) return [];
  return captionTargets(view, agentRoom.get().floor);
}

function drop(id: string) {
  const t = taps.get(id);
  if (!t) return;
  t.node.port.onmessage = null;
  t.src.disconnect();
  t.node.disconnect();
  taps.delete(id);
}

async function open(id: string, track: MediaStreamTrack) {
  const c = audio();
  await ready;
  // The track may have been replaced while the worklet loaded (a resubscribe, a reconnect).
  if (taps.has(id) || !wanted().includes(id) || micTrack(id) !== track || track.readyState === "ended") return;
  const src = new MediaStreamAudioSourceNode(c, { mediaStream: new MediaStream([track]) });
  const node = new AudioWorkletNode(c, "polly-mic");
  const down = createDownsampler(c.sampleRate, RATE);
  const seg = createSegmenter();
  node.port.onmessage = (m) => {
    const pcm = down(m.data as Float32Array);
    if (!pcm.length) return;
    for (const s of seg(pcm, Date.now())) send(id, s);
  };
  src.connect(node);
  node.connect(sink!);
  taps.set(id, { id, track, src, node, seg });
}

function send(speaker: string, seg: Segment) {
  const view = meetingStore.get().view;
  if (!view || !wanted().includes(speaker)) return;
  queue.push({ meetingId: view.id, speaker, seg });
  // A backlog means the service is slow: the oldest go.
  while (queue.length > 12) queue.shift();
  pump();
}

function pump() {
  while (inFlight < MAX_IN_FLIGHT && queue.length) {
    const job = queue.shift()!;
    inFlight++;
    captionStats.segments++;
    captionStats.bytes += job.seg.pcm.byteLength;
    hearer
      .hear(job.meetingId, job.speaker, nameOf(job.speaker), job.seg.pcm)
      .then((text) => {
        const view = meetingStore.get().view;
        if (!text.trim() || !view || view.id !== job.meetingId || !wanted().includes(job.speaker)) return;
        captionStats.lines++;
        meetingApi.caption(job.speaker, text, Math.round(job.seg.startMs));
      })
      .catch((error) => {
        captionStats.failed++;
        const msg = error instanceof Error ? error.message : String(error);
        if (captionStats.failed <= 3) console.warn("[meeting] a caption was not heard:", msg);
        // The host sees it once a meeting, in the HUD's notice line; a refused key stops sending.
        if (meetingStore.get().view?.id === job.meetingId && noticeFor !== job.meetingId) {
          noticeFor = job.meetingId;
          meetingStore.set({ notice: msg.startsWith("Captions") ? msg : `Captions aren't working: ${msg}` });
        }
        if (/\((401|403|404)\)/.test(msg)) {
          refusedFor = job.meetingId;
          queue.length = 0;
        }
      })
      .finally(() => {
        inFlight--;
        pump();
      });
  }
}

/** Brings the taps in line with who should be heard (and their tracks). */
export function reconcile(): void {
  // A new meeting (or none): nothing of the last one carries over.
  const mid = meetingStore.get().view?.id ?? null;
  if (mid !== current) {
    current = mid;
    for (const id of [...taps.keys()]) drop(id);
    queue.length = 0;
    Object.assign(captionStats, { segments: 0, bytes: 0, lines: 0, failed: 0 });
    noticeFor = null;
    refusedFor = null;
  }
  const want = wanted();
  tapCaptions(want);
  for (const id of [...taps.keys()]) if (!want.includes(id)) drop(id);
  for (const id of want) {
    const track = micTrack(id);
    const t = taps.get(id);
    if (t && (t.track !== track || t.track.readyState === "ended")) drop(id);
    if (track && !taps.has(id)) void open(id, track);
  }
  if (!want.length && queue.length) queue.length = 0;
}

/** Starts the host's caption source (does nothing on a page that never hosts). Safe to call twice. */
export function startCaptions(): void {
  if (timer) return;
  const kick = () => reconcile();
  meetingStore.subscribe(kick);
  agentRoom.subscribe(kick);
  meetingBackend.subscribe(kick);
  // Tracks come and go with subscriptions: look again twice a second.
  timer = setInterval(kick, 500);
}
