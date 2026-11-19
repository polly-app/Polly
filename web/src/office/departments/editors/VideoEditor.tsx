// The Video editor's stage (videos and clips): the preview with notes pinned on the picture and the
// transport under it, and below, full width, the timeline. Comparing plays the version before side
// by side at the same moment.
//
// Keys: Space play and pause · ← → one frame (with Shift, one second) · L loop this scene · Home start

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reportOf, useDepartments } from "../departmentStore";
import type { Item, Note, RenderReport } from "../types";
import { timecode } from "../work";
import type { StageProps } from "./EditorShell";
import { Icon } from "./icons";
import { type Media, soundOf, useMediaTime } from "./media";
import { elementAt, notesNow, sceneAt } from "./notes";
import { NotesLayer } from "./NotesLayer";
import { Screen, useFileUrl } from "./Screen";
import { Timeline } from "./Timeline";

/** An item's render report, once loaded (null when it has none). */
export function useReport(item: Item): RenderReport | null {
  const [report, setReport] = useState<RenderReport | null>(null);
  useEffect(() => {
    setReport(null);
    let live = true;
    void reportOf(item).then((r) => live && setReport(r));
    return () => {
      live = false;
    };
  }, [item.id, item.file, item.report]);
  return report;
}

export function VideoStage({ item, other, notes, pending, canNote, onPick, onPickNote, register, compare }: StageProps) {
  const { data } = useDepartments();
  const [media, setMedia] = useState<Media | null>(null);
  const [otherMedia, setOtherMedia] = useState<Media | null>(null);
  const report = useReport(item);
  const format = data.jobs[item.jobId]?.format;
  const [size, setSize] = useState({ width: format?.width || 1920, height: format?.height || 1080 });
  useEffect(() => {
    if (report) setSize({ width: report.width, height: report.height });
  }, [report]);
  const { time, duration, paused } = useMediaTime(media);
  const fps = report?.fps || 30;
  const [loop, setLoop] = useState(false);
  const scene = sceneAt(report, time);
  const loopRange = loop ? (scene ? { from: scene.from, to: scene.to } : { from: 0, to: duration }) : null;
  const loopRef = useRef(loopRange);
  loopRef.current = loopRange;

  // The sound's waveform (none for a silent video).
  const { url } = useFileUrl(item);
  const [peaks, setPeaks] = useState<number[] | null>(null);
  useEffect(() => {
    setPeaks(null);
    if (!url || url.startsWith("demo-")) return;
    let live = true;
    void soundOf(url).then((s) => live && s && s.peaks.some((p) => p > 0.01) && setPeaks(s.peaks));
    return () => {
      live = false;
    };
  }, [url]);

  // Loop the scene: back to its start at its end.
  useEffect(() => {
    if (!media || paused || !loopRange) return;
    if (time >= loopRange.to - 1 / fps) media.seek(loopRange.from);
  }, [media, paused, time, loopRange, fps]);

  // Comparing: the version before follows this one.
  useEffect(() => {
    if (!otherMedia) return;
    if (paused) {
      otherMedia.pause();
      if (Math.abs(otherMedia.currentTime - time) > 0.02) otherMedia.seek(time);
    } else {
      if (otherMedia.paused) otherMedia.play();
      if (Math.abs(otherMedia.currentTime - time) > 0.2) otherMedia.seek(time);
    }
  }, [otherMedia, paused, time]);

  const toggle = useCallback(() => {
    if (!media) return;
    if (media.paused) {
      if (media.currentTime >= media.duration - 0.01) media.seek(loopRef.current?.from ?? 0);
      media.play();
    } else media.pause();
  }, [media]);
  const step = useCallback(
    (by: number) => {
      if (!media) return;
      media.pause();
      media.seek(media.currentTime + by);
    },
    [media],
  );
  const seek = (t: number) => {
    media?.pause();
    media?.seek(t);
  };

  useEffect(() => {
    register({
      jump(note: Note) {
        if (note.at !== null) seek(note.at);
      },
      keys(e) {
        if (e.code === "Space") !e.repeat && toggle();
        else if (e.code === "ArrowLeft") step(e.shiftKey ? -1 : -1 / fps);
        else if (e.code === "ArrowRight") step(e.shiftKey ? 1 : 1 / fps);
        else if (e.code === "KeyL") !e.repeat && setLoop((l) => !l);
        else if (e.code === "Home") media?.seek(0);
        else return false;
        return true;
      },
    });
    return () => register(null);
  });

  const pick = (spot: { x: number; y: number }) => {
    media?.pause();
    const at = media?.currentTime ?? 0;
    onPick({ at, x: spot.x, y: spot.y, element: elementAt(report, at, spot) });
  };
  const shown = useMemo(() => notesNow(notes, time), [notes, time]);
  const goTo = (n: Note) => {
    onPickNote(n);
    if (n.at !== null) seek(n.at);
  };

  return (
    <>
      <section className="med-card med-preview" aria-label="Preview">
        <div className="med-screens" data-two={other ? true : undefined}>
          {other && (
            <figure className="med-screen">
              <div className="med-screen-box">
                <Screen item={other} onMedia={setOtherMedia} muted />
              </div>
              <figcaption>v{other.version}</figcaption>
            </figure>
          )}
          <figure className="med-screen">
            <div className="med-screen-box">
              <NotesLayer media={size} all={notes} shown={shown} pending={pending} enabled={canNote} onPick={pick} onPickNote={goTo}>
                <Screen item={item} onMedia={setMedia} onSize={setSize} />
              </NotesLayer>
              {scene && !other && <span className="med-caption">{scene.title}</span>}
            </div>
            {other && <figcaption>v{item.version}</figcaption>}
          </figure>
        </div>
        <div className="med-transport">
          <span className="med-timecode">
            {timecode(time, fps)} <span>/ {timecode(duration, fps)}</span>
          </span>
          <div className="med-transport-mid">
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="One frame back" title="One frame back (←)" onClick={() => step(-1 / fps)} disabled={!media}>
              <Icon name="stepBack" />
            </button>
            <button type="button" tabIndex={-1} className="med-play" aria-label={paused ? "Play" : "Pause"} title="Play and pause (Space)" onClick={toggle} disabled={!media}>
              <Icon name={paused ? "play" : "pause"} size={18} />
            </button>
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-label="One frame on" title="One frame on (→)" onClick={() => step(1 / fps)} disabled={!media}>
              <Icon name="stepOn" />
            </button>
          </div>
          <div className="med-transport-end">
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-pressed={loop} aria-label="Loop this scene" title="Loop this scene (L)" onClick={() => setLoop(!loop)}>
              <Icon name="loop" />
            </button>
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-pressed={compare.on} aria-label="Compare with the version before" title="Compare with the version before (V)" onClick={compare.toggle} disabled={!compare.can}>
              <Icon name="compare" />
            </button>
          </div>
        </div>
      </section>
      <Timeline item={item} url={url} duration={duration} time={time} fps={fps} report={report} peaks={peaks} notes={notes} loop={loopRange} onSeek={seek} onPickNote={goTo} />
    </>
  );
}
