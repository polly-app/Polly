// The lobby directory: the screen on the kiosk just inside the doors. It lists the building top
// to bottom the way the lift tablet does (CEO office, Amenity floor, every office floor with who
// works there and how many are busy, the lobby), so a visitor can see where everyone is before
// stepping into the lift. Drawn on a canvas when the roster, the desks or the floor list change,
// never per frame.
//
// Coordinates are HQ-local with y up from the HQ base, as in the other floor components.

import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { useAmenity } from "./amenityStore";
import { useDeskState } from "./deskStore";
import { floorY } from "./dimensions";
import { floorDetail, floorLabel, floorSummary } from "./floorLabel";
import { FURNITURE_SIZE } from "./furniture";
import { useInterior } from "./interiorStore";
import { paletteFor } from "./palette";
import { useRoster } from "./roster";
import { useTeamFloorNames } from "../teams/floorNames";
import { tabletEntries } from "./tabletEntries";
import { floorNumber, inHq } from "./building";
import { isOfficeLevel } from "./officeLevels";
import type { Theme } from "./themes";
import type { FloorLayout } from "./types";

const W = 512;
const H = 1000;
/** The screen face on the kiosk: from 0.3 m up to 8 cm under its top, 5 cm in from each side. */
const KIOSK = FURNITURE_SIZE.kiosk;
const FACE = { w: KIOSK.w - 0.1, y0: 0.3, y1: KIOSK.h - 0.08 };

type Row = { key: string; label: string; detail: string; isNew: boolean };

/** Brand type (shared/base.css): Anton for the big title and floor keys, Urbanist for the rest. */
const DISPLAY = '"Anton", Impact, sans-serif';
const TEXT = '"Urbanist", -apple-system, system-ui, sans-serif';

/** Becomes true once the bundled fonts are loaded, so the canvas can be drawn again with them. */
function useBrandFonts(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts) return;
    let live = true;
    Promise.all([fonts.load(`400 44px ${DISPLAY}`), fonts.load(`800 28px ${TEXT}`)]).then(
      () => live && setReady(true),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return ready;
}

function draw(canvas: HTMLCanvasElement, rows: Row[], theme: Theme) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const p = paletteFor(theme);
  const css = (c: { getHexString(): string }) => `#${c.getHexString()}`;
  ctx.fillStyle = css(p.screenBackground);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = css(p.liftTrim);
  ctx.fillRect(36, 92, W - 72, 4);
  ctx.fillStyle = css(p.screenText);
  ctx.textBaseline = "middle";
  ctx.font = `400 48px ${DISPLAY}`;
  ctx.fillText("Polly HQ", 36, 50);
  ctx.globalAlpha = 0.6;
  ctx.font = `700 22px ${TEXT}`;
  ctx.textAlign = "right";
  ctx.fillText("DIRECTORY", W - 36, 52);
  ctx.textAlign = "left";
  ctx.globalAlpha = 1;

  const rowH = Math.min(86, (H - 140) / Math.max(rows.length, 1));
  rows.forEach((row, i) => {
    const y = 130 + i * rowH;
    // The floor key in a rounded chip, like the lift buttons.
    ctx.fillStyle = css(p.liftTrim);
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.roundRect(36, y, 56, 56, 12);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = css(p.screenBackground);
    ctx.textAlign = "center";
    ctx.font = `400 28px ${DISPLAY}`;
    ctx.fillText(row.key, 64, y + 29);
    ctx.textAlign = "left";
    ctx.fillStyle = css(p.screenText);
    ctx.font = `800 28px ${TEXT}`;
    ctx.fillText(row.label, 110, y + (row.detail ? 16 : 29));
    if (row.isNew) {
      const x = 118 + ctx.measureText(row.label).width;
      ctx.fillStyle = css(p.statusBusy);
      ctx.beginPath();
      ctx.roundRect(x, y + 3, 58, 26, 13);
      ctx.fill();
      ctx.fillStyle = css(p.screenText);
      ctx.font = `800 16px ${TEXT}`;
      ctx.fillText("NEW", x + 10, y + 17);
    }
    if (row.detail) {
      ctx.globalAlpha = 0.65;
      ctx.font = `600 19px ${TEXT}`;
      ctx.fillText(row.detail, 110, y + 44, W - 140);
      ctx.globalAlpha = 1;
    }
  });
}

export function Directory({ layout, theme }: { layout: FloorLayout; theme: Theme }) {
  const kiosk = useMemo(() => layout.furniture.find((p) => p.type === "kiosk"), [layout]);
  const roster = useRoster();
  const teamNames = useTeamFloorNames();
  const { assignment } = useDeskState();
  const amenity = useAmenity();
  const { floors, newFloors } = useInterior();
  const fontsReady = useBrandFonts();

  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    const geometry = new PlaneGeometry(FACE.w, FACE.y1 - FACE.y0);
    return { canvas, texture, material, geometry };
  }, []);
  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
      gfx.geometry.dispose();
    },
    [gfx],
  );

  useEffect(() => {
    // The whole building, as the tablet lists it, seen from the lobby.
    // In the HQ, whatever building the interior is in (the kiosk stands in the HQ lobby).
    const rows: Row[] = inHq(() => tabletEntries(floors, newFloors, 0, (l) => floorLabel(l, roster, assignment, teamNames, floors), amenity)).map((e) => ({
      key: e.level === 0 ? "G" : (e.key ?? String(inHq(() => floorNumber(e.level)))),
      label: e.label,
      detail: e.level === 0 ? "Reception · you are here" : isOfficeLevel(e.level) ? floorDetail(floorSummary(e.level, roster, assignment)) : "",
      isNew: e.isNew,
    }));
    draw(gfx.canvas, rows, theme);
    gfx.texture.needsUpdate = true;
  }, [gfx, floors, newFloors, roster, assignment, amenity, theme, teamNames, fontsReady]);

  if (!kiosk) return null;
  const yaw = (kiosk.rot * Math.PI) / 2;
  const front = KIOSK.d / 2 + 0.003;
  return (
    <mesh
      geometry={gfx.geometry}
      material={gfx.material}
      position={[kiosk.x + Math.sin(yaw) * front, floorY(0, 0) + (FACE.y0 + FACE.y1) / 2, kiosk.z + Math.cos(yaw) * front]}
      rotation-y={yaw}
    />
  );
}
