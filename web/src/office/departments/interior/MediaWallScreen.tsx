// One of the Media Studio's two wall screens (Video, Posters): the editor's view of the piece the
// floor shows (`shownMedia`: a team's floor its newest, a studio floor the one updated last), read
// only, or a staged sample while the floor has none. F opens that piece in its editor (`deptUi`).
// Drawn through PaintedScreen: live HTML up close (where the picked Video screen plays), a texture
// painted from the same markup far away.

import { useMemo } from "react";
import type { Mesh } from "three";
import { useDepartments } from "../departmentStore";
import type { Item, MediaGroup } from "../types";
import { groupOf } from "../work";
import { shownMedia } from "./mediaScreen";
import { headerOf, type MediaHeader, PosterScreenBody, SAMPLE_POSTERS, SAMPLE_TITLE, samplePosterPicture, sampleVideoParts, useItemFile, useItemReport, VideoScreenBody } from "./MediaScreenBody";
import { PaintedScreen } from "./PaintedScreen";
import { mediaPx, type WallScreen } from "./screenLayout";
import type { ScreenColours, WhoOf } from "./studioScreen";

type Props = {
  deptId: string;
  group: MediaGroup;
  screen: WallScreen;
  colours: ScreenColours;
  targeted: boolean;
  who: React.RefObject<WhoOf>;
  teamId: string | null;
  onMesh(m: Mesh | null): void;
};

/** "Theo" for an agent id (the wall's `who` says "Theo, floor 2"). */
const nameOf = (who: React.RefObject<WhoOf>, id: string) => (id ? (who.current?.(id) ?? "").split(",")[0].trim() : "");

export function MediaWallScreen(props: Props) {
  return props.group === "video" ? <VideoWall {...props} /> : <PosterWall {...props} />;
}

function useHeader(item: Item | null, props: Props): MediaHeader {
  const { data } = useDepartments();
  const owner = item ? (data.jobs[item.jobId]?.ownerId ?? "") : "";
  return useMemo(
    () => headerOf(item, nameOf(props.who, item?.madeBy ?? "") || nameOf(props.who, owner), SAMPLE_TITLE[props.group]),
    // The header's words, not the item's every change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [item?.id, item?.state, item?.version, item?.brief, item?.madeBy, owner, props.group, props.who],
  );
}

function VideoWall(props: Props) {
  const { data } = useDepartments();
  const item = shownMedia(data, props.deptId, "video", props.teamId);
  const header = useHeader(item, props);
  const cover = useItemFile(item, "cover");
  const loaded = useItemReport(item);
  const sample = item ? null : sampleVideoParts();
  const still = item ? cover : sample!.still;
  const report = item ? loaded : sample!.report;
  const px = useMemo(() => mediaPx(props.screen), [props.screen]);
  const body = (targeted: boolean) => <VideoScreenBody header={header} item={item} still={still} stills={sample?.stills} report={report} accent={props.colours.accent} live={targeted && !!item && item.state !== "making"} targeted={targeted} px={px} />;
  return <PaintedScreen screen={props.screen} px={px} accent={props.colours.accent} targeted={props.targeted} onMesh={props.onMesh} body={body} sig={[header, still, report, item?.id]} />;
}

function PosterWall(props: Props) {
  const { data } = useDepartments();
  const item = shownMedia(data, props.deptId, "posters", props.teamId);
  const header = useHeader(item, props);
  const main = useItemFile(item, "main");
  // The other sizes of the same brief (newest version of each), then this one's older versions.
  const others = useMemo(() => {
    if (!item) return [];
    const best = new Map<string, Item>();
    for (const i of Object.values(data.items)) {
      if (i.jobId !== item.jobId || groupOf(i.kind) !== "posters" || i.archivedAt != null || i.state === "making" || !i.file) continue;
      const key = i.group || i.id;
      const seen = best.get(key);
      if (!seen || i.version > seen.version) best.set(key, i);
    }
    const sizes = [...best.values()].sort((a, b) => a.createdAt - b.createdAt);
    const older = Object.values(data.items)
      .filter((i) => (i.group || i.id) === (item.group || item.id) && i.id !== item.id && i.file)
      .sort((a, b) => b.version - a.version);
    return [...sizes, ...older].slice(0, 5);
  }, [data.items, item]);
  const urls = useSideUrls(others);
  const picture = item ? main : samplePosterPicture();
  const side = item
    ? others.map((o) => {
        const f = data.jobs[o.jobId]?.format;
        const sameResult = (o.group || o.id) === (item.group || item.id);
        return { key: o.id, url: urls[o.id] ?? null, word: sameResult && o.id !== item.id ? `v${o.version}` : f?.width ? `${f.width} × ${f.height}` : `v${o.version}`, current: o.id === item.id };
      })
    : SAMPLE_POSTERS.map((p, i) => ({ key: p.key, url: p.url, word: `${p.width} × ${p.height}`, current: i === 0 }));
  const sideSig = side.map((s) => `${s.key}:${s.url ?? ""}:${s.current}`).join("|");
  const f = item ? data.jobs[item.jobId]?.format : null;
  const aspect = f && f.width && f.height ? f.width / f.height : item ? 1 : 1080 / 1350;
  const px = useMemo(() => mediaPx(props.screen), [props.screen]);
  const body = (targeted: boolean) => <PosterScreenBody header={header} picture={picture} side={side} accent={props.colours.accent} aspect={aspect} making={item?.state === "making"} targeted={targeted} px={px} />;
  return <PaintedScreen screen={props.screen} px={px} accent={props.colours.accent} targeted={props.targeted} onMesh={props.onMesh} body={body} sig={[header, picture, sideSig, aspect]} />;
}

/** The pictures of a few posters, by item id, filled in as they load. */
function useSideUrls(items: Item[]): Record<string, string> {
  const key = items.map((i) => `${i.id}:${i.file}`).join("|");
  const a = useItemFile(items[0] ?? null, "main");
  const b = useItemFile(items[1] ?? null, "main");
  const c = useItemFile(items[2] ?? null, "main");
  const d = useItemFile(items[3] ?? null, "main");
  const e = useItemFile(items[4] ?? null, "main");
  return useMemo(() => {
    const out: Record<string, string> = {};
    [a, b, c, d, e].forEach((u, i) => {
      if (u && items[i]) out[items[i].id] = u;
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, a, b, c, d, e]);
}
