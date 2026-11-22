// The faces of a floor's space screens (`layout.spaceScreens`: two on an HQ office floor, one on a
// studio floor). The walls and bezels are the shell's (`features`); this draws the pictures: every
// screen of the floor in one merged mesh with the shared per-theme material (pagesPicture.ts), so
// a floor adds one draw call and the floor's warm-up compiles and uploads it before it shows.
// On the floor the player is on, each screen also gets its live HTML, which comes up by itself
// when the screen is large in view (worldScreen/ScreenHtml).
//
// Coordinates are building-local with y up from the building's base (the interior's group sits
// there), as in the other floor components.

import { useEffect, useMemo } from "react";
import { PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { floorY } from "../../interior/dimensions";
import type { Theme } from "../../interior/themes";
import type { FloorLayout } from "../../interior/types";
import { ScreenHtml } from "../../worldScreen/ScreenHtml";
import { EMPTY_COLOURS, EMPTY_H, EMPTY_W, emptyMaterial } from "./emptyPicture";
import { EmptyScreenHtml } from "./EmptyScreenHtml";

/** The live HTML's own size: the picture's grid. */
const HTML_PX = { w: EMPTY_W, h: EMPTY_H } as const;

type Props = { layout: FloorLayout; theme: Theme; shown: boolean };

export function SpaceScreens({ layout, theme, shown }: Props) {
  const screens = layout.spaceScreens ?? [];
  const floor = floorY(layout.level, 0);
  const geometry = useMemo(() => {
    if (screens.length === 0) return null;
    const parts = screens.map((s) => new PlaneGeometry(s.w, s.h).rotateY(s.yaw).translate(s.x, s.y, s.z));
    const merged = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    return merged;
  }, [screens]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (!geometry) return null;
  return (
    <group position-y={floor}>
      <mesh geometry={geometry} material={emptyMaterial(theme)} />
      {shown &&
        screens.map((s) => (
          <group key={s.id} position={[s.x, s.y, s.z]} rotation-y={s.yaw}>
            <ScreenHtml width={s.w} height={s.h} px={HTML_PX} maxZoom={2}>
              <EmptyScreenHtml colours={EMPTY_COLOURS[theme]} />
            </ScreenHtml>
          </group>
        ))}
    </group>
  );
}
