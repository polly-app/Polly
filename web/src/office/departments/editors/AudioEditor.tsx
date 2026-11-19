// The Audio editor's stage: the sound's waveform large, with the playhead, a ruler and the notes
// placed at moments (a click on the waveform starts one there), the transport, and how loud it is
// in plain words. Comparing shows the version before as a second waveform above.
//
// Keys: Space play and pause · ← → half a second back and on · Home start

import { useCallback, useEffect, useRef, useState } from "react";
import type { Item, Note } from "../types";
import { clock, timecode } from "../work";
import type { StageProps } from "./EditorShell";
import { Icon } from "./icons";
import { elementMedia, loudnessWord, type Media, soundOf, useMediaTime } from "./media";
import { orderNotes } from "./notes";
import { useFileUrl } from "./Screen";
import { Waveform } from "./Timeline";

type Sound = { peaks: number[]; rmsDb: number; duration: number };

function useSound(item: Item): { url: string | null; sound: Sound | null; failed: boolean } {
  const { url, broken } = useFileUrl(item);
  const [sound, setSound] = useState<Sound | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setSound(null);
    setFailed(false);
    if (!url) return;
    let live = true;
    void soundOf(url, 900).then((s) => {
      if (!live) return;
      if (s) setSound(s);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return { url, sound, failed: failed || broken };
}

export function AudioStage({ item, other, notes, pending, canNote, onPick, onPickNote, register, compare }: StageProps) {
  const { url, sound, failed } = useSound(item);
  const before = useSound(other ?? item);
  const audio = useRef<HTMLAudioElement>(null);
  const [media, setMedia] = useState<Media | null>(null);
  useEffect(() => {
    if (audio.current) setMedia(elementMedia(audio.current));
  }, [url]);
  const { time, duration: playing, paused } = useMediaTime(media);
  const duration = playing || sound?.duration || 0;

  const toggle = useCallback(() => {
    if (!media) return;
    if (media.paused) media.play();
    else media.pause();
  }, [media]);

  useEffect(() => {
    register({
      jump(note: Note) {
        if (!media || note.at === null) return;
        media.pause();
        media.seek(note.at);
      },
      keys(e) {
        if (e.code === "Space") !e.repeat && toggle();
        else if (e.code === "ArrowLeft") media?.seek(media.currentTime - 0.5);
        else if (e.code === "ArrowRight") media?.seek(media.currentTime + 0.5);
        else if (e.code === "Home") media?.seek(0);
        else return false;
        return true;
      },
    });
    return () => register(null);
  });

  const loud = sound ? loudnessWord(sound.rmsDb) : null;
  const order = orderNotes(notes);
  const pct = (t: number) => `${duration > 0 ? (t / duration) * 100 : 0}%`;
  const ticks = duration > 0 ? Array.from({ length: Math.floor(duration) + 1 }, (_, i) => i).filter((t) => duration <= 12 || t % Math.ceil(duration / 10) === 0) : [];

  const lane = (s: Sound | null, label: string, main: boolean) => (
    <div className="med-audio-lane" data-main={main || undefined}>
      {label && <span className="med-audio-label">{label}</span>}
      <div
        className="med-audio-wave"
        data-enabled={(main && canNote) || undefined}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const at = Math.max(0, Math.min(duration, ((e.clientX - r.left) / r.width) * duration));
          media?.pause();
          media?.seek(at);
          if (main && canNote && !e.altKey) onPick({ at, x: (e.clientX - r.left) / r.width, y: 0.5, element: null });
        }}
      >
        {s ? <Waveform peaks={s.peaks} className="med-audio-canvas" /> : <span className="med-quiet">{failed ? "This sound could not be read." : "Reading the sound…"}</span>}
        {main && <span className="med-tl-head" style={{ left: pct(time) }} aria-hidden />}
        {main &&
          notes
            .filter((n) => n.at !== null)
            .map((n) => (
              <button
                key={n.id}
                type="button"
                tabIndex={-1}
                className="med-tl-marker"
                data-state={n.state}
                style={{ left: pct(n.at ?? 0) }}
                title={n.text}
                onClick={(e) => {
                  e.stopPropagation();
                  onPickNote(n);
                  media?.pause();
                  media?.seek(n.at ?? 0);
                }}
              >
                {order.indexOf(n) + 1}
              </button>
            ))}
        {main && pending?.at != null && (
          <span className="med-tl-marker is-pending" style={{ left: pct(pending.at) }} aria-hidden>
            +
          </span>
        )}
      </div>
    </div>
  );

  return (
    <section className="med-card med-preview" aria-label="Preview">
      {url && <audio ref={audio} src={url} preload="auto" />}
      <div className="med-audio-stage">
        <div className="med-audio-ruler" aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ left: pct(t) }}>
              {clock(t)}
            </span>
          ))}
        </div>
        {other && lane(before.sound, `v${other.version}`, false)}
        {lane(sound, other ? `v${item.version}` : "", true)}
      </div>
      <div className="med-transport">
        <span className="med-timecode">
          {timecode(time, 100).slice(3)} <span>/ {timecode(duration, 100).slice(3)}</span>
        </span>
        <div className="med-transport-mid">
          <button type="button" tabIndex={-1} className="med-play" aria-label={paused ? "Play" : "Pause"} title="Play and pause (Space)" onClick={toggle} disabled={!media}>
            <Icon name={paused ? "play" : "pause"} size={18} />
          </button>
        </div>
        <div className="med-transport-end">
          {loud && (
            <span className="med-loud" title="How loud it is overall">
              Loudness
              <span className="med-badge" data-tone={loud.tone}>
                {loud.word}
              </span>
            </span>
          )}
          <button type="button" tabIndex={-1} className="med-iconbtn" aria-pressed={compare.on} aria-label="Compare with the version before" title="Compare with the version before (V)" onClick={compare.toggle} disabled={!compare.can}>
            <Icon name="compare" />
          </button>
        </div>
      </div>
    </section>
  );
}
