// The office call: one LiveKit room per shared office (room name = invite code), driven by the
// pure hearing rules at 10 Hz. Media only; who hears whom is decided here, from presence.
//
// Each tick:
//   presence (my place, peers' interpolated places) -> hearing() -> linkStep()
//   -> connect / disconnect, mic subscriptions and eased volumes, the nearest 8 camera bubbles at
//      the low simulcast layer, and the holder's screen while I am in the boardroom.
//
// Tokens: `lk-ticket` over the presence socket, then `POST /livekit/token` on the Worker. The
// LiveKit secret never reaches the page. Nothing subscribes on its own (`autoSubscribe: false`).

import { type LocalTrackPublication, type Participant, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication, Room, RoomEvent, Track, VideoPresets, VideoQuality } from "livekit-client";
import type { VoiceServerMessage } from "../../shared/net";
import { playerPose } from "../explore/Explorer";
import { voiceStore } from "../hub/voice/voiceStore";
import { hqWorldToLocal } from "../interior/hqFrame";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { serverUrl } from "../multiplayer/config";
import { INTERP_DELAY_MS, sample, serverNow } from "../multiplayer/interp";
import { clock, onVoiceMessage, peers, presence, sendVoice } from "../multiplayer/session";
import { spaceFor } from "../multiplayer/space";
import { BOARDROOM, type Boardroom, hearing, inBoardroom, LINK_START, type LinkState, linkStep, type PeerPlace, type Place } from "./hearing";
import { type AgentMute, agentHoldsMic, agentMuteStep, easeGain, pickCameras, toggleMute as toggleMuteRule } from "./mix";
import { bumpMedia, media, sameSet, voiceRoom } from "./voiceRoomStore";

export const TICK_MS = 100;
const TICKET_TIMEOUT_MS = 5000;
const MAX_BACKOFF_MS = 15_000;
/** Screen share: 720p, 15 fps, about 1 Mbps (the Build plan's 50 GB a month, design.md). */
const SHARE = { width: 1280, height: 720, frameRate: 15, maxBitrate: 1_000_000 } as const;

export const BOARD: Boardroom = { building: BOARDROOM.building, level: BOARDROOM.level, rect: BOARDROOM.rect, toLocal: hqWorldToLocal };

export const myPlace = (): Place => ({
  p: [playerPose.x, playerPose.y, playerPose.z],
  sp: spaceFor(interiorSession.active, interiorStore.get().building, interiorSession.level),
});

/** Peers drawn where RemotePeople draws them (the interpolated pose), skipping those with no state yet. */
export function peerPlaces(): PeerPlace[] {
  const t = serverNow(clock, performance.now()) - INTERP_DELAY_MS;
  const out: PeerPlace[] = [];
  for (const lp of peers.values()) {
    const v = sample(lp.track, t);
    if (v) out.push({ id: lp.id, p: [v.x, v.y, v.z], sp: v.sp });
  }
  return out;
}

const nameOf = (id: string): string => presence.get().people.find((p) => p.id === id)?.name ?? "Someone";

// --- state -----------------------------------------------------------------------------------------

let room: Room | null = null;
let connecting = false;
let link: LinkState = LINK_START;
let subscribed = new Set<string>();
const gains = new Map<string, number>();
let lastTick = 0;
let retryAt = 0;
let backoff = 1000;
let mic: AgentMute = { muted: true, saved: null };
let ticketWaiter: ((ticket: string | null) => void) | null = null;
let claimWaiter: ((holder: string | null) => void) | null = null;
let shareTrack: MediaStreamTrack | null = null;
let sharePub: LocalTrackPublication | null = null;
const audioEls = new Map<string, HTMLMediaElement[]>();

const selfId = () => presence.get().selfId;

// --- room messages --------------------------------------------------------------------------------

function onRoomMessage(msg: VoiceServerMessage) {
  if (msg.t === "lk-ticket") {
    ticketWaiter?.(msg.ticket);
    ticketWaiter = null;
    return;
  }
  const was = voiceRoom.get().shareHolder;
  voiceRoom.set({ shareHolder: msg.holder });
  if (claimWaiter) {
    claimWaiter(msg.holder);
    claimWaiter = null;
  }
  // Someone else holds it now (or nobody): my share, if any, is over.
  if (msg.holder !== selfId() && voiceRoom.get().sharing) void stopShare(false);
  if (msg.holder !== was) {
    if (!msg.holder) {
      if (media.screen && !voiceRoom.get().sharing) media.screen = null;
      voiceRoom.set({ theater: "off" });
      bumpMedia();
    }
  }
}

function askTicket(): Promise<string | null> {
  return new Promise((resolve) => {
    ticketWaiter?.(null);
    ticketWaiter = resolve;
    if (!sendVoice({ t: "lk-ticket" })) {
      ticketWaiter = null;
      resolve(null);
      return;
    }
    setTimeout(() => {
      if (ticketWaiter === resolve) {
        ticketWaiter = null;
        resolve(null);
      }
    }, TICKET_TIMEOUT_MS);
  });
}

// --- connect / disconnect -------------------------------------------------------------------------

async function connect(code: string) {
  connecting = true;
  voiceRoom.set({ status: "connecting" });
  try {
    const ticket = await askTicket();
    if (!ticket) throw new Error("no ticket");
    const res = await fetch(`${serverUrl()}/livekit/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, ticket }) });
    if (res.status === 503) throw new Error("Voice isn't set up on this server.");
    if (!res.ok) throw new Error(`token ${res.status}`);
    const { url, token } = (await res.json()) as { url: string; token: string };
    const r = new Room({
      webAudioMix: true,
      adaptiveStream: false,
      dynacast: true,
      videoCaptureDefaults: { resolution: VideoPresets.h360.resolution },
      publishDefaults: { simulcast: true, videoSimulcastLayers: [VideoPresets.h180] },
    });
    wire(r);
    await r.connect(url, token, { autoSubscribe: false });
    if (!link.want || presence.get().code !== code) {
      await r.disconnect();
      return;
    }
    room = r;
    backoff = 1000;
    voiceRoom.set({ status: "live", notice: null });
    await applyMic();
    if (voiceRoom.get().cameraOn) await r.localParticipant.setCameraEnabled(true).catch(cameraFailed);
  } catch (e) {
    console.warn("[voice] connect failed", e);
    voiceRoom.set({ status: "error", notice: e instanceof Error && e.message.startsWith("Voice") ? e.message : "Couldn't join the call. Trying again…" });
    retryAt = performance.now() + backoff;
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
  } finally {
    connecting = false;
  }
}

function wire(r: Room) {
  r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    if (track.kind === Track.Kind.Audio) {
      const el = track.attach();
      el.style.display = "none";
      document.body.appendChild(el);
      audioEls.set(pub.trackSid, [el]);
      p.setVolume(gains.get(p.identity) ?? 0);
    } else if (pub.source === Track.Source.Camera) {
      media.cameras.set(p.identity, track.mediaStreamTrack);
      bumpMedia();
    } else if (pub.source === Track.Source.ScreenShare && !voiceRoom.get().sharing) {
      media.screen = track.mediaStreamTrack;
      bumpMedia();
    }
  });
  r.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
    track.detach().forEach((el) => el.remove());
    audioEls.delete(pub.trackSid);
    if (pub.source === Track.Source.Camera && media.cameras.get(p.identity) === track.mediaStreamTrack) {
      media.cameras.delete(p.identity);
      bumpMedia();
    }
    if (pub.source === Track.Source.ScreenShare && media.screen === track.mediaStreamTrack) {
      media.screen = null;
      bumpMedia();
    }
  });
  r.on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
    const next = new Set(speakers.map((s) => s.identity));
    if (!sameSet(next, voiceRoom.get().talking)) voiceRoom.set({ talking: next });
  });
  r.on(RoomEvent.Disconnected, () => {
    if (room !== r) return;
    room = null;
    cleanupMedia();
    voiceRoom.set({ status: "off", talking: new Set(), mutedPeers: new Set() });
    // Still wanted (network drop after the SDK's own retries): try again soon.
    retryAt = performance.now() + backoff;
  });
  // Browsers may block audio until a click; the next click starts it.
  r.on(RoomEvent.AudioPlaybackStatusChanged, () => {
    if (!r.canPlaybackAudio) voiceRoom.set({ notice: "Click anywhere to hear people." });
  });
}

function cleanupMedia() {
  for (const els of audioEls.values()) els.forEach((el) => el.remove());
  audioEls.clear();
  media.cameras.clear();
  if (!voiceRoom.get().sharing) media.screen = null;
  gains.clear();
  subscribed = new Set();
  bumpMedia();
}

async function disconnect() {
  const r = room;
  room = null;
  if (voiceRoom.get().sharing) await stopShare(true);
  cleanupMedia();
  voiceRoom.set({ status: "off", talking: new Set(), mutedPeers: new Set() });
  await r?.disconnect();
}

// --- the tick ---------------------------------------------------------------------------------------

function tick() {
  const now = performance.now();
  const dt = lastTick ? now - lastTick : TICK_MS;
  lastTick = now;
  const p = presence.get();
  // A presence blip leaves the call as it is; it carries on once the socket is back.
  if (p.status === "reconnecting") return;
  if (p.status !== "live" || !p.code || !p.selfId) {
    link = LINK_START;
    if (room) void disconnect();
    voiceRoom.set({ inBoardroom: false, boardroom: [], shareHolder: null, theater: "off" });
    return;
  }

  const me = myPlace();
  const places = peerPlaces();
  const h = hearing(me, places, BOARD, subscribed);
  const v = voiceRoom.get();
  link = linkStep(link, { now, inBoardroom: h.inBoardroom, company: h.company || v.sharing });

  const roster = places.filter((pp) => inBoardroom(pp, BOARD)).map((pp) => pp.id);
  if (h.inBoardroom) roster.unshift(p.selfId);
  if (roster.join() !== v.boardroom.join()) voiceRoom.set({ boardroom: roster });
  if (h.inBoardroom !== v.inBoardroom) voiceRoom.set({ inBoardroom: h.inBoardroom, ...(h.inBoardroom ? {} : { theater: "off" as const }) });
  if (!h.inBoardroom && v.sharing) void stopShare(true);

  if (link.want && !room && !connecting && now >= retryAt) void connect(p.code);
  if (!link.want && room) void disconnect();
  if (!room) return;

  subscribed = new Set(h.peers.filter((x) => x.subscribe).map((x) => x.id));
  const byId = new Map(h.peers.map((x) => [x.id, x]));
  const withCamera = new Set<string>();
  for (const rp of room.remoteParticipants.values()) if (rp.getTrackPublication(Track.Source.Camera)) withCamera.add(rp.identity);
  const cameras = pickCameras(h.peers, withCamera);
  const muted = new Set<string>();

  for (const rp of room.remoteParticipants.values()) {
    const id = rp.identity;
    const hp = byId.get(id);
    const micPub = rp.getTrackPublication(Track.Source.Microphone);
    if (!micPub || micPub.isMuted) muted.add(id);
    if (micPub && micPub.isSubscribed !== (hp?.subscribe ?? false)) micPub.setSubscribed(hp?.subscribe ?? false);
    const g = easeGain(gains.get(id) ?? 0, hp?.subscribe ? hp.gain : 0, dt);
    if (g !== gains.get(id)) {
      gains.set(id, g);
      rp.setVolume(g);
    }
    const camPub = rp.getTrackPublication(Track.Source.Camera);
    if (camPub) {
      const want = cameras.has(id);
      if (camPub.isSubscribed !== want) camPub.setSubscribed(want);
      if (want) camPub.setVideoQuality(VideoQuality.LOW);
    }
    const screenPub = rp.getTrackPublication(Track.Source.ScreenShare);
    if (screenPub) {
      const want = h.inBoardroom && v.shareHolder === id;
      if (screenPub.isSubscribed !== want) screenPub.setSubscribed(want);
    }
  }
  if (!sameSet(muted, v.mutedPeers)) voiceRoom.set({ mutedPeers: muted });
}

// --- mic, camera ------------------------------------------------------------------------------------

async function applyMic() {
  const effective = mic.muted;
  voiceRoom.set({ muted: effective, agentHolds: mic.saved !== null });
  if (!room || !voiceRoom.get().micReady) return;
  try {
    await room.localParticipant.setMicrophoneEnabled(!effective);
  } catch (e) {
    console.warn("[voice] mic", e);
    voiceRoom.set({ notice: "Polly can't use the microphone." });
  }
}

/** Mute or unmute (the button and the X key). The first unmute asks for the microphone. */
export async function toggleMute() {
  if (!voiceRoom.get().micReady) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      voiceRoom.set({ micReady: true });
    } catch {
      voiceRoom.set({ notice: "Polly can't use the microphone. Allow it to talk." });
      return;
    }
  }
  mic = toggleMuteRule(mic);
  await applyMic();
}

function cameraFailed(e: unknown) {
  console.warn("[voice] camera", e);
  voiceRoom.set({ cameraOn: false, notice: "Polly can't use the camera." });
}

export async function toggleCamera() {
  const on = !voiceRoom.get().cameraOn;
  voiceRoom.set({ cameraOn: on });
  if (room) await room.localParticipant.setCameraEnabled(on).catch(cameraFailed);
  else if (on) {
    // Ask now, so the prompt comes with the click; it publishes when the call starts.
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true });
      s.getTracks().forEach((t) => t.stop());
    } catch (e) {
      cameraFailed(e);
    }
  }
}

// --- screen share -----------------------------------------------------------------------------------

export const canShareScreen = (): boolean => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

/**
 * Starts sharing. Must be called straight from the click: `getDisplayMedia` needs the user
 * gesture (task 1 spike), so the capture starts before any await, then the room's lock is claimed,
 * and only a granted claim publishes.
 */
export function startShare(): void {
  const v = voiceRoom.get();
  const me = selfId();
  if (v.shareHolder && v.shareHolder !== me) {
    voiceRoom.set({ notice: `${nameOf(v.shareHolder)} is sharing.` });
    return;
  }
  if (!room || !v.inBoardroom || v.sharing || !canShareScreen()) return;
  const capture = navigator.mediaDevices.getDisplayMedia({ video: { width: SHARE.width, height: SHARE.height, frameRate: SHARE.frameRate }, audio: false });
  void finishShare(capture);
}

async function finishShare(capture: Promise<MediaStream>) {
  let stream: MediaStream;
  try {
    stream = await capture;
  } catch {
    return; // Cancelled in the picker.
  }
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  track.contentHint = "detail";
  const holder = await new Promise<string | null>((resolve) => {
    claimWaiter = resolve;
    if (!sendVoice({ t: "screen-claim" })) resolve(null);
    setTimeout(() => claimWaiter === resolve && (claimWaiter = null, resolve(voiceRoom.get().shareHolder)), TICKET_TIMEOUT_MS);
  });
  const r = room;
  if (holder !== selfId() || !r) {
    track.stop();
    if (holder) voiceRoom.set({ notice: `${nameOf(holder)} is sharing.` });
    if (holder === selfId()) sendVoice({ t: "screen-release" });
    return;
  }
  shareTrack = track;
  media.screen = track;
  voiceRoom.set({ sharing: true, notice: null });
  bumpMedia();
  track.addEventListener("ended", () => void stopShare(true));
  try {
    sharePub = await r.localParticipant.publishTrack(track, {
      source: Track.Source.ScreenShare,
      simulcast: false,
      videoEncoding: { maxBitrate: SHARE.maxBitrate, maxFramerate: SHARE.frameRate },
    });
  } catch (e) {
    console.warn("[voice] share publish", e);
    await stopShare(true);
  }
}

/** Stops my share; `release` tells the room (not needed when the room already moved on). */
export async function stopShare(release = true) {
  const t = shareTrack;
  const pub = sharePub;
  shareTrack = null;
  sharePub = null;
  if (!voiceRoom.get().sharing && !t) return;
  voiceRoom.set({ sharing: false, theater: "off" });
  if (media.screen === t) media.screen = null;
  bumpMedia();
  if (pub?.track && room) await room.localParticipant.unpublishTrack(pub.track).catch(() => {});
  t?.stop();
  if (release) sendVoice({ t: "screen-release" });
}

// --- runtime ----------------------------------------------------------------------------------------

/** Starts the 10 Hz loop and the listeners. Returns the stop function. */
export function startVoiceRuntime(): () => void {
  const offRoom = onVoiceMessage(onRoomMessage);
  const offAgent = voiceStore.subscribe(() => {
    const next = agentMuteStep(mic, agentHoldsMic(voiceStore.get().status));
    if (next !== mic) {
      mic = next;
      void applyMic();
    }
  });
  const click = () => {
    if (room && !room.canPlaybackAudio) {
      void room.startAudio().then(() => voiceRoom.set({ notice: null }));
    }
  };
  window.addEventListener("pointerdown", click, true);
  const timer = setInterval(tick, TICK_MS);
  return () => {
    clearInterval(timer);
    offRoom();
    offAgent();
    window.removeEventListener("pointerdown", click, true);
    link = LINK_START;
    void disconnect();
  };
}

/** A read-only look at the call for tests and the console: per-peer volume, subscriptions, the link. */
export function debugVoice() {
  return {
    connected: room !== null,
    link: { ...link },
    gains: Object.fromEntries(gains),
    subscribed: [...subscribed],
    remote: room ? [...room.remoteParticipants.values()].map((p) => ({ id: p.identity, tracks: [...p.trackPublications.values()].map((t) => `${t.source}${t.isSubscribed ? "+" : "-"}`) })) : [],
  };
}
