// One playing picture for the Video editor: the rendered file in a <video>, or the demo's video
// drawn frame by frame on a canvas. It hands its `Media` to the parent and fits inside its box.

import { useEffect, useMemo, useRef, useState } from "react";
import { readDemoVideo } from "../demo";
import { demoVideoReport, drawDemoFrame } from "../demoMedia";
import { fileUrl } from "../departmentStore";
import type { Item } from "../types";
import { Clock, elementMedia, type Media } from "./media";

/** The file's URL through the store (blob or demo address), or null while loading or broken. */
export function useFileUrl(item: Item, part: "main" | "cover" = "main"): { url: string | null; broken: boolean } {
  const [state, setState] = useState<{ url: string | null; broken: boolean }>({ url: null, broken: false });
  useEffect(() => {
    setState({ url: null, broken: false });
    const pending = fileUrl(item, part);
    if (!pending) return;
    let live = true;
    pending.then(
      (url) => live && setState({ url, broken: false }),
      () => live && setState({ url: null, broken: true }),
    );
    return () => {
      live = false;
    };
  }, [item.id, item.file, part]);
  return state;
}

export function Screen({ item, onMedia, onSize, muted = false }: { item: Item; onMedia(m: Media | null): void; onSize?(size: { width: number; height: number }): void; muted?: boolean }) {
  const { url, broken } = useFileUrl(item);
  const demo = useMemo(() => (url ? readDemoVideo(url) : null), [url]);
  if (broken) return <p className="med-quiet med-screen-msg">The video could not be loaded.</p>;
  if (!url) return <p className="med-quiet med-screen-msg">Loading…</p>;
  if (demo) return <DemoScreen key={url} seed={demo.seed} title={demo.title} seconds={demo.seconds} onMedia={onMedia} onSize={onSize} />;
  return <VideoElement key={url} url={url} onMedia={onMedia} onSize={onSize} muted={muted} />;
}

function VideoElement({ url, onMedia, onSize, muted }: { url: string; onMedia(m: Media | null): void; onSize?(s: { width: number; height: number }): void; muted: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    onMedia(elementMedia(el));
    const sized = () => el.videoWidth && onSize?.({ width: el.videoWidth, height: el.videoHeight });
    el.addEventListener("loadedmetadata", sized);
    return () => {
      el.removeEventListener("loadedmetadata", sized);
      onMedia(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <video ref={ref} className="med-screen-media" src={url} playsInline preload="auto" muted={muted} />;
}

function DemoScreen({ seed, title, seconds, onMedia, onSize }: { seed: string; title: string; seconds: number; onMedia(m: Media | null): void; onSize?(s: { width: number; height: number }): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const report = useMemo(() => demoVideoReport(seed, seconds), [seed, seconds]);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const clock = new Clock(report.duration);
    onSize?.({ width: report.width, height: report.height });
    onMedia(clock);
    let raf = 0;
    let last = -1;
    const draw = () => {
      const t = clock.currentTime;
      if (t !== last) {
        last = t;
        drawDemoFrame(ctx, seed, title, t, report);
      }
      if (!clock.paused) raf = requestAnimationFrame(draw);
    };
    const changed = () => {
      cancelAnimationFrame(raf);
      last = -1;
      draw();
    };
    changed();
    const stop = clock.subscribe(changed);
    return () => {
      stop();
      cancelAnimationFrame(raf);
      clock.pause();
      onMedia(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, title, report]);
  return <canvas ref={canvas} className="med-screen-media" width={960} height={Math.round((960 * report.height) / report.width)} />;
}
