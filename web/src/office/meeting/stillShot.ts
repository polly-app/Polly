// "Show the agent this screen" (spec meeting-notes), on the host's page only: one still of the
// share on screen `n`, taken from the video the page already plays, sent to its own backend for
// the meeting session to look at as an image. Nothing is sent without the host's press; the room
// writes "Maya showed the agent screen 2" into the chat.

import type { ScreenNumber } from "../../shared/net";
import { presence, savedName } from "../multiplayer/session";
import { media } from "../voice/voiceRoomStore";
import { meetingApi } from "./meetingApi";
import { meetingBackend } from "./meetingBackend";
import { meetingStore } from "./meetingStore";
import { stillSize } from "./notesData";
import { possessive } from "./screenRules";

/** A still is at most 1 MB (the backend's cap): smaller and plainer until it fits. */
export const STILL_MAX = 1_000_000;
const STEPS: { width: number; quality: number }[] = [
  { width: 1920, quality: 0.86 },
  { width: 1600, quality: 0.8 },
  { width: 1280, quality: 0.72 },
  { width: 1024, quality: 0.62 },
];


async function frameOf(track: MediaStreamTrack): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([track]);
  await video.play().catch(() => undefined);
  const start = performance.now();
  while ((video.videoWidth === 0 || video.readyState < 2) && performance.now() - start < 3000) await new Promise((r) => setTimeout(r, 50));
  if (!video.videoWidth) throw new Error("The share has no picture yet.");
  return video;
}

/** A JPEG of the track's current frame, as base64, at most `STILL_MAX` bytes. */
export async function grabStill(track: MediaStreamTrack): Promise<{ image: string; bytes: number; width: number; height: number }> {
  const video = await frameOf(track);
  try {
    for (const step of STEPS) {
      const size = stillSize(video.videoWidth, video.videoHeight, step.width);
      const canvas = document.createElement("canvas");
      canvas.width = size.w;
      canvas.height = size.h;
      canvas.getContext("2d")!.drawImage(video, 0, 0, size.w, size.h);
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", step.quality));
      if (blob && blob.size <= STILL_MAX) {
        const buf = new Uint8Array(await blob.arrayBuffer());
        let s = "";
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        return { image: btoa(s), bytes: blob.size, width: size.w, height: size.h };
      }
    }
    throw new Error("The still is too big to send.");
  } finally {
    video.srcObject = null;
  }
}

const say = (notice: string) => meetingStore.set({ notice });

/** The host's press: one still of screen `n` to the agent. */
export async function showAgentScreen(n: ScreenNumber): Promise<boolean> {
  const view = meetingStore.get().view;
  const me = presence.get().selfId;
  const c = view?.screens[n - 1];
  if (!view || !me || view.hostId !== me || !view.agent || c?.kind !== "share") return false;
  const track = media.shares.get(c.holder) ?? null;
  if (!track) {
    say(`Screen ${n}'s share is still loading. Try again in a moment.`);
    return false;
  }
  const who = c.holder === me ? "your" : possessive(presence.get().people.find((p) => p.id === c.holder)?.name ?? "someone");
  try {
    const still = await grabStill(track);
    await meetingBackend.still(view.id, { screen: n, image: still.image, mime: "image/jpeg", shows: `${who} shared screen`, from: me, name: savedName() || "The host" });
    meetingApi.shown(n);
    say(`${view.agent.name} is looking at screen ${n}.`);
    return true;
  } catch (error) {
    say(error instanceof Error ? error.message : `${view.agent.name} could not see screen ${n}.`);
    return false;
  }
}
