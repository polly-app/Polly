// The meeting agent's voice on the host's page (spec meeting-agent-voice). Only this page talks to
// the host's backend; everyone else just holds the floor and talks into LiveKit, as they do anyway
// in the hall.
//
//   floor taken    open (or reuse) `/voice?mode=meeting`, tell it who talks (`voice.context`),
//                  start the turn (`voice.activity on`), and feed it the holder's LiveKit mic
//                  (the host's own mic when the host holds it) as 16 kHz PCM
//   floor let go   stop feeding, end the turn (`voice.activity off`)
//   speech         24 kHz PCM from the socket, queued into one Web Audio chain: published as the
//                  `agent` track for the hall, and played here for the host while present
//   a new holder   while the agent speaks: its speech stops at once, here and in the room; and
//                  while anyone holds the floor nothing is said over them
//   lines          each finished line into the meeting chat: `agent-heard` for the person,
//                  `agent-say { voice }` for the agent
//   quiet          30 s with nobody holding and nothing being said: the socket closes
//
// The agent's tag words go out from here too, so the session's words ("Putting up a timeline")
// and the voice's ("Speaking", "Thinking") never fight; "Listening" everyone works out from the
// floor. Whether the agent can talk at all (a Gemini key in the host's Settings) rides on its face
// (`voice`), so every T hint can say what is missing.

import { createDownsampler, pcm16ToFloat } from "../hub/voice/pcm";
import { WORKLET } from "../hub/voice/voiceClient";
import { agentGender } from "../hub/avatars";
import { hubStore } from "../hub/hubStore";
import { peers, presence, savedName } from "../multiplayer/session";
import { micTrack, publishAgentVoice, tapMic, unpublishAgentVoice } from "../voice/lkSession";
import { hostAgentWords, type VoicePhase } from "./agentRules";
import { agentRoom } from "./agentStore";
import { setSessionWordsSink } from "./agentBridge";
import { meetingApi } from "./meetingApi";
import { meetingBackend } from "./meetingBackend";
import { isPresent } from "./meetingRules";
import { meetingStore } from "./meetingStore";

/**
 * With nobody holding the floor and nothing said this long, the live session closes. It opens
 * again quietly ahead of the next ask (`warm`), so holding T does not wait for a handshake.
 */
export const QUIET_CLOSE_MS = 5 * 60_000;
/** A socket that closes before it is ready (or drops while someone holds T) is tried again: this many times, then "Couldn't connect". */
const OPEN_RETRIES = 3;
/** How long "Couldn't connect" stays on the agent's tag before it rests again. */
const FAILED_SHOW_MS = 8000;
/** The mic heard while the voice opens is kept (up to this long) and sent once it is ready, so the first words are not lost. */
const EARLY_AUDIO_MS = 15_000;
/** How often a tap looks again for a holder's mic that is not there yet (they are still unmuting). */
const TAP_RETRY_MS = 150;

type Frame = Record<string, unknown> & { type: string };

const me = (): string | null => presence.get().selfId;
const nameOf = (id: string): string => (id === me() ? savedName() || "Host" : (presence.get().people.find((p) => p.id === id)?.name ?? peers.get(id)?.name ?? "Someone"));
const hosting = (): boolean => {
  const v = meetingStore.get().view;
  return !!v?.agent && v.hostId === me() && hubStore.get().status.source === "backend";
};

// --- Audio: one context for the tap and the speech ----------------------------------------------

let ctx: AudioContext | null = null;
let worklet: Promise<void> | null = null;
let speech: GainNode | null = null;
let hostEar: GainNode | null = null;
let out: MediaStreamAudioDestinationNode | null = null;
let playAt = 0;
const playing = new Set<AudioBufferSourceNode>();

function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    speech = ctx.createGain();
    hostEar = ctx.createGain();
    out = ctx.createMediaStreamDestination();
    speech.connect(out);
    speech.connect(hostEar).connect(ctx.destination);
    worklet = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" })));
  }
  // WebKit starts a context made without a gesture suspended; resume() lets it run (spike, task 1).
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  return ctx;
}

/** The host hears the agent like everyone in the hall: while present there. */
function setHostEar() {
  const v = meetingStore.get().view;
  if (hostEar) hostEar.gain.value = v && isPresent(v, me()) ? 1 : 0;
}

function play(bytes: ArrayBuffer) {
  const c = audio();
  const samples = pcm16ToFloat(bytes);
  if (!samples.length || !speech) return;
  const buffer = c.createBuffer(1, samples.length, outputRate);
  buffer.getChannelData(0).set(samples);
  const node = c.createBufferSource();
  node.buffer = buffer;
  node.connect(speech);
  playAt = Math.max(playAt, c.currentTime + 0.05);
  node.start(playAt);
  playAt += buffer.duration;
  playing.add(node);
  node.onended = () => {
    playing.delete(node);
    if (!playing.size) words();
  };
  if (out) void publishAgentVoice(out.stream.getAudioTracks()[0]);
  words();
}

/** Stops the agent's speech now (a new holder cut in, or Gemini said it was interrupted). */
function cut() {
  playing.forEach((n) => n.stop());
  playing.clear();
  playAt = 0;
  words();
}

// --- The tap: a person's mic into the socket ------------------------------------------------------

let tap: { id: string; track: MediaStreamTrack; src: MediaStreamAudioSourceNode; node: AudioWorkletNode; own: MediaStream | null } | null = null;
let tapTimer: ReturnType<typeof setTimeout> | null = null;

async function startTap(id: string) {
  stopTap();
  tapMic(id);
  const c = audio();
  const attempt = async (): Promise<void> => {
    if (holder !== id) return;
    let track = micTrack(id);
    let own: MediaStream | null = null;
    // The host alone in the hall has no call: its own mic straight from the page.
    if (!track && id === me() && navigator.mediaDevices?.getUserMedia) {
      own = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(() => null);
      track = own?.getAudioTracks()[0] ?? null;
    }
    if (holder !== id) return own?.getTracks().forEach((t) => t.stop());
    if (!track) {
      tapTimer = setTimeout(() => void attempt(), TAP_RETRY_MS);
      return;
    }
    await worklet;
    if (holder !== id) return own?.getTracks().forEach((t) => t.stop());
    const src = new MediaStreamAudioSourceNode(c, { mediaStream: new MediaStream([track]) });
    const node = new AudioWorkletNode(c, "polly-mic");
    const down = createDownsampler(c.sampleRate, inputRate);
    node.port.onmessage = (m) => {
      const pcm = down(m.data as Float32Array);
      if (!pcm.length) return;
      if (ws && ws.readyState === WebSocket.OPEN && ready) ws.send(pcm.buffer as ArrayBuffer);
      else if (ws) keepEarly(pcm);
    };
    src.connect(node);
    // The worklet has no output; a silent route keeps it pulled.
    const mute = c.createGain();
    mute.gain.value = 0;
    node.connect(mute).connect(c.destination);
    tap = { id, track, src, node, own };
  };
  await attempt();
}

function stopTap() {
  if (tapTimer) clearTimeout(tapTimer);
  tapTimer = null;
  if (tap) {
    tap.src.disconnect();
    tap.node.port.onmessage = null;
    tap.node.disconnect();
    tap.own?.getTracks().forEach((t) => t.stop());
  }
  tap = null;
  tapMic(null);
}

// --- The socket ---------------------------------------------------------------------------------

let ws: WebSocket | null = null;
let ready = false;
let inputRate = 16000;
let outputRate = 24000;
/** Frames waiting for `voice.ready` (the turn and who talks). */
let queued: Frame[] = [];
/** The backend's state: listening, thinking or speaking (sending audio). */
let backend: VoicePhase = "off";
/** Speech from a turn that was cut off is dropped until the backend's turn moves on. */
let dropping = false;
let holder: string | null = null;
let lastActive = 0;
let session = { words: "", busy: false };
let wordsSent = "";
/** Opens in a row that failed before `voice.ready` (reset by a ready socket). */
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let failedTimer: ReturnType<typeof setTimeout> | null = null;
/** Closed on purpose (quiet, not hosting): no retry. */
let closing = false;
/** Mic audio held while the socket opens. */
let early: Int16Array[] = [];
let earlySamples = 0;

function keepEarly(pcm: Int16Array) {
  early.push(pcm);
  earlySamples += pcm.length;
  while (earlySamples > (inputRate * EARLY_AUDIO_MS) / 1000 && early.length) earlySamples -= early.shift()!.length;
}

function send(frame: Frame) {
  if (ws && ws.readyState === WebSocket.OPEN && ready) ws.send(JSON.stringify(frame));
  else queued = [...queued.filter((f) => f.type !== frame.type), frame];
}

function urlFor(meetingId: string, agentId: string): string | null {
  const base = hubStore.source()?.voiceUrl(agentId);
  // The agent's voice matches its character: a woman's voice for a woman, a man's for a man.
  const agent = hubStore.get().data.agents.find((a) => a.id === agentId);
  const voice = agent ? `&voice=${agentGender(agent)}` : "";
  return base ? `${base}&mode=meeting&meetingId=${encodeURIComponent(meetingId)}${voice}` : null;
}

function open() {
  if (ws) return;
  const view = meetingStore.get().view;
  const agentId = meetingBackend.get().record?.agentId;
  if (!view || !agentId) return;
  const url = urlFor(view.id, agentId);
  if (!url) return;
  audio();
  const sock = new WebSocket(url);
  sock.binaryType = "arraybuffer";
  ws = sock;
  ready = false;
  closing = false;
  backend = "connecting";
  if (failedTimer) clearTimeout(failedTimer);
  failedTimer = null;
  words();
  sock.onmessage = (m) => {
    if (ws !== sock) return;
    lastActive = Date.now();
    if (typeof m.data !== "string") {
      // Nothing is said over someone holding the floor (an answer that arrives then is dropped; its
      // words still reach the chat), nor what is left of a turn that was cut off.
      if (!dropping && !holder) play(m.data as ArrayBuffer);
      return;
    }
    let e: Frame;
    try {
      e = JSON.parse(m.data) as Frame;
    } catch {
      return;
    }
    onFrame(e);
  };
  sock.onclose = () => ws === sock && closed();
  sock.onerror = () => ws === sock && closed();
}

function onFrame(e: Frame) {
  switch (e.type) {
    case "voice.ready": {
      ready = true;
      failures = 0;
      inputRate = typeof e.inputRate === "number" ? e.inputRate : inputRate;
      outputRate = typeof e.outputRate === "number" ? e.outputRate : outputRate;
      const waiting = queued;
      queued = [];
      waiting.forEach(send);
      // What the holder said while it opened, then the live mic.
      const held = early;
      early = [];
      earlySamples = 0;
      if (holder && ws?.readyState === WebSocket.OPEN) for (const pcm of held) ws.send(pcm.buffer as ArrayBuffer);
      if (backend === "connecting") backend = "listening";
      words();
      return;
    }
    case "voice.state": {
      const s = e.state;
      if (s === "connecting" && !ready) {
        backend = "connecting";
        words();
      } else if (s === "listening" || s === "thinking" || s === "speaking") {
        backend = s;
        // The cut-off turn is over once the backend moves on from it.
        if (s !== "speaking") dropping = false;
        words();
      }
      return;
    }
    case "voice.interrupted":
      cut();
      dropping = false;
      return;
    case "voice.line": {
      const text = typeof e.text === "string" ? e.text.trim() : "";
      if (!text) return;
      if (e.role === "user" && typeof e.from === "string" && e.from) meetingApi.heard(e.from, text);
      else if (e.role === "voice" && !sameAsAnswer(text)) meetingApi.agentSay(text, "", true);
      return;
    }
    case "voice.error": {
      // The backend already tried the live session three times: the close that follows is final.
      failures = OPEN_RETRIES;
      if (e.code === "no_key") {
        closing = true;
        setVoiceReady(false);
      } else agentRoom.set({ note: `${meetingStore.get().view?.agent?.name ?? "The agent"}'s voice stopped: ${typeof e.message === "string" ? e.message : "the host's app did not answer"}` });
      return;
    }
  }
}

/** A spoken line that only repeats the written answer just above it in the chat is left out. */
function sameAsAnswer(text: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const last = [...agentRoom.get().chat].reverse().find((l) => l.kind === "agent" && !l.voice);
  return !!last && plain(last.text) === plain(text);
}

function closed() {
  const wasReady = ready;
  const meant = closing;
  ws = null;
  ready = false;
  backend = "off";
  dropping = false;
  cut();
  void unpublishAgentVoice();
  closing = false;
  if (meant || !hosting()) {
    queued = [];
    early = [];
    earlySamples = 0;
    stopTap();
    words();
    return;
  }
  // Not meant: the handshake failed, or the session dropped (Gemini's session limit, the network).
  // Someone holding T keeps their place: the socket opens again and gets their turn and words.
  if (!wasReady) failures++;
  if (failures >= OPEN_RETRIES) {
    failures = 0;
    queued = [];
    early = [];
    earlySamples = 0;
    stopTap();
    backend = "failed";
    words();
    if (failedTimer) clearTimeout(failedTimer);
    failedTimer = setTimeout(() => {
      failedTimer = null;
      if (backend === "failed") backend = "off";
      words();
    }, FAILED_SHOW_MS);
    return;
  }
  words();
  if (!holder) queued = [];
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!hosting() || ws) return;
    // A hold still on: open again with its turn; otherwise a warm session for the next ask.
    if (holder) {
      open();
      send({ type: "voice.context", talker: { id: holder, name: nameOf(holder) } });
      send({ type: "voice.activity", on: true });
    } else warm();
  }, 600 * 2 ** failures);
}

function close() {
  const sock = ws;
  if (!sock) return;
  closing = true;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify({ type: "voice.stop" }));
  sock.close();
  closed();
}

/** Opens the voice ahead of the first ask, once the agent is in with a voice: T then answers in a moment. */
function warm() {
  if (ws || !hosting() || voiceReady !== true || backend === "failed") return;
  if (!meetingStore.get().view?.agent?.voice || !meetingBackend.get().record?.agentId) return;
  lastActive = Date.now();
  open();
}

// --- Words on the agent's tag --------------------------------------------------------------------

function phase(): VoicePhase {
  if (playing.size > 0) return "speaking";
  return backend === "speaking" ? "listening" : backend;
}

function words() {
  if (!hosting()) return;
  const w = hostAgentWords(phase(), session, holder !== null);
  if (w === wordsSent) return;
  wordsSent = w;
  meetingApi.agentState(w);
}

/** The meeting session's own words (agentBridge.ts forwards them here). */
export function sessionWords(text: string, busy: boolean): void {
  session = { words: text, busy };
  words();
}

// --- Whether the agent can talk ------------------------------------------------------------------

let voiceReady: boolean | null = null;

function setVoiceReady(ok: boolean) {
  voiceReady = ok;
  const agent = meetingStore.get().view?.agent;
  if (hosting() && agent && agent.voice !== ok) meetingApi.bringAgent({ name: agent.name, look: agent.look, voice: ok });
}

/** Asks the host's backend whether voice is set up (a key, or a finished Google Cloud setup). */
export async function checkVoice(): Promise<boolean> {
  const source = hubStore.source();
  if (!source || hubStore.get().status.source !== "backend" || !source.voiceUrl("x")) {
    voiceReady = false;
    return false;
  }
  try {
    const s = await source.voiceSettings();
    setVoiceReady(!!(s.ready ?? s.hasKey));
  } catch {
    setVoiceReady(false);
  }
  return voiceReady ?? false;
}

/** The face to bring the agent in with (BriefPanel), its voice as last checked. */
export const voiceFace = (name: string, look: string) => ({ name, look, voice: voiceReady === true });

// --- The floor drives it all ---------------------------------------------------------------------

function onFloor() {
  const next = hosting() ? agentRoom.get().floor : null;
  if (next === holder) return;
  const was = holder;
  holder = next;
  lastActive = Date.now();
  if (was) {
    stopTap();
    send({ type: "voice.activity", on: false });
  }
  if (!next) return;
  // A hold after "Couldn't connect" tries again from the start.
  if (backend === "failed") {
    backend = "off";
    failures = 0;
  }
  open();
  words();
  // Holding the floor while the agent speaks cuts it off at once, for everyone.
  if (playing.size > 0 || backend === "speaking") {
    cut();
    dropping = backend === "speaking";
  }
  send({ type: "voice.context", talker: { id: next, name: nameOf(next) } });
  send({ type: "voice.activity", on: true });
  void startTap(next);
}

function onView() {
  setHostEar();
  if (!hosting()) {
    if (ws) close();
    holder = null;
    stopTap();
    wordsSent = "";
    return;
  }
  if (voiceReady === null) void checkVoice().then(() => warm());
  onFloor();
  warm();
}

let started = false;
/** Wires the host's side. Safe to call more than once; it does nothing on a page that never hosts. */
export function startAgentVoiceHost(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  setSessionWordsSink(sessionWords);
  meetingStore.subscribe(onView);
  hubStore.subscribe(onView);
  meetingBackend.subscribe(onView);
  agentRoom.subscribe(onFloor);
  // A gesture lets a suspended context run (Chrome needs one; WebKit's resume() works without).
  const wake = () => ctx?.state === "suspended" && void ctx.resume().catch(() => undefined);
  addEventListener("pointerdown", wake, true);
  addEventListener("keydown", wake, true);
  // A key added in Settings, or the window coming back: check again.
  addEventListener("focus", () => hosting() && void checkVoice());
  setInterval(() => {
    if (hosting()) void checkVoice();
  }, 20_000);
  // Quiet for a while: close the live session (it opens again quietly on the next view or hold).
  setInterval(() => {
    if (ws && !holder && playing.size === 0 && backend !== "thinking" && Date.now() - lastActive > QUIET_CLOSE_MS) close();
  }, 1000);
}

/** A read-only look for tests and the console. */
export function debugAgentVoice() {
  return { open: !!ws, ready, backend, phase: phase(), holder, tapping: tap?.id ?? null, playing: playing.size, dropping, voiceReady, words: wordsSent, ctx: ctx?.state ?? null };
}
