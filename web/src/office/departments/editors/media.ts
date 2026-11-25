// One small interface over what the editors play: a real <video>/<audio> element, or the demo's
// video drawn on a canvas. The editors read the time on animation frames only while playing.

import { useEffect, useState } from "react";

export interface Media {
  readonly duration: number;
  readonly currentTime: number;
  readonly paused: boolean;
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** Playback speed (1 is normal). */
  rate: number;
  /** Whether the sound is off. */
  muted: boolean;
  /** Called on play, pause, seek, end and when the length is known. */
  subscribe(cb: () => void): () => void;
}

/** A media element as `Media`. */
export function elementMedia(el: HTMLMediaElement): Media {
  return {
    get duration() {
      return Number.isFinite(el.duration) ? el.duration : 0;
    },
    get currentTime() {
      return el.currentTime;
    },
    get paused() {
      return el.paused;
    },
    play: () => void el.play().catch(() => undefined),
    pause: () => el.pause(),
    seek: (t) => {
      el.currentTime = Math.max(0, Math.min(Number.isFinite(el.duration) ? el.duration : t, t));
    },
    get rate() {
      return el.playbackRate;
    },
    set rate(r: number) {
      el.playbackRate = r;
    },
    get muted() {
      return el.muted;
    },
    set muted(m: boolean) {
      el.muted = m;
    },
    subscribe(cb) {
      const events = ["play", "pause", "seeked", "ended", "loadedmetadata", "durationchange", "ratechange", "volumechange"];
      events.forEach((e) => el.addEventListener(e, cb));
      return () => events.forEach((e) => el.removeEventListener(e, cb));
    },
  };
}

/** A clock that plays like a media element, for media drawn by the page (the demo video). */
export class Clock implements Media {
  private start = 0;
  private at = 0;
  private running = false;
  private listeners = new Set<() => void>();
  private endTimer: ReturnType<typeof setTimeout> | null = null;
  private speed = 1;
  /** The drawn video has no sound; the switch is kept so the controls behave the same. */
  muted = false;
  constructor(readonly duration: number) {}
  get currentTime() {
    if (!this.running) return this.at;
    return Math.min(this.duration, this.at + ((performance.now() - this.start) / 1000) * this.speed);
  }
  get rate() {
    return this.speed;
  }
  set rate(r: number) {
    this.at = this.currentTime;
    this.start = performance.now();
    this.speed = r > 0 ? r : 1;
    if (this.running) this.arm();
    this.emit();
  }
  get paused() {
    return !this.running;
  }
  play() {
    if (this.running) return;
    if (this.at >= this.duration) this.at = 0;
    this.start = performance.now();
    this.running = true;
    this.arm();
    this.emit();
  }
  pause() {
    if (!this.running) return;
    this.at = this.currentTime;
    this.running = false;
    this.disarm();
    this.emit();
  }
  seek(t: number) {
    this.at = Math.max(0, Math.min(this.duration, t));
    this.start = performance.now();
    if (this.running) this.arm();
    this.emit();
  }
  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => void this.listeners.delete(cb);
  }
  private arm() {
    this.disarm();
    this.endTimer = setTimeout(() => {
      this.at = this.duration;
      this.running = false;
      this.emit();
    }, ((this.duration - this.at) * 1000) / this.speed);
  }
  private disarm() {
    if (this.endTimer) clearTimeout(this.endTimer);
    this.endTimer = null;
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }
}

/** The media's time, updated every animation frame while it plays (and on seeks when paused). */
export function useMediaTime(media: Media | null): { time: number; duration: number; paused: boolean } {
  const [state, setState] = useState({ time: 0, duration: 0, paused: true });
  useEffect(() => {
    if (!media) return;
    let raf = 0;
    const read = () => setState({ time: media.currentTime, duration: media.duration, paused: media.paused });
    const tick = () => {
      read();
      if (!media.paused) raf = requestAnimationFrame(tick);
    };
    const changed = () => {
      cancelAnimationFrame(raf);
      tick();
    };
    changed();
    const stop = media.subscribe(changed);
    return () => {
      stop();
      cancelAnimationFrame(raf);
    };
  }, [media]);
  return state;
}

/** Loudness in plain words, from the sound's RMS level in dBFS. */
export function loudnessWord(rmsDb: number): { word: string; tone: "good" | "warn" } {
  if (!Number.isFinite(rmsDb) || rmsDb < -32) return { word: "Too quiet", tone: "warn" };
  if (rmsDb > -9) return { word: "Too loud", tone: "warn" };
  if (rmsDb < -24) return { word: "A bit quiet", tone: "warn" };
  return { word: "Good", tone: "good" };
}

/** Peaks (0..1, `bars` of them) and the RMS level of a decoded sound. */
export function analyse(channel: Float32Array, bars: number): { peaks: number[]; rmsDb: number } {
  const peaks: number[] = [];
  const step = Math.max(1, Math.floor(channel.length / bars));
  let sum = 0;
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    const end = Math.min(channel.length, (b + 1) * step);
    for (let i = b * step; i < end; i++) {
      const v = Math.abs(channel[i]);
      if (v > peak) peak = v;
    }
    peaks.push(peak);
  }
  for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i];
  const rms = Math.sqrt(sum / Math.max(1, channel.length));
  return { peaks, rmsDb: 20 * Math.log10(rms || 1e-9) };
}

const decoded = new Map<string, Promise<{ peaks: number[]; rmsDb: number; duration: number } | null>>();

/** Decodes a sound (or a video's sound) from a URL once; null when it has none or cannot be read. */
export function soundOf(url: string, bars = 600): Promise<{ peaks: number[]; rmsDb: number; duration: number } | null> {
  let found = decoded.get(url);
  if (!found) {
    found = (async () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        const bytes = await (await fetch(url)).arrayBuffer();
        const ctx = new Ctx();
        try {
          const audio = await ctx.decodeAudioData(bytes);
          return { ...analyse(audio.getChannelData(0), bars), duration: audio.duration };
        } finally {
          void ctx.close();
        }
      } catch {
        return null;
      }
    })();
    decoded.set(url, found);
    if (decoded.size > 24) decoded.delete(decoded.keys().next().value as string);
  }
  return found;
}
