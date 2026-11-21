// The Video editor's stage (videos and clips): the preview with notes pinned on the picture and the
// transport under it, and below, full width, the timeline. Comparing plays the version before side
// by side at the same moment.
//
// Under the picture, three tools for notes, as in a review: Select (V) outlines the element under
// the cursor and pins the note to it, Draw (D) circles what should change (the frame goes to the
// maker with the drawing on it), Comment (C) pins a note to a spot. On the timeline, dragging on
// the ruler marks a stretch for a note, and clips can be moved, trimmed, split, deleted or given a
// speed or volume: each hand edit becomes a note for the maker, sent back with the rest.
//
// Keys: Space play and pause · ← → one frame (with Shift, one second) · L loop this scene · Home start
//       V select · D draw · C comment

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reportOf, useDepartments } from "../departmentStore";
import type { Item, Marks, Note, NoteEdit, RenderReport } from "../types";
import { timecode } from "../work";
import type { StageProps } from "./EditorShell";
import { Icon } from "./icons";
import { type Media, soundOf, useMediaTime } from "./media";
import { frameWithMarks } from "./drawing";
import { editLabel, elementAt, elementsAt, elementsUnder, isDraft, marksBox, notesNow, sceneAt, type Shown, tracksOf } from "./notes";
import { NotesLayer, type Tool } from "./NotesLayer";
import { Screen, useFileUrl } from "./Screen";
import { Timeline } from "./Timeline";

/** An item's render report, once loaded (null when it has none). */
export function useReport(item: Item | null): RenderReport | null {
  const [report, setReport] = useState<RenderReport | null>(null);
  useEffect(() => {
    setReport(null);
    if (!item || !item.report) return;
    let live = true;
    void reportOf(item).then((r) => live && setReport(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, item?.file, item?.report]);
  return report;
}

const TOOLS: { id: Tool; icon: "pointer" | "pen" | "note"; word: string; key: string }[] = [
  { id: "select", icon: "pointer", word: "Select", key: "V" },
  { id: "draw", icon: "pen", word: "Draw", key: "D" },
  { id: "comment", icon: "note", word: "Comment", key: "C" },
];

export function VideoStage({ item, other, notes, pending, canNote, onPick, onPickNote, register, compare, onEdit }: StageProps) {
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
  const [tool, setTool] = useState<Tool>("select");
  const [picked, setPicked] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const tracks = useMemo(() => tracksOf(report), [report]);
  const labels = useMemo(() => {
    const out = new Map<string, string>();
    report?.scenes.forEach((s) => s.elements.forEach((e) => out.set(e.id, e.label || e.id)));
    report?.elements?.forEach((e) => out.set(e.id, e.label || e.id));
    return out;
  }, [report]);
  const labelOf = useCallback((id: string) => labels.get(id) ?? id, [labels]);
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
        else if (e.code === "KeyV" && !e.metaKey && !e.ctrlKey) setTool("select");
        else if (e.code === "KeyD" && !e.metaKey && !e.ctrlKey) setTool("draw");
        else if (e.code === "KeyC" && !e.metaKey && !e.ctrlKey) setTool("comment");
        else if (e.code === "Home") media?.seek(0);
        else return false;
        return true;
      },
    });
    return () => register(null);
  });

  const pick = (spot: { x: number; y: number }, element?: Shown | null) => {
    media?.pause();
    const at = media?.currentTime ?? 0;
    // Select pins the note to what it outlined; a click on nothing is a comment on the spot.
    const el = tool === "select" ? (element ? { id: element.id, label: element.label } : null) : elementAt(report, at, spot);
    onPick({ at, x: spot.x, y: spot.y, element: el });
  };
  const draw = (marks: Marks) => {
    const at = media?.currentTime ?? 0;
    const box = marksBox(marks);
    const centre = box ? { x: box[0] + box[2] / 2, y: box[1] + box[3] / 2 } : { x: 0.5, y: 0.5 };
    onPick({ at, x: centre.x, y: centre.y, marks, element: elementAt(report, at, centre), still: frameWithMarks(boxRef.current, marks) });
  };
  // A new drawing starts once the last one was added or dropped.
  const drawing = pending?.marks?.length ? pending : null;
  const shown = useMemo(() => notesNow(notes, time), [notes, time]);
  const edits = useMemo(() => notes.filter((n) => n.edit && isDraft(n)), [notes]);
  const pickedEl = useMemo<Shown | null>(() => (picked ? (elementsAt(report, time).find((e) => e.id === picked) ?? null) : null), [picked, report, time]);
  const edit = (e: NoteEdit, at: number | null) => onEdit?.(e, at, editLabel(e, at, labelOf(e.element)));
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
            <div className="med-screen-box" ref={boxRef}>
              <NotesLayer
                media={size}
                all={notes}
                shown={shown}
                pending={pending}
                enabled={canNote && !other}
                tool={tool}
                under={(spot) => elementsUnder(report, media?.currentTime ?? time, spot)}
                outline={pickedEl}
                onPick={pick}
                onPickNote={goTo}
                onDrawStart={() => media?.pause()}
                onDraw={(marks) => draw(drawing ? marks : marks.slice(-1))}
              >
                <Screen item={item} onMedia={setMedia} onSize={setSize} />
              </NotesLayer>
              {scene && !other && <span className="med-caption">{scene.title}</span>}
            </div>
            {other && <figcaption>v{item.version}</figcaption>}
          </figure>
        </div>
        <div className="med-transport">
          <span className="med-tools" role="group" aria-label="Note tools">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" tabIndex={-1} aria-pressed={tool === t.id} aria-label={t.word} title={`${t.word} (${t.key})`} onClick={() => setTool(t.id)} disabled={!canNote || !!other}>
                <Icon name={t.icon} />
                {tool === t.id && <span>{t.word}</span>}
              </button>
            ))}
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
            <span className="med-timecode">
              {timecode(time, fps)} <span>/ {timecode(duration, fps)}</span>
            </span>
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-pressed={loop} aria-label="Loop this scene" title="Loop this scene (L)" onClick={() => setLoop(!loop)}>
              <Icon name="loop" />
            </button>
            <button type="button" tabIndex={-1} className="med-iconbtn" aria-pressed={compare.on} aria-label="Compare with the version before" title="Compare with the version before (B)" onClick={compare.toggle} disabled={!compare.can}>
              <Icon name="compare" />
            </button>
          </div>
        </div>
      </section>
      <Timeline
        item={item}
        url={url}
        duration={duration}
        time={time}
        fps={fps}
        report={report}
        peaks={peaks}
        notes={notes}
        loop={loopRange}
        onSeek={seek}
        onPickNote={goTo}
        tracks={tracks}
        edits={edits}
        canNote={canNote && !other}
        picked={picked}
        onPickClip={(id) => setPicked(id)}
        labelOf={labelOf}
        onRange={(from, to) => {
          media?.pause();
          onPick({ at: from, to, x: 0.5, y: 0.5, element: null });
        }}
        onClipNote={(clip) => {
          media?.pause();
          const at = Math.min(clip.to, Math.max(clip.from, time));
          seek(at);
          const shownEl = elementsAt(report, at).find((e) => e.id === clip.id);
          const spot = shownEl ? { x: shownEl.box[0] + shownEl.box[2] / 2, y: shownEl.box[1] + shownEl.box[3] / 2 } : { x: 0.5, y: 0.5 };
          onPick({ at: clip.from, to: clip.to, ...spot, element: { id: clip.id, label: clip.label } });
        }}
        onEdit={edit}
        pendingRange={pending && pending.at !== null && pending.to != null ? { from: pending.at, to: pending.to } : null}
      />
    </>
  );
}
