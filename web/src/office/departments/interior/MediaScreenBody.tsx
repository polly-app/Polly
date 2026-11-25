// What the Media Studio's two wall screens show, on a grid 1024 px wide and as tall as the screen's
// shape (`mediaPx`): the editor's view of one piece, read-only. A slim header (the piece's name, its
// state in words, who makes it), then
//
//   Video     the preview on its dark stage with a transport strip, and the timeline under it: the
//             scenes with their stills, the element tracks in their colours, the playhead. Picked and
//             up close, the live HTML plays the video (muted, looped) and the playhead moves with it.
//   Posters   the poster on its dotted canvas, and the other sizes and versions along the foot.
//
// A floor with nothing yet shows a staged sample. Drawn twice: as the live HTML up close and,
// hidden, for the texture painted from it (MediaWallScreen.tsx). No key hints: F is the HUD's.

import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { demoVideoReport } from "../demoMedia";
import { fileUrl, reportOf } from "../departmentStore";
import { type Media, useMediaTime } from "../editors/media";
import { Screen } from "../editors/Screen";
import { clipKind } from "../editors/Timeline";
import { tracksOf } from "../editors/notes";
import type { Item, MediaGroup, RenderReport } from "../types";
import { clock, timecode } from "../work";
import { MEDIA_STATE_WORD, mediaTitle } from "./mediaScreen";
import "./mediaScreen.css";

export type MediaHeader = { title: string; state: string | null; tone: "waiting" | "making" | "done" | "failed" | null; who: string; version: number };

export const headerOf = (item: Item | null, who: string, sample: string): MediaHeader =>
  item
    ? {
        title: mediaTitle(item.brief),
        state: MEDIA_STATE_WORD[item.state],
        tone: item.state === "review" ? "waiting" : item.state === "approved" ? "done" : item.state === "failed" ? "failed" : "making",
        who,
        version: item.version,
      }
    : { title: sample, state: null, tone: null, who: "", version: 1 };

/** A file's URL through the store, or null while loading (or when there is none). */
export function useItemFile(item: Item | null, part: "main" | "cover"): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const has = !!item && item.state !== "making" && (part === "cover" ? !!item.cover : !!item.file);
  const key = has ? `${item!.id}:${item!.file}:${item!.cover}:${part}` : "";
  useEffect(() => {
    setUrl(null);
    if (!key || !item) return;
    let live = true;
    fileUrl(item, part)?.then((u) => live && setUrl(u), () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return url;
}

/** A video's render report, once loaded. */
export function useItemReport(item: Item | null): RenderReport | null {
  const [report, setReport] = useState<RenderReport | null>(null);
  const key = item?.report && item.state !== "making" ? `${item.id}:${item.file}:${item.report}` : "";
  useEffect(() => {
    setReport(null);
    if (!key || !item) return;
    let live = true;
    void reportOf(item).then((r) => live && setReport(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return report;
}

// --- The staged samples, for a floor with nothing yet ------------------------------------------------
// Polly's own art (web/scripts/media-samples, rendered to public/media-samples): a three-scene
// teaser and a launch poster in three sizes, in the dithered skyline and sticker look.

const SAMPLES = "./media-samples/";
const SAMPLE_VIDEO = "Meet your new office";
const SAMPLE_POSTER = "Spring launch poster";
let sampleVideo: { still: string; stills: string[]; report: RenderReport } | null = null;
export function sampleVideoParts() {
  if (!sampleVideo) {
    const base = demoVideoReport("wall-sample", 8);
    const titles = ["Meet your new office", "Hire agents", "You're the boss"];
    const report = { ...base, width: 1920, height: 1080, scenes: base.scenes.map((sc, i) => ({ ...sc, title: titles[i] ?? sc.title })) };
    const stills = [1, 2, 3].map((n) => `${SAMPLES}video-${n}.png`);
    sampleVideo = { report, still: stills[0], stills };
  }
  return sampleVideo;
}
/** The sample poster's sizes, the first one shown large. */
export const SAMPLE_POSTERS = [
  { key: "portrait", url: `${SAMPLES}poster-portrait.png`, width: 1080, height: 1350 },
  { key: "story", url: `${SAMPLES}poster-story.png`, width: 1080, height: 1920 },
  { key: "square", url: `${SAMPLES}poster-square.png`, width: 1080, height: 1080 },
] as const;
export function samplePosterPicture() {
  return SAMPLE_POSTERS[0].url;
}
export const SAMPLE_TITLE: Record<MediaGroup, string> = { video: SAMPLE_VIDEO, posters: SAMPLE_POSTER };

// --- The bodies ------------------------------------------------------------------------------------

const PAD = 8;
const HEAD_H = 40;

function Head({ header, group }: { header: MediaHeader; group: MediaGroup }) {
  return (
    <header className="msh-head" style={{ height: HEAD_H }}>
      <span className="msh-kind" data-group={group}>
        {group === "video" ? "Video" : "Poster"}
      </span>
      <h2>{header.title}</h2>
      {header.version > 1 && <span className="msh-version">v{header.version}</span>}
      <span className="msh-gap" />
      {header.state && (
        <span className="msh-state" data-tone={header.tone ?? undefined}>
          {header.state}
        </span>
      )}
      {header.who && <span className="msh-who">{header.who}</span>}
    </header>
  );
}

type VideoProps = {
  header: MediaHeader;
  /** The piece (null on the sample). */
  item: Item | null;
  /** Its still (the cover, or the sample's frame). */
  still: string | null;
  /** A still for each scene, when there are (the sample's); else every scene shows `still`. */
  stills?: readonly string[];
  report: RenderReport | null;
  accent: string;
  /** Picked and up close: the video plays. */
  live?: boolean;
  targeted?: boolean;
  px: { w: number; h: number };
};

const NAMES_W = 96;
const STAGE_PAD = { x: 16, top: 14, bottom: 10 };
const TRANSPORT_H = 36;

export function VideoScreenBody({ header, item, still, stills, report, accent, live = false, targeted = false, px }: VideoProps) {
  // The stage is as tall as a 16:9 picture across the screen needs; the timeline takes the rest.
  const frameW = px.w - PAD * 2 - STAGE_PAD.x * 2;
  // On a wide screen (the review wall's 16:9) the picture leads: a slimmer timeline under it.
  const wide = px.w / px.h > 1.3;
  const stageH = Math.min(Math.round((frameW * 9) / 16) + STAGE_PAD.top + STAGE_PAD.bottom + 8 + TRANSPORT_H, Math.round(px.h * (wide ? 0.63 : 0.58)));
  const timelineH = px.h - PAD * 3 - HEAD_H - stageH;
  const [media, setMedia] = useState<Media | null>(null);
  const { time } = useMediaTime(live ? media : null);
  // The playhead: the video's moment while it plays, else where the still was taken.
  const duration = report?.duration ?? 0;
  const at = live && media ? time : Math.min(duration, 1.4);
  // The timeline's rows fill its height: the scenes with their stills, then up to five tracks.
  const inner = timelineH - 18 - 18;
  const scenesH = Math.round(inner * (wide ? 0.42 : 0.34));
  const tracks = useMemo(() => tracksOf(report).slice(0, wide ? 2 : 5), [report, wide]);
  const rowH = Math.max(wide ? 24 : 28, Math.min(52, Math.floor((inner - scenesH - 6 * (tracks.length + 1)) / Math.max(3, tracks.length))));
  const rows = { gridTemplateRows: `18px ${scenesH}px`, gridAutoRows: `${rowH}px` };
  const scenes = report?.scenes ?? [];
  const pct = (t: number) => `${duration > 0 ? (t / duration) * 100 : 0}%`;
  const ticks = duration > 0 ? Array.from({ length: Math.floor(duration) + 1 }, (_, i) => i).filter((t) => duration <= 12 || t % 2 === 0) : [];
  const scene = scenes.find((s) => at >= s.from && at < s.to) ?? null;

  // Plays muted and on a loop while live.
  useEffect(() => {
    if (!live || !media) return;
    media.muted = true;
    media.play();
    const again = media.subscribe(() => {
      if (media.paused && media.duration > 0 && media.currentTime >= media.duration - 0.05) {
        media.seek(0);
        media.play();
      }
    });
    return () => {
      again();
      media.pause();
    };
  }, [live, media]);

  return (
    <div className="msh" style={{ width: px.w, height: px.h, "--msh-accent": accent } as CSSProperties}>
      <Head header={header} group="video" />
      <section className="msh-stage" style={{ height: stageH }}>
        <div className="msh-frame">
          {still && <img className="msh-still" src={still} alt="" draggable={false} />}
          {live && item && (
            <span className="msh-live">
              <Screen item={item} onMedia={setMedia} muted />
            </span>
          )}
          {!still && !live && <p className="msh-none">{item?.state === "making" ? "Being made…" : "No preview yet"}</p>}
          {scene && <span className="msh-caption">{scene.title}</span>}
        </div>
        <div className="msh-transport">
          <span className="msh-play" aria-hidden />
          <span className="msh-time">
            {timecode(at, report?.fps || 30)}
            <span> / {timecode(duration, report?.fps || 30)}</span>
          </span>
          <span className="msh-scrub">
            <i style={{ width: pct(at) }} />
          </span>
        </div>
      </section>
      <section className="msh-timeline" style={{ height: timelineH }}>
        <div className="msh-names" style={{ width: NAMES_W, ...rows }}>
          <span className="msh-name is-ruler" />
          <span className="msh-name is-scenes">Scenes</span>
          {tracks.map((t, i) => {
            const kind = clipKind(t.clips[0]?.tag ?? "");
            return (
              <span key={t.track} className="msh-name" data-kind={kind}>
                {kind === "text" ? "Text" : kind === "image" ? "Images" : kind === "footage" ? "Footage" : "Sound"}
                {tracks.filter((o) => clipKind(o.clips[0]?.tag ?? "") === kind).length > 1 ? ` ${tracks.filter((o, j) => j <= i && clipKind(o.clips[0]?.tag ?? "") === kind).length}` : ""}
              </span>
            );
          })}
        </div>
        <div className="msh-lanes" style={rows}>
          <div className="msh-ruler">
            {ticks.map((t) => (
              <span key={t} style={{ left: pct(t) }}>
                {clock(t)}
              </span>
            ))}
          </div>
          <div className="msh-lane is-scenes">
            {scenes.map((s, i) => (
              <span key={i} className="msh-scene" data-on={(at >= s.from && at < s.to) || undefined} style={{ left: pct(s.from), width: pct(s.to - s.from) }}>
                <span className="msh-scene-name">
                  <b>{String(i + 1).padStart(2, "0")}</b> {s.title}
                </span>
                <span className="msh-scene-still">{(stills?.[i] ?? still) && <img src={stills?.[i] ?? still ?? ""} alt="" draggable={false} />}</span>
              </span>
            ))}
          </div>
          {tracks.map((t) => (
            <div key={t.track} className="msh-lane">
              {t.clips.map((c) => (
                <span key={c.id} className="msh-clip" data-kind={clipKind(c.tag)} style={{ left: pct(c.from), width: pct(c.to - c.from) }}>
                  {c.label}
                </span>
              ))}
            </div>
          ))}
          {duration > 0 && <span className="msh-head-line" style={{ left: pct(at) }} />}
          {!report && <p className="msh-none is-small">{item?.state === "making" ? "The timeline shows once it is rendered" : "No timeline yet"}</p>}
        </div>
      </section>
      {targeted && <i className="msh-target" style={{ borderColor: accent }} />}
    </div>
  );
}

type PosterProps = {
  header: MediaHeader;
  /** The poster's picture (or the sample's). */
  picture: string | null;
  /** The other sizes and versions down the left: their pictures and a word each. */
  side: { key: string; url: string | null; word: string; current: boolean }[];
  accent: string;
  /** The poster's width over its height. */
  aspect: number;
  making?: boolean;
  targeted?: boolean;
  px: { w: number; h: number };
};

const STRIP_H = 132;
const CANVAS_PAD = 40;
/** On a wide screen the sizes and versions stand in a column this wide right of the canvas. */
const SIDE_W = 196;
const GAP = 8;

export function PosterScreenBody({ header, picture, side, accent, aspect, making = false, targeted = false, px }: PosterProps) {
  // A wide screen (the posters wall's, 16:9) puts the canvas left and the sizes in a column right
  // of it; a tall one stacks them, the sizes along the foot.
  const wide = px.w / px.h > 1.3;
  const rowH = px.h - PAD * 2 - HEAD_H - GAP;
  const canvas = wide ? { w: px.w - PAD * 2 - SIDE_W - GAP, h: rowH } : { w: px.w - PAD * 2, h: px.h - PAD * 4 - HEAD_H - STRIP_H };
  // The poster fitted whole in the canvas, sized here so its shadow hugs it.
  const room = { w: canvas.w - CANVAS_PAD * 2, h: canvas.h - CANVAS_PAD * 2 };
  const a = aspect > 0 ? aspect : 1;
  const fit = room.w / room.h > a ? { w: Math.round(room.h * a), h: room.h } : { w: room.w, h: Math.round(room.w / a) };
  const sizes = (
    <aside className={wide ? "msh-strip is-column" : "msh-strip"} style={wide ? { width: SIDE_W } : { height: STRIP_H }}>
      <p className="msh-side-label">{side.length > 1 ? "Sizes and versions" : "This poster"}</p>
      <div className="msh-thumbs">
        {side.slice(0, wide ? 4 : 5).map((s) => (
          <span key={s.key} className="msh-thumb" data-current={s.current || undefined}>
            <span className="msh-thumb-pic">{s.url && <img src={s.url} alt="" draggable={false} />}</span>
            <span className="msh-thumb-word">{s.word}</span>
          </span>
        ))}
      </div>
    </aside>
  );
  const board = (
    <section className="msh-canvas" style={wide ? { width: canvas.w, height: canvas.h } : { height: canvas.h }}>
      {picture ? <img src={picture} alt="" draggable={false} style={{ width: fit.w, height: fit.h }} /> : <p className="msh-none">{making ? "Being made…" : "No poster yet"}</p>}
    </section>
  );
  return (
    <div className="msh is-light" style={{ width: px.w, height: px.h, "--msh-accent": accent } as CSSProperties}>
      <Head header={header} group="posters" />
      {wide ? (
        <div className="msh-poster-row" style={{ height: rowH }}>
          {board}
          {sizes}
        </div>
      ) : (
        <>
          {board}
          {sizes}
        </>
      )}
      {targeted && <i className="msh-target" style={{ borderColor: accent }} />}
    </div>
  );
}
