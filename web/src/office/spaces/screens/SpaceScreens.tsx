// A floor's space screens (`layout.spaceScreens`: two on an HQ office floor, one on a studio floor).
// The walls and bezels are the shell's (`features`); this draws what each screen shows (its space,
// worked out by screenChoice.ts from the user's choice, the floor's team or department, and who
// sits beside it): a picture from afar (spaceCard.ts, one 1024 x 576 canvas per screen, redrawn
// only when what it shows changes), and, on the floor the player is on, the live page over it once
// the screen is large in view (worldScreen/ScreenHtml). Standing in front of a screen on that floor
// offers F (spaceScreenUi.ts), checked five times a second on a timer, not per frame.
//
// The meshes stay mounted with the floor, so the floor's warm-up compiles and uploads them before
// it shows. Coordinates are building-local with y up from the building's base.

import { useEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, type Group, MeshBasicMaterial, SRGBColorSpace, Vector3 } from "three";
import { portraitUrl } from "../../characters/catalog";
import { useTowerPlan } from "../../departments/towerFloors";
import { playerPose } from "../../explore/Explorer";
import { useAgentAvatars } from "../../hub/avatars";
import { currentBuilding } from "../../interior/building";
import { useDeskState } from "../../interior/deskStore";
import { floorY } from "../../interior/dimensions";
import type { Theme } from "../../interior/themes";
import type { FloorLayout, SpaceScreen as Spot } from "../../interior/types";
import { teamOnFloor } from "../../teams/teamFloors";
import { useTeams } from "../../teams/teamsStore";
import { ScreenHtml } from "../../worldScreen/ScreenHtml";
import { ago, type Owner } from "../owners";
import { SpaceFrame } from "../SpaceFrame";
import { useSpaceDoc, useSpaces } from "../spacesStore";
import { useOwners } from "../useOwners";
import { EMPTY_COLOURS, EMPTY_H, EMPTY_W } from "./emptyPicture";
import { EmptyScreenHtml } from "./EmptyScreenHtml";
import { EmptyScreenLive } from "./EmptyScreenLive";
import { drawEmptyScreen, emptyFonts, W as EMPTY_PX } from "./emptyScreen";
import { CARD_H, CARD_W, cardKey, type CardView, drawCard, SPACE_COLOURS } from "./spaceCard";
import { hqScreen, type ScreenContext, screenLabel, screenSpace, studioScreen } from "./screenChoice";
import { spaceScreenUi } from "./spaceScreenUi";

/** The live page's own size: 16:9, as the screens. */
const HTML_PX = { w: 1280, h: 720 } as const;
/** How close the player must stand, in front of it, for F (metres). */
const REACH = 4.4;

type Props = { layout: FloorLayout; theme: Theme; shown: boolean };

export function SpaceScreens({ layout, theme, shown }: Props) {
  const screens = layout.spaceScreens ?? [];
  const b = currentBuilding();
  const desks = useDeskState();
  const { teams } = useTeams();
  const { spaces, screens: choices } = useSpaces();
  const plan = useTowerPlan(b.deptId);
  const places = useMemo(() => plan?.seats ?? new Map<string, { level: number; desk: number }>(), [plan]);
  const team = b.deptId ? null : teamOnFloor(teams, layout.level);
  const contexts = useMemo(
    () =>
      screens.map((s): ScreenContext => {
        const n = Number(/-S(\d+)$/.exec(s.id)?.[1] ?? "1");
        return b.deptId ? studioScreen(b.deptId, layout.level, places, plan?.floors.find((f) => f.level === layout.level)?.teamId ?? null) : hqScreen(layout.level, n, desks.assignment, team?.id ?? null);
      }),
    [screens, b.deptId, layout.level, places, plan, desks.assignment, team?.id],
  );
  if (screens.length === 0) return null;
  return (
    <group position-y={floorY(layout.level, 0)}>
      {screens.map((s, i) => (
        <Screen key={s.id} spot={s} ctx={contexts[i]} spaceId={screenSpace(contexts[i], choices, spaces).spaceId} theme={theme} shown={shown} label={screenLabel(layout.level, s.id, !!b.deptId)} />
      ))}
    </group>
  );
}

type ScreenProps = { spot: Spot; ctx: ScreenContext; spaceId: string | null; theme: Theme; shown: boolean; label: string };

function Screen({ spot, ctx, spaceId, theme, shown, label }: ScreenProps) {
  const { spaces } = useSpaces();
  const ownerOf = useOwners();
  const avatarOf = useAgentAvatars();
  const meta = spaceId ? spaces[spaceId] : undefined;
  const owner: Owner | null = useMemo(() => (meta ? ownerOf(meta.ownerId) : null), [meta, ownerOf]);
  const group = useRef<Group>(null);

  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, []);
  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  // What the picture shows, with the age in minutes so it moves on as time passes.
  const minute = useMinute(!!meta);
  const view: CardView | null = useMemo(() => {
    if (!meta || !owner) return null;
    return {
      title: meta.title,
      owner: owner.label,
      word: owner.word,
      letters: owner.name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join(""),
      summary: meta.summary,
      highlights: meta.highlights,
      updated: `Updated ${ago(meta.updatedAt, minute)}`,
      version: meta.version,
    };
  }, [meta, owner, minute]);

  // The owner's face, decoded before it is drawn.
  const faceUrl = owner?.agent ? portraitUrl(avatarOf(owner.agent)) : null;
  const face = useImage(faceUrl);

  const last = useRef("");
  useEffect(() => {
    const draw = () => {
      const c = gfx.canvas.getContext("2d");
      if (!c) return;
      // An empty screen in the default look: the sticker board's still (emptyScreen.ts).
      if (!view && theme === "default") {
        if (last.current === "empty") return;
        last.current = "empty";
        drawEmptyStill(c);
        gfx.texture.needsUpdate = true;
        return;
      }
      const colours = view ? SPACE_COLOURS : EMPTY_COLOURS[theme];
      const key = cardKey(view, colours, !!face);
      if (key === last.current) return;
      last.current = key;
      drawCard(c, view, colours, face ?? undefined);
      gfx.texture.needsUpdate = true;
    };
    draw();
    // Once the bundled fonts have loaded, draw again with them.
    let live = true;
    void Promise.all([document.fonts?.ready, emptyFonts()]).then(() => {
      if (!live) return;
      last.current = "";
      draw();
    });
    return () => {
      live = false;
    };
  }, [gfx, view, theme, face]);

  // The walk-up check, on the floor the player is on: in front of the screen, within reach.
  const near = useRef({ spaceId, title: meta?.title ?? "", ctx, label });
  near.current = { spaceId, title: meta?.title ?? "", ctx, label };
  useEffect(() => {
    if (!shown) return;
    const at = new Vector3();
    const normal = new Vector3();
    let mine = false;
    const timer = window.setInterval(() => {
      const g = group.current;
      if (!g) return;
      g.getWorldPosition(at);
      normal.set(0, 0, 1).transformDirection(g.matrixWorld);
      const ox = playerPose.x - at.x;
      const oz = playerPose.z - at.z;
      const front = ox * normal.x + oz * normal.z;
      const close = front > 0.4 && Math.hypot(ox, oz) < REACH && Math.abs(playerPose.y - (at.y - spot.y)) < 1.5;
      if (close) {
        const n = near.current;
        mine = true;
        spaceScreenUi.setNear({ key: n.ctx.key, label: n.label, ctx: n.ctx, spaceId: n.spaceId, title: n.title });
      } else if (mine) {
        mine = false;
        spaceScreenUi.setNear(null, near.current.ctx.key);
      }
    }, 200);
    return () => {
      window.clearInterval(timer);
      if (mine) spaceScreenUi.setNear(null, near.current.ctx.key);
    };
  }, [shown, spot.y]);

  return (
    <group ref={group} position={[spot.x, spot.y, spot.z]} rotation-y={spot.yaw}>
      <mesh material={gfx.material}>
        <planeGeometry args={[spot.w, spot.h]} />
      </mesh>
      {shown && (
        <ScreenHtml width={spot.w} height={spot.h} px={HTML_PX} maxZoom={2}>
          <LivePage spaceId={spaceId} theme={theme} />
        </ScreenHtml>
      )}
    </group>
  );
}

/** The empty screen's still, scaled to the screen's picture. */
function drawEmptyStill(c: CanvasRenderingContext2D) {
  c.save();
  c.clearRect(0, 0, CARD_W, CARD_H);
  const k = CARD_W / EMPTY_PX;
  c.scale(k, k);
  drawEmptyScreen(c, 0);
  c.restore();
}

/** The live page up close: the space as it runs, or the empty state. */
function LivePage({ spaceId, theme }: { spaceId: string | null; theme: Theme }) {
  const { spaces } = useSpaces();
  const meta = spaceId ? spaces[spaceId] : undefined;
  const doc = useSpaceDoc(meta ? spaceId : null);
  if (meta && doc && spaceId) return <SpaceFrame className="sps-live" spaceId={spaceId} doc={doc} title={meta.title} surface="screen" saves={false} />;
  // The page is on its way: its light background, so the swap from the picture shows no flash.
  if (meta) return <div className="sps-live" />;
  if (theme === "default") return <EmptyScreenLive width={HTML_PX.w} height={HTML_PX.h} />;
  return (
    <div style={{ width: HTML_PX.w, height: HTML_PX.h, overflow: "hidden" }}>
      <div style={{ width: EMPTY_W, height: EMPTY_H, transform: `scale(${HTML_PX.w / EMPTY_W})`, transformOrigin: "0 0" }}>
        <EmptyScreenHtml colours={EMPTY_COLOURS[theme]} />
      </div>
    </div>
  );
}

/** The time to the minute, moving on once a minute while `on` (for "Updated 2 min ago"). */
function useMinute(on: boolean): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Math.floor(Date.now() / 60_000) * 60_000), 60_000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

/** An image loaded and decoded, or null until it is (or when it fails). */
function useImage(url: string | null): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    setImg(null);
    if (!url) return;
    let live = true;
    const el = new Image();
    el.src = url;
    el.decode().then(
      () => live && setImg(el),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [url]);
  return img;
}
