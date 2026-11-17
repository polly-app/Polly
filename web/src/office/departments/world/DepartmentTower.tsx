// A department in the tower it moved into, drawn from its look (no kind names): two banners down
// the front, a sign totem at the entrance and a landmark on the lawn. The tower is not touched.
// Two merged meshes with the towers' shared materials (no new shader program) and two sign meshes.
// When it moves in, the banners unfurl and the totem rises (under a second, skipped under reduced
// motion, and only once the tablet is out of the way); after that nothing here runs per frame.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BufferGeometry, type Group, type Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { prefersReducedMotion } from "../../agents/tabletFocus";
import { hubUi } from "../../hub/hubUi";
import { useTheme } from "../../interior/themeStore";
import { mapUi } from "../../map/mapUi";
import { lotPoint } from "../../world/city";
import { addCollider } from "../../world/colliders";
import { detailCull } from "../../world/detailCull";
import { SHADOW_STATIC } from "../../world/shadows/layers";
import { markSceneChange } from "../../world/shadows/sceneChange";
import type { Plot } from "../plots";
import type { Accent, Look } from "../types";
import { ACCENT, BANNER, bannerSpots, buildDressing, TOTEM_FACE, totemSpot } from "./departmentGeometry";
import { lightMaterial, solidMaterial } from "./materials";
import { brandFontsReady, drawBanner, drawSign, makeSignTexture } from "./signTexture";

const MOVE_IN_SECONDS = 1.1;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

export function DepartmentTower({ plot, look, accent, sign, name, moveIn }: { plot: Plot; look: Look; accent: Accent; sign: string; name: string; moveIn: boolean }) {
  const theme = useTheme();
  const lot = plot.lot;
  const built = useMemo(() => buildDressing(look, accent, lot), [look, accent, lot]);
  const accentHex = `#${ACCENT[accent].getHexString()}`;
  const banners = useRef<Group>(null);
  const totem = useRef<Group>(null);
  const solid = useRef<Mesh>(null);
  const progress = useRef(moveIn && !prefersReducedMotion() ? 0 : 1);
  const [settled, setSettled] = useState(progress.current >= 1);
  const top = BANNER.bottom + BANNER.h;
  const spot = totemSpot(lot);

  // The two banners as one mesh, hung from their top edge (so they unfurl downwards).
  const signs = useMemo(() => {
    const banner = makeSignTexture(256, 1472);
    const face = makeSignTexture(512, 704);
    const quads = bannerSpots(lot).map((s) => new PlaneGeometry(BANNER.w, BANNER.h).translate(s.x, -BANNER.h / 2, s.z));
    const bannerGeometry = mergeGeometries(quads) as BufferGeometry;
    quads.forEach((q) => q.dispose());
    return {
      banner,
      face,
      bannerGeometry,
      faceGeometry: new PlaneGeometry(TOTEM_FACE.w, TOTEM_FACE.h),
      bannerMaterial: new MeshBasicMaterial({ map: banner.texture, toneMapped: false }),
      faceMaterial: new MeshBasicMaterial({ map: face.texture, toneMapped: false }),
    };
  }, [lot]);
  useEffect(() => {
    let live = true;
    const paint = () => {
      drawBanner(signs.banner.canvas, sign, accentHex, theme);
      drawSign(signs.face.canvas, { title: name.replace(/\s+/g, "\n"), line: "Press E at the door", accent: accentHex }, theme);
      signs.banner.texture.needsUpdate = true;
      signs.face.texture.needsUpdate = true;
    };
    paint();
    void brandFontsReady().then(() => live && paint());
    return () => {
      live = false;
    };
  }, [signs, sign, name, accentHex, theme]);
  useEffect(
    () => () => {
      built.solid.dispose();
      built.lights?.dispose();
    },
    [built],
  );
  useEffect(
    () => () => {
      for (const x of [signs.banner.texture, signs.face.texture, signs.bannerGeometry, signs.faceGeometry, signs.bannerMaterial, signs.faceMaterial]) x.dispose();
    },
    [signs],
  );

  const dust = () => {
    for (const [lx, lz] of [[spot.x, spot.z], [spot.x - 1.6, spot.z + 0.6], [spot.x + 1.6, spot.z + 0.6]]) {
      const [x, z] = lotPoint(lot, lx, lz);
      mapUi.burst({ x, y: lot.baseY, z }, "land");
    }
  };

  useFrame((_, dt) => {
    if (progress.current >= 1 || !banners.current || !totem.current) return;
    // Wait until the tablet is out of the way, so the moment is seen.
    if (hubUi.get().open) return;
    if (progress.current === 0) dust();
    progress.current = Math.min(1, progress.current + dt / MOVE_IN_SECONDS);
    const t = progress.current;
    banners.current.scale.y = Math.max(0.001, easeOut(Math.min(1, t * 1.25)));
    totem.current.scale.setScalar(Math.max(0.001, easeOutBack(Math.min(1, t * 1.6))));
    if (t >= 1) setSettled(true);
  });

  // Once it has moved in: collide, cast static shadows, hide with far detail from inside the HQ.
  useEffect(() => {
    const mesh = solid.current;
    if (!settled || !mesh) return;
    mesh.layers.enable(SHADOW_STATIC);
    const off = addCollider(mesh);
    const hide = detailCull.registerObject(mesh, lot.x, lot.z, Math.max(lot.clear, lot.radius) + 8);
    markSceneChange();
    return () => {
      off();
      hide?.();
      markSceneChange();
    };
  }, [settled, lot]);

  const start = progress.current >= 1 ? 1 : 0.001;
  return (
    <group position={[lot.x, lot.baseY, lot.z]} rotation-y={lot.ry}>
      <mesh ref={solid} geometry={built.solid} material={solidMaterial()} castShadow receiveShadow />
      {built.lights && <mesh geometry={built.lights} material={lightMaterial(theme)} />}
      <group ref={banners} position-y={top} scale={[1, start, 1]}>
        <mesh geometry={signs.bannerGeometry} material={signs.bannerMaterial} />
      </group>
      <group ref={totem} position={[spot.x, 0, spot.z]} scale={start}>
        <mesh geometry={signs.faceGeometry} material={signs.faceMaterial} position={[0, 0.3 + TOTEM_FACE.y - 0.3, TOTEM_FACE.z]} />
      </group>
    </group>
  );
}
