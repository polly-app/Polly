// One studio wall screen as live HTML (shown through ScreenHtml when it is near enough to read).
// Laid out on the canvas texture's 1024 x 576 grid with its colours and sizes (studioScreen.ts),
// so the hand-over from the texture is only a gain in sharpness. The picked Video screen plays its
// newest render in a real <video>. Read-only: F opens the editor.

import { type CSSProperties, useEffect, useState } from "react";
import { readDemoVideo } from "../demo";
import type { FilePart } from "../departmentApi";
import { fileUrl, useDepartments } from "../departmentStore";
import type { Item, WorkGroup } from "../types";
import { GROUP_WORD } from "../work";
import { type ScreenColours, SCREEN_H, SCREEN_W, screenSummary, type WhoOf } from "./studioScreen";
import "./studioScreenHtml.css";

/** The file to show for an item on this screen, as the texture picks it (none when it has none). */
const partFor = (group: WorkGroup, item: Item): FilePart | null => (group === "posters" ? "main" : item.cover ? "cover" : null);

function useFile(item: Item | null | undefined, part: FilePart | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const key = item && part && item.file ? `${item.id}:${item.file}:${part}` : "";
  useEffect(() => {
    setUrl(null);
    if (!item || !part || !key) return;
    let live = true;
    fileUrl(item, part)?.then((u) => live && setUrl(u), () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return url;
}

function Picture({ group, item, fit }: { group: WorkGroup; item: Item; fit: "contain" | "cover" }) {
  const url = useFile(item, partFor(group, item));
  return <span className="ssh-pic">{url && <img src={url} alt="" draggable={false} style={{ objectFit: fit }} />}</span>;
}

/** The newest render, playing (muted, looped) while the screen is picked. */
function Playing({ item }: { item: Item }) {
  const url = useFile(item, "main");
  if (!url || readDemoVideo(url)) return null;
  return <video className="ssh-video" src={url} muted loop autoPlay playsInline />;
}

type Props = { deptId: string; group: WorkGroup; colours: ScreenColours; targeted: boolean; who: WhoOf; teamId?: string | null };

export function StudioScreenHtml({ deptId, group, colours: c, targeted, who, teamId = null }: Props) {
  const { data } = useDepartments();
  const s = screenSummary(data, deptId, group, who, teamId);
  const style = {
    width: SCREEN_W,
    height: SCREEN_H,
    "--ssh-bg": c.background,
    "--ssh-panel": c.panel,
    "--ssh-text": c.text,
    "--ssh-muted": c.muted,
    "--ssh-accent": c.accent,
    "--ssh-warn": c.warn,
  } as CSSProperties;
  if (!s) {
    return (
      <div className="ssh" style={style}>
        <p className="ssh-connecting">Connecting…</p>
      </div>
    );
  }
  const parts = [s.waiting.length ? `${s.waiting.length} waiting for you` : "", s.making.length ? `${s.making.length} being made` : ""].filter(Boolean);
  const n = s.newest;
  const video = targeted && group === "video" && n?.file && n.state !== "making" ? n : null;
  return (
    <div className="ssh" style={style} data-targeted={targeted || undefined}>
      <header className="ssh-head">
        <h2>{s.title}</h2>
        <span data-warn={s.waiting.length > 0 || undefined}>{parts.join("  ·  ") || "Nothing waiting"}</span>
      </header>
      <section className="ssh-newest">
        <div className="ssh-hero">
          {n ? <Picture group={group} item={n} fit={group === "posters" || group === "designs" ? "contain" : "cover"} /> : <span className="ssh-pic" />}
          {video && <Playing item={video} />}
          {!n && <p className="ssh-none">No {GROUP_WORD[group].many} yet</p>}
        </div>
        {n && (
          <>
            <p className="ssh-brief">{n.brief}</p>
            <p className="ssh-meta">{n.state === "approved" ? `Newest · approved · v${n.version}` : `Newest · waiting for you · v${n.version}`}</p>
          </>
        )}
      </section>
      <section className="ssh-side">
        <div className="ssh-making-block">
        <h3>Making now</h3>
        {s.making.length ? (
          s.making.map((m) => (
            <div key={m.item.id} className="ssh-making">
              <b>{m.item.brief}</b>
              <span className="ssh-bar">
                <i style={{ width: `max(6px, ${(m.done ?? 0.05) * 100}%)` }} />
              </span>
              <small>{[m.done === null ? m.stage : `${m.stage} · ${Math.round(m.done * 100)}%`, m.who].filter(Boolean).join(" · ")}</small>
            </div>
          ))
        ) : (
          <p className="ssh-quiet">Nothing right now</p>
        )}
        </div>
        <h3 className="ssh-waiting-head">Waiting for you</h3>
        {s.waiting.length ? (
          <div className="ssh-thumbs">
            {s.waiting.slice(0, 3).map((item) => (
              <Picture key={item.id} group={group} item={item} fit="cover" />
            ))}
          </div>
        ) : (
          <p className="ssh-quiet ssh-caught-up">All caught up</p>
        )}
      </section>
    </div>
  );
}
