// The UI Studio's one wall screen (Designs): the live canvas of the floor's design file
// (`shownDesign`: a team's floor shows its canvas, a studio floor the one updated last), read-only,
// or a staged sample file while the floor has none.
//
// Drawn through PaintedScreen: live HTML (DesignScreenBody) up close, a texture painted from the
// same markup far away.

import { useEffect, useMemo, useState } from "react";
import type { Mesh } from "three";
import { SAMPLE_SELECTED, sampleCanvas } from "../../design/sampleCanvas";
import { fileUrl, useDepartments } from "../departmentStore";
import { designTitle } from "../designs/designFiles";
import type { Item } from "../types";
import { DESIGN_STATE_WORD, shownDesign } from "./designScreen";
import { type DesignHeader, DesignScreenBody } from "./DesignScreenBody";
import { PaintedScreen } from "./PaintedScreen";
import type { WallScreen } from "./screenLayout";
import { SCREEN_H, SCREEN_W, type ScreenColours, type WhoOf } from "./studioScreen";
import { useDesignFile } from "./useDesignFile";

const HTML_PX = { w: SCREEN_W, h: SCREEN_H } as const;

const tone = (state: Item["state"]): DesignHeader["tone"] => (state === "review" ? "waiting" : state === "approved" ? "done" : state === "failed" ? null : "making");

type Props = {
  deptId: string;
  screen: WallScreen;
  colours: ScreenColours;
  targeted: boolean;
  who: React.RefObject<WhoOf>;
  teamId: string | null;
  onMesh(m: Mesh | null): void;
};

export function DesignWallScreen({ deptId, screen, colours, targeted, who, teamId, onMesh }: Props) {
  const { data } = useDepartments();
  const item = shownDesign(data, deptId, teamId);
  const file = useDesignFile(deptId, item?.id ?? null);
  const empty = !item;
  const sample = useMemo(() => (empty ? sampleCanvas() : null), [empty]);
  const cover = useCover(file.failed ? item : null);

  const header: DesignHeader = useMemo(() => {
    if (!item) return { title: sample?.name ?? "Components", state: null, tone: null, who: "", version: 1 };
    const name = (id: string) => (id ? (who.current?.(id) ?? "").split(",")[0].trim() : "");
    return {
      title: designTitle(item.brief),
      state: DESIGN_STATE_WORD[item.state],
      tone: tone(item.state),
      who: name(item.madeBy) || name(data.jobs[item.jobId]?.ownerId ?? ""),
      version: item.version,
    };
    // The header's words, not the item's every change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, item?.state, item?.version, item?.brief, item?.madeBy, sample, who]);

  const doc = item ? file.doc : sample;
  const selected = item ? null : SAMPLE_SELECTED;
  const body = (targetedHere: boolean) => (
    <DesignScreenBody header={header} doc={doc} assets={file.assets} selected={selected} accent={colours.accent} cover={cover} targeted={targetedHere} />
  );

  return <PaintedScreen screen={screen} px={HTML_PX} accent={colours.accent} targeted={targeted} onMesh={onMesh} body={body} sig={[header, doc, file.assets, cover, selected]} />;
}

/** The file's cover picture, for while the file itself cannot be loaded. */
function useCover(item: Item | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const key = item?.cover ? `${item.id}:${item.cover}` : "";
  useEffect(() => {
    setUrl(null);
    if (!item || !key) return;
    let live = true;
    fileUrl(item, "cover")?.then((u) => live && setUrl(u), () => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return url;
}
