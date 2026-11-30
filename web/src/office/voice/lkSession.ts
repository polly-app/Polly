// The office call: one LiveKit room per shared office (room name = invite code), driven by the
// pure hearing rules at 10 Hz. Media only; who hears whom is decided here, from presence.
//
// Each tick:
//   presence (my place, peers' interpolated places) -> hearing() -> linkStep()
//   -> connect / disconnect, mic subscriptions and eased volumes, the nearest 8 camera bubbles at
//      the low simulcast layer, the holder's screen while I am in the boardroom, and each meeting
//      share while I am present in the meeting inside the hall (spec meeting-screens).
//
// Tokens: `lk-ticket` over the presence socket, then `POST /livekit/token` on the Worker. The
// LiveKit secret never reaches the page. Nothing subscribes on its own (`autoSubscribe: false`).
//
// The meeting agent's voice (spec meeting-agent-voice): the host's page publishes the agent's
// speech as a second audio track named `agent` (source ScreenShareAudio, so it never mixes up
// with anyone's mic; the task 1 spike), and taps the floor holder's mic for its meeting voice
// (`tapMic`, `micTrack`). Everyone present in the hall hears the `agent` track as a peer in the
// agent's seat (`agentVoiceHearing`). Holding the floor keeps my mic live (`holdMic`).

import { type LocalTrackPublication, type Participant, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication, Room, RoomEvent, Track, VideoPresets, VideoQuality } from "livekit-client";
import { MAX_PEOPLE, sharesOn, type VoiceServerMessage } from "../../shared/net";
import { playerPose } from "../explore/Explorer";
import { voiceStore } from "../hub/voice/voiceStore";
import { hqWorldToLocal } from "../interior/hqFrame";
import { interiorSession, interiorStore } from "../interior/interiorStore";
import { serverUrl } from "../multiplayer/config";
import { INTERP_DELAY_MS, sample, serverNow } from "../multiplayer/interp";
import { clock, onVoiceMessage, peers, presence, sendVoice } from "../multiplayer/session";
import { spaceFor } from "../multiplayer/space";
import { meetingStore } from "../meeting/meetingStore";
import { MEETING_SEATS } from "../interior/meetingFloor";
import { HQ } from "../interior/hqFrame";
import { lotPoint } from "../world/city";
import { MEETING_AGENT_SEAT, MEETING_SPACE } from "../../shared/net";
import { agentVoiceHearing, BOARDROOM, hearing, inBoardroom, LINK_START, type LinkState, linkStep, MEETING_HALL_ROOM, type PeerPlace, type Place, type VoiceRoom } from "./hearing";
import { type AgentMute, agentMuteStep, agentVoiceMutes, CAMERA_CAP, easeGain, micLive, pickCameras, toggleMute as toggleMuteRule } from "./mix";
import { bumpMedia, media, sameSet, type ShareTarget, voiceRoom } from "./voiceRoomStore";
import { registerDevArea } from "../dev/areas";

export const TICK_MS = 100;
const TICKET_TIMEOUT_MS = 5000;
const MAX_BACKOFF_MS = 15_000;
/** Screen share: 720p, 15 fps, about 1 Mbps (the Build plan's 50 GB a month, design.md). The boardroom's and the meeting screens'. */
export const SHARE = { width: 1280, height: 720, frameRate: 15, maxBitrate: 1_000_000 } as const;

export const BOARD: VoiceRoom = { id: "boardroom", building: BOARDROOM.building, level: BOARDROOM.level, rect: BOARDROOM.rect, toLocal: hqWorldToLocal };
const HALL: VoiceRoom = { id: "meeting-hall", ...MEETING_HALL_ROOM, toLocal: hqWorldToLocal };

/**
 * The voice rooms now: the boardroom, and the meeting hall, whose members are the running
 * meeting's invited people (with no meeting, anyone in the hall hears anyone in it).
 */
export function voiceRooms(): VoiceRoom[] {
  const view = meetingStore.get().view;
  return [BOARD, view ? { ...HALL, members: new Set(view.invited) } : HALL];
}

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
/** I am present in the running meeting (the room's view). */
const isPresentNow = (id: string): boolean => !!meetingStore.get().view?.present.some((x) => x.id === id);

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
// meeting-agent-voice
/** I hold the agent floor: my mic is live whatever my mute says. */
let floorHold = false;
/** Mics the host's page taps for its meeting voice (subscribed even if I would not hear them). */
const tapped = new Set<string>();
/** Mics the host's page hears for captions (spec meeting-notes), subscribed while listed. */
const captionTapped = new Set<string>();
/** The meeting voice's speech (host only), published as `agent` while the call is up. */
let agentTrack: MediaStreamTrack | null = null;
let agentPub: LocalTrackPublication | null = null;
let agentPublishing: Promise<void> | null = null;
/** Eased volume of each host's `agent` track (by the host's identity), and its subscription. */
const agentGains = new Map<string, number>();
let agentHeard = false;
export const AGENT_TRACK = "agent";

/** The agent's seat as a place in the world (its voice comes from there). */
function agentSeatPlace(): Place {
  const seat = MEETING_SEATS[MEETING_AGENT_SEAT];
  const [x, z] = lotPoint(HQ, seat.x, seat.z);
  return { p: [x, playerPose.y, z], sp: { k: "building", id: MEETING_SPACE.id, level: MEETING_SPACE.level } };
}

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
  const mine = voiceRoom.get().shareTarget === "boardroom";
  // Someone else holds it now (or nobody): my boardroom share, if any, is over. A meeting share is not the boardroom's.
  if (msg.holder !== selfId() && mine) void stopShare(false);
  if (msg.holder !== was) {
    if (!msg.holder) {
      if (media.screen && !mine) media.screen = null;
      voiceRoom.set({ theater: "off" });
      bumpMedia();
    }
    // The new holder's track may already be subscribed.
    else if (msg.holder !== selfId() && media.shares.has(msg.holder)) {
      media.screen = media.shares.get(msg.holder)!;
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
    syncSelfCamera(r);
    // The agent was speaking when the call dropped: its track goes up again.
    if (agentTrack) void publishAgentVoice(agentTrack);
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
      if (pub.trackName === AGENT_TRACK && pub.source === Track.Source.ScreenShareAudio) p.setVolume(agentGains.get(p.identity) ?? 0, Track.Source.ScreenShareAudio);
      else p.setVolume(gains.get(p.identity) ?? 0);
    } else if (pub.source === Track.Source.Camera) {
      // A camera that is switched off stays published, muted: no picture until it is back on.
      if (!pub.isMuted) media.cameras.set(p.identity, track.mediaStreamTrack);
      bumpMedia();
    } else if (pub.source === Track.Source.ScreenShare) {
      media.shares.set(p.identity, track.mediaStreamTrack);
      if (voiceRoom.get().shareHolder === p.identity && voiceRoom.get().shareTarget !== "boardroom") media.screen = track.mediaStreamTrack;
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
    if (pub.source === Track.Source.ScreenShare) {
      if (media.shares.get(p.identity) === track.mediaStreamTrack) media.shares.delete(p.identity);
      if (media.screen === track.mediaStreamTrack) media.screen = null;
      bumpMedia();
    }
  });
  // A camera switched off (and on again) mutes its publication: the disc shows the person's
  // initials meanwhile instead of a frozen or black frame.
  r.on(RoomEvent.TrackMuted, (pub, p) => {
    if (pub.source !== Track.Source.Camera) return;
    if (p === r.localParticipant) return syncSelfCamera(r);
    if (media.cameras.delete(p.identity)) bumpMedia();
  });
  r.on(RoomEvent.TrackUnmuted, (pub, p) => {
    if (pub.source !== Track.Source.Camera) return;
    if (p === r.localParticipant) return syncSelfCamera(r);
    const t = pub.track?.mediaStreamTrack;
    if (t && (pub as RemoteTrackPublication).isSubscribed) {
      media.cameras.set(p.identity, t);
      bumpMedia();
    }
  });
  r.on(RoomEvent.LocalTrackPublished, (pub) => pub.source === Track.Source.Camera && syncSelfCamera(r));
  r.on(RoomEvent.LocalTrackUnpublished, (pub) => pub.source === Track.Source.Camera && syncSelfCamera(r));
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

/** My own camera's live track (the self view), or null while it is off or muted. */
function syncSelfCamera(r: Room | null) {
  const pub = r?.localParticipant.getTrackPublication(Track.Source.Camera);
  const t = pub && !pub.isMuted ? (pub.track?.mediaStreamTrack ?? null) : null;
  const live = t && t.readyState === "live" ? t : null;
  if (media.selfCamera !== live) {
    media.selfCamera = live;
    bumpMedia();
  }
}

function cleanupMedia() {
  for (const els of audioEls.values()) els.forEach((el) => el.remove());
  audioEls.clear();
  media.cameras.clear();
  media.selfCamera = null;
  const target = voiceRoom.get().shareTarget;
  if (target !== "boardroom") media.screen = null;
  // Keep my own meeting share's track (it is published again on the next connect only if still wanted).
  const me = selfId();
  for (const id of [...media.shares.keys()]) if (id !== me || typeof target !== "number") media.shares.delete(id);
  gains.clear();
  agentGains.clear();
  agentHeard = false;
  agentPub = null;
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

  const me = { ...myPlace(), id: p.selfId };
  const places = peerPlaces();
  const h = hearing(me, places, voiceRooms(), subscribed);
  const v = voiceRoom.get();
  // meeting-screens: present in the running meeting, in the hall.
  const inHallMeeting = h.room === "meeting-hall" && isPresentNow(p.selfId);
  // The host's page stays on the call while it taps someone's mic for its agent; anyone in a
  // meeting stays on it too, alone or not, so a share or a camera is up the moment it is asked for.
  link = linkStep(link, { now, inRoom: h.room !== null, company: h.company || v.sharing || inHallMeeting || tapped.size > 0 || captionTapped.size > 0 });

  const roster = places.filter((pp) => inBoardroom(pp, BOARD)).map((pp) => pp.id);
  if (h.inBoardroom) roster.unshift(p.selfId);
  if (roster.join() !== v.boardroom.join()) voiceRoom.set({ boardroom: roster });
  if (h.inBoardroom !== v.inBoardroom) voiceRoom.set({ inBoardroom: h.inBoardroom, ...(h.inBoardroom ? {} : { theater: "off" as const }) });
  if (!h.inBoardroom && v.shareTarget === "boardroom") void stopShare(true);
  // meeting-screens: walking out of the hall ends my share on a hall screen (the room ends it too).
  if (typeof v.shareTarget === "number" && h.room !== "meeting-hall") void stopShare(true);

  if (link.want && !room && !connecting && now >= retryAt) void connect(p.code);
  if (!link.want && room) void disconnect();
  if (!room) return;

  subscribed = new Set(h.peers.filter((x) => x.subscribe).map((x) => x.id));
  const byId = new Map(h.peers.map((x) => [x.id, x]));
  const withCamera = new Set<string>();
  for (const rp of room.remoteParticipants.values()) if (rp.getTrackPublication(Track.Source.Camera)) withCamera.add(rp.identity);
  // In a meeting, every present person's camera (up to the office's 16), else the nearest 8.
  const cameras = pickCameras(h.peers, withCamera, h.room === "meeting-hall" && meetingStore.get().view ? MAX_PEOPLE : CAMERA_CAP);
  const muted = new Set<string>();
  const meetingHolders = new Set(sharesOn(meetingStore.get().view?.screens ?? []).map((x) => x.holder));
  // meeting-agent-voice: the host's `agent` track, heard from the agent's seat while present in the hall.
  const view = meetingStore.get().view;
  const agentHost = view?.agent && view.hostId !== p.selfId ? view.hostId : null;
  const agentEar = agentHost && isPresentNow(p.selfId) ? agentVoiceHearing(me, agentSeatPlace(), voiceRooms(), agentHeard) : { subscribe: false, gain: 0 };

  // People in hearing who are not on the call yet have no mic for me either.
  for (const hp of h.peers) if (!room.remoteParticipants.has(hp.id)) muted.add(hp.id);
  for (const rp of room.remoteParticipants.values()) {
    const id = rp.identity;
    const hp = byId.get(id);
    const micPub = rp.getTrackPublication(Track.Source.Microphone);
    if (!micPub || micPub.isMuted) muted.add(id);
    const wantMic = (hp?.subscribe ?? false) || tapped.has(id) || captionTapped.has(id);
    if (micPub && micPub.isSubscribed !== wantMic) micPub.setSubscribed(wantMic);
    const voicePub = rp.getTrackPublicationByName(AGENT_TRACK);
    if (voicePub && voicePub.source === Track.Source.ScreenShareAudio) {
      const want = id === agentHost && agentEar.subscribe;
      if (voicePub.isSubscribed !== want) voicePub.setSubscribed(want);
      if (id === agentHost) agentHeard = want;
      const ag = easeGain(agentGains.get(id) ?? 0, want ? agentEar.gain : 0, dt);
      if (ag !== agentGains.get(id)) {
        agentGains.set(id, ag);
        rp.setVolume(ag, Track.Source.ScreenShareAudio);
      }
    }
    const g = easeGain(gains.get(id) ?? 0, hp?.subscribe ? hp.gain : 0, dt);
    if (g !== gains.get(id)) {
      gains.set(id, g);
      rp.setVolume(g);
    }
    const camPub = rp.getTrackPublication(Track.Source.Camera);
    if (camPub) {
      const want = cameras.has(id) && !refreshing.has(id);
      if (camPub.isSubscribed !== want) camPub.setSubscribed(want);
      if (want && camPub.videoQuality !== VideoQuality.LOW) camPub.setVideoQuality(VideoQuality.LOW);
      // Subscribed and unmuted but missing from the map (a mute event lost on the way): put it back.
      const t = camPub.track?.mediaStreamTrack;
      if (want && camPub.isSubscribed && !camPub.isMuted && t && media.cameras.get(id) !== t) {
        media.cameras.set(id, t);
        bumpMedia();
      }
    }
    const screenPub = rp.getTrackPublication(Track.Source.ScreenShare);
    if (screenPub) {
      // The boardroom holder's while I am in the boardroom; a meeting share while I am present in the hall.
      const want = (h.inBoardroom && v.shareHolder === id) || (inHallMeeting && meetingHolders.has(id));
      if (screenPub.isSubscribed !== want) screenPub.setSubscribed(want);
    }
  }
  if (!sameSet(muted, v.mutedPeers)) voiceRoom.set({ mutedPeers: muted });
}

// --- mic, camera ------------------------------------------------------------------------------------

async function applyMic() {
  const effective = !micLive(mic, floorHold);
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

/** Camera switches run one after another, each to the state wanted when it runs (fast clicks never cross). */
let cameraWork: Promise<void> = Promise.resolve();

export function toggleCamera(): Promise<void> {
  const on = !voiceRoom.get().cameraOn;
  voiceRoom.set({ cameraOn: on });
  // Ask now, so the prompt comes with the click; it publishes when the call starts.
  const ask = !room && on && navigator.mediaDevices?.getUserMedia ? navigator.mediaDevices.getUserMedia({ video: true }) : null;
  cameraWork = cameraWork.then(async () => {
    if (ask) {
      try {
        (await ask).getTracks().forEach((t) => t.stop());
      } catch (e) {
        cameraFailed(e);
        return;
      }
    }
    const r = room;
    if (!r) return;
    const want = voiceRoom.get().cameraOn;
    const pub = r.localParticipant.getTrackPublication(Track.Source.Camera);
    const isOn = !!pub && !pub.isMuted;
    if (want !== isOn) await r.localParticipant.setCameraEnabled(want).catch(cameraFailed);
    syncSelfCamera(r);
  });
  return cameraWork;
}

/** Camera tracks being resubscribed (no frame came): skipped for one tick, then subscribed again. */
const refreshing = new Set<string>();

/**
 * A subscribed camera whose picture never arrived (black on the disc): drop the subscription and
 * take it again on the next tick, which makes the sender start the stream afresh.
 */
export function refreshCamera(id: string): void {
  if (!room || refreshing.has(id)) return;
  refreshing.add(id);
  setTimeout(() => refreshing.delete(id), TICK_MS * 3);
}

// --- the meeting agent's voice (spec meeting-agent-voice) ------------------------------------------

/**
 * Readies the mic for holding the floor. Call it straight from the key press or button press: the
 * first time it asks for the microphone, which needs the user gesture.
 */
export function prepareMic(): Promise<boolean> {
  if (voiceRoom.get().micReady) return Promise.resolve(true);
  if (!navigator.mediaDevices?.getUserMedia) return Promise.resolve(false);
  return navigator.mediaDevices.getUserMedia({ audio: true }).then(
    (s) => {
      s.getTracks().forEach((t) => t.stop());
      voiceRoom.set({ micReady: true });
      return true;
    },
    () => {
      voiceRoom.set({ notice: "Polly can't use the microphone. Allow it to talk to the agent." });
      return false;
    },
  );
}

/** I hold the agent floor (true) or let go: the mic is live while held, then back to my choice. */
export async function holdMic(on: boolean) {
  floorHold = on;
  await applyMic();
}

/** The host's page taps `id`'s mic for its meeting voice (subscribed while tapped); null stops. */
export function tapMic(id: string | null) {
  tapped.clear();
  if (id && id !== selfId()) tapped.add(id);
}

/** The host's page hears these people's mics for captions (meeting-notes); [] stops. */
export function tapCaptions(ids: readonly string[]) {
  captionTapped.clear();
  for (const id of ids) if (id !== selfId()) captionTapped.add(id);
}

/**
 * A person's mic as a track: mine (the published mic), or someone's subscribed mic. Null when it
 * is not there (yet): the call is down, they have not unmuted, or the subscription is on its way.
 */
export function micTrack(id: string): MediaStreamTrack | null {
  if (!room) return null;
  if (id === selfId()) return room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
  const pub = room.remoteParticipants.get(id)?.getTrackPublication(Track.Source.Microphone);
  return pub?.isSubscribed && !pub.isMuted ? (pub.track?.mediaStreamTrack ?? null) : null;
}

/** Host: publish the meeting voice's speech as the `agent` track (again after a reconnect). */
export async function publishAgentVoice(track: MediaStreamTrack): Promise<void> {
  agentTrack = track;
  const r = room;
  if (!r || agentPub?.track?.mediaStreamTrack === track) return;
  if (agentPublishing) return agentPublishing;
  agentPublishing = (async () => {
    try {
      const pub = await r.localParticipant.publishTrack(track, { name: AGENT_TRACK, source: Track.Source.ScreenShareAudio, dtx: false, red: false });
      if (agentTrack !== track || room !== r) await r.localParticipant.unpublishTrack(track, false).catch(() => {});
      else agentPub = pub;
    } catch (e) {
      console.warn("[voice] agent track", e);
    } finally {
      agentPublishing = null;
    }
  })();
  return agentPublishing;
}

/** Host: the agent's track comes down (the meeting voice closed). */
export async function unpublishAgentVoice(): Promise<void> {
  const t = agentTrack;
  agentTrack = null;
  const pub = agentPub;
  agentPub = null;
  if (room && pub?.track) await room.localParticipant.unpublishTrack(pub.track, false).catch(() => {});
  void t;
}

// --- screen share -----------------------------------------------------------------------------------

export const canShareScreen = (): boolean => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

/** The capture both shares use. Call it straight from the click, before any await (the user gesture). */
export const captureScreen = (): Promise<MediaStream> =>
  navigator.mediaDevices.getDisplayMedia({ video: { width: SHARE.width, height: SHARE.height, frameRate: SHARE.frameRate }, audio: false });

/** The call is up, so a granted share can publish. */
export const callLive = (): boolean => room !== null;

/**
 * Starts sharing onto the boardroom display. Must be called straight from the click:
 * `getDisplayMedia` needs the user gesture (task 1 spike), so the capture starts before any await,
 * then the room's lock is claimed, and only a granted claim publishes.
 */
export function startShare(): void {
  const v = voiceRoom.get();
  const me = selfId();
  if (v.shareHolder && v.shareHolder !== me) {
    voiceRoom.set({ notice: `${nameOf(v.shareHolder)} is sharing.` });
    return;
  }
  if (!room || !v.inBoardroom || v.sharing || !canShareScreen()) return;
  void finishShare(captureScreen());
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
  if (holder !== selfId() || !room) {
    track.stop();
    if (holder) voiceRoom.set({ notice: `${nameOf(holder)} is sharing.` });
    if (holder === selfId()) sendVoice({ t: "screen-release" });
    return;
  }
  await publishShare(track, "boardroom");
}

/**
 * Publishes a captured track whose claim the room granted, with the boardroom's settings (720p,
 * 15 fps, 1 Mbps, one layer). False when the call is down or publishing failed (the share is then stopped).
 */
export async function publishShare(track: MediaStreamTrack, target: ShareTarget): Promise<boolean> {
  const r = room;
  if (!r) {
    track.stop();
    return false;
  }
  track.contentHint = "detail";
  shareTrack = track;
  if (target === "boardroom") media.screen = track;
  else {
    const me = selfId();
    if (me) media.shares.set(me, track);
  }
  voiceRoom.set({ sharing: true, shareTarget: target, notice: null });
  bumpMedia();
  track.addEventListener("ended", () => void stopShare(true));
  try {
    sharePub = await r.localParticipant.publishTrack(track, {
      source: Track.Source.ScreenShare,
      simulcast: false,
      videoEncoding: { maxBitrate: SHARE.maxBitrate, maxFramerate: SHARE.frameRate },
    });
    // Stopped while publishing (left the hall, the host cleared it): take it down again.
    if (shareTrack !== track) {
      await r.localParticipant.unpublishTrack(track).catch(() => {});
      return false;
    }
    return true;
  } catch (e) {
    console.warn("[voice] share publish", e);
    await stopShare(true);
    return false;
  }
}

/** The host moved my meeting share to another screen: same track, new place. */
export function retargetShare(target: 1 | 2 | 3 | 4) {
  if (typeof voiceRoom.get().shareTarget === "number") voiceRoom.set({ shareTarget: target });
}

/** Stops my share; `release` tells the room (not needed when the room already moved on). */
export async function stopShare(release = true) {
  const t = shareTrack;
  const pub = sharePub;
  const target = voiceRoom.get().shareTarget;
  shareTrack = null;
  sharePub = null;
  if (!voiceRoom.get().sharing && !t) return;
  voiceRoom.set({ sharing: false, shareTarget: null, ...(target === "boardroom" ? { theater: "off" as const } : {}) });
  if (media.screen === t) media.screen = null;
  const me = selfId();
  if (me && media.shares.get(me) === t) media.shares.delete(me);
  bumpMedia();
  if (pub?.track && room) await room.localParticipant.unpublishTrack(pub.track).catch(() => {});
  t?.stop();
  if (release) sendVoice(typeof target === "number" ? { t: "screen-release", screen: target } : { t: "screen-release" });
}

// --- runtime ----------------------------------------------------------------------------------------

/** Starts the 10 Hz loop and the listeners. Returns the stop function. */
export function startVoiceRuntime(): () => void {
  const offRoom = onVoiceMessage(onRoomMessage);
  const offAgent = voiceStore.subscribe(() => {
    // Seated in a meeting the agent floor rules the mic; the Chief's voice does not mute it there.
    const next = agentMuteStep(mic, agentVoiceMutes(voiceStore.get().status, meetingStore.get().phase === "seated"));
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

// The dev hook's `voice` area (spec dev-mcp): the call as the page shows it, and the LiveKit link.
registerDevArea("voice", () => {
  const v = voiceRoom.get();
  const d = debugVoice();
  return {
    status: v.status,
    muted: v.muted,
    micReady: v.micReady,
    cameraOn: v.cameraOn,
    talking: [...v.talking],
    sharing: v.sharing,
    shareTarget: v.shareTarget,
    shareHolder: v.shareHolder,
    inBoardroom: v.inBoardroom,
    theater: v.theater,
    notice: v.notice,
    link: { connected: d.connected, ...d.link, subscribed: d.subscribed, remote: d.remote.map((r) => r.id) },
  };
});
