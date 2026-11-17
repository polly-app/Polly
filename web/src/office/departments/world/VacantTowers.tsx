// The towers no department has moved into: a slim sign at each one's entrance that says it is
// free and how to move a department in. All of them merged into one stand mesh, one lights mesh
// and one face mesh (3 draw calls together, kept even inside the HQ: splitting them per tower to
// cull them would cost more calls than it saves), rebuilt only when the set of free towers
// changes. Nothing runs per frame.

import { useEffect, useMemo } from "react";
import { type BufferGeometry, Matrix4, MeshBasicMaterial, PlaneGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useTheme } from "../../interior/themeStore";
import type { Plot } from "../plots";
import { ACCENT, buildVacancy, totemSpot, VACANCY_FACE } from "./departmentGeometry";
import { lightMaterial, solidMaterial } from "./materials";
import { brandFontsReady, drawSign, makeSignTexture } from "./signTexture";

const placed = (plot: Plot) => new Matrix4().makeRotationY(plot.lot.ry).setPosition(plot.lot.x, plot.lot.baseY, plot.lot.z);

export function VacantTowers({ plots }: { plots: readonly Plot[] }) {
  const theme = useTheme();
  const merged = useMemo(() => {
    if (!plots.length) return null;
    const solids: BufferGeometry[] = [];
    const lights: BufferGeometry[] = [];
    const faces: BufferGeometry[] = [];
    for (const plot of plots) {
      const m = placed(plot);
      const built = buildVacancy(plot.lot);
      solids.push(built.solid.applyMatrix4(m));
      if (built.lights) lights.push(built.lights.applyMatrix4(m));
      const t = totemSpot(plot.lot);
      faces.push(new PlaneGeometry(VACANCY_FACE.w, VACANCY_FACE.h).translate(t.x, VACANCY_FACE.y, t.z + VACANCY_FACE.z).applyMatrix4(m));
    }
    const out = {
      solid: mergeGeometries(solids) as BufferGeometry,
      light: lights.length ? (mergeGeometries(lights) as BufferGeometry) : null,
      face: mergeGeometries(faces) as BufferGeometry,
    };
    for (const g of [...solids, ...lights, ...faces]) g.dispose();
    return out;
  }, [plots]);
  useEffect(
    () => () => {
      merged?.solid.dispose();
      merged?.light?.dispose();
      merged?.face.dispose();
    },
    [merged],
  );

  const sign = useMemo(() => {
    const { canvas, texture } = makeSignTexture(384, 496);
    return { canvas, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, []);
  useEffect(() => {
    let live = true;
    const paint = () => {
      drawSign(sign.canvas, { title: "Free\ntower", line: "Press E to move a team in", accent: `#${ACCENT.purple.getHexString()}` }, theme);
      sign.texture.needsUpdate = true;
    };
    paint();
    void brandFontsReady().then(() => live && paint());
    return () => {
      live = false;
    };
  }, [sign, theme]);
  useEffect(
    () => () => {
      sign.texture.dispose();
      sign.material.dispose();
    },
    [sign],
  );

  if (!merged) return null;
  return (
    <group>
      <mesh geometry={merged.solid} material={solidMaterial()} receiveShadow />
      {merged.light && <mesh geometry={merged.light} material={lightMaterial(theme)} />}
      <mesh geometry={merged.face} material={sign.material} />
    </group>
  );
}
