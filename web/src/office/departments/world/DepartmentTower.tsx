// A department in the tower it moved into, drawn from its look (no kind names): two banners down
// the front, a sign totem at the entrance and a landmark on the lawn. The tower is not touched.
// Two merged meshes with the towers' shared materials (no new shader program) and two sign meshes.
// When it moves in, the banners unfurl and the totem rises (under a second, skipped under reduced
// motion, and only once the tablet is out of the way).
//
// A tower it can be walked into (`walkIn`) also gets its entrance: steps up into the lobby and a
// reveal round the front window (`buildEntrance`), and its doorway lets rays through while its
// glass is open (world/colliders.ts). The lit-lobby glow then gives way to the real lobby as the
// glass opens, the one thing here that runs per frame.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, BufferGeometry, Color, type Group, type Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { prefersReducedMotion } from "../../agents/tabletFocus";
import { hubUi } from "../../hub/hubUi";
import { towerLobbyGlass } from "../../interior/approach";
import { towerEntrance } from "../../interior/building";
import { useTheme } from "../../interior/themeStore";
import { mapUi } from "../../map/mapUi";
import { lotPoint } from "../../world/city";
import { addCollider, addColliderHole } from "../../world/colliders";
import { detailCull } from "../../world/detailCull";
import { SHADOW_STATIC } from "../../world/shadows/layers";
import { markSceneChange } from "../../world/shadows/sceneChange";
import type { Plot } from "../plots";
import type { Accent, Look } from "../types";
import { ACCENT, BANNER, bannerSpots, buildDressing, buildEntrance, LOBBY_GLOW, lobbyGlowPanels, TOTEM_FACE, totemSpot } from "./departmentGeometry";
import { lightMaterial, solidMaterial } from "./materials";
import { brandFontsReady, drawBanner, drawSign, makeSignTexture } from "./signTexture";

const MOVE_IN_SECONDS = 1.1;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

export function DepartmentTower({ plot, look, accent, sign, name, moveIn, walkIn }: { plot: Plot; look: Look; accent: Accent; sign: string; name: string; moveIn: boolean; walkIn: boolean }) {
  const theme = useTheme();
  const lot = plot.lot;
  const built = useMemo(() => buildDressing(look, accent, lot), [look, accent, lot]);
  const entrance = useMemo(() => {
    const e = walkIn ? towerEntrance(lot) : null;
    return e ? { e, built: buildEntrance(lot, e), glass: towerLobbyGlass(lot) } : null;
  }, [walkIn, lot]);
  useEffect(() => () => entrance?.built.solid.dispose(), [entrance]);
  // The open doorway lets the player and the camera through (only while the glass is open).
  useEffect(() => {
    if (!entrance) return;
    const { e, glass } = entrance;
    return addColliderHole({ x: lot.x, z: lot.z, ry: lot.ry, x0: -e.door.halfWidth, x1: e.door.halfWidth, z0: e.door.z0, z1: e.door.z1, y0: lot.baseY - 1, y1: lot.baseY + e.door.height, open: glass });
  }, [entrance, lot]);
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

  // The lit lobby: additive glow panels in the accent, faded in with the move-in.
  const glow = useMemo(() => {
    const quads = lobbyGlowPanels(lot).map((p) => new PlaneGeometry(p.w, LOBBY_GLOW.h).translate(0, LOBBY_GLOW.y + LOBBY_GLOW.h / 2, 0).rotateY(p.ry).translate(p.x, 0, p.z));
    const geometry = mergeGeometries(quads) as BufferGeometry;
    quads.forEach((q) => q.dispose());
    const material = new MeshBasicMaterial({ color: new Color(1, 1, 1), transparent: true, opacity: progress.current >= 1 ? 0.32 : 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
    return { geometry, material };
  }, [lot]);
  useEffect(() => {
    glow.material.color.set(theme === "halloween" ? "#ff8a1f" : accentHex).multiplyScalar(1.1);
  }, [glow, theme, accentHex]);
  useEffect(
    () => () => {
      glow.geometry.dispose();
      glow.material.dispose();
    },
    [glow],
  );

  const dust = () => {
    for (const [lx, lz] of [[spot.x, spot.z], [spot.x - 1.6, spot.z + 0.6], [spot.x + 1.6, spot.z + 0.6]]) {
      const [x, z] = lotPoint(lot, lx, lz);
      mapUi.burst({ x, y: lot.baseY, z }, "land");
    }
  };

  // The glow gives way to the real lobby as the front glass opens.
  useFrame(() => {
    if (!entrance) return;
    const opacity = 0.32 * Math.min(1, progress.current) * (1 - entrance.glass.value);
    if (glow.material.opacity !== opacity) glow.material.opacity = opacity;
  });

  useFrame((_, dt) => {
    if (progress.current >= 1 || !banners.current || !totem.current) return;
    // Wait until the tablet is out of the way, so the moment is seen.
    if (hubUi.get().open) return;
    if (progress.current === 0) dust();
    progress.current = Math.min(1, progress.current + dt / MOVE_IN_SECONDS);
    const t = progress.current;
    banners.current.scale.y = Math.max(0.001, easeOut(Math.min(1, t * 1.25)));
    totem.current.scale.setScalar(Math.max(0.001, easeOutBack(Math.min(1, t * 1.6))));
    glow.material.opacity = 0.32 * t;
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
      <mesh geometry={glow.geometry} material={glow.material} renderOrder={11} />
      {entrance && <mesh geometry={entrance.built.solid} material={solidMaterial()} receiveShadow />}
      <group ref={banners} position-y={top} scale={[1, start, 1]}>
        <mesh geometry={signs.bannerGeometry} material={signs.bannerMaterial} />
      </group>
      <group ref={totem} position={[spot.x, 0, spot.z]} scale={start}>
        <mesh geometry={signs.faceGeometry} material={signs.faceMaterial} position={[0, 0.3 + TOTEM_FACE.y - 0.3, TOTEM_FACE.z]} />
      </group>
    </group>
  );
}
