// The camera disc's materials (CameraDisc.tsx), apart from the component so the interior's prewarm
// can compile them at load without pulling in the meeting's React parts. All MeshBasicMaterial:
// a plain colour (the rim, the shade), a video map (the face) and a transparent canvas map (the
// name). `discWarmMaterials` keeps one of each alive for the session, so the programs are built
// at load and never released when the last disc goes.

import { CanvasTexture, Color, MeshBasicMaterial, SRGBColorSpace, VideoTexture } from "three";
import { drawDiscName, NAME_CANVAS } from "./discName";

export const RIM_LIGHT = new Color("#f7f5f1");
const LIP = new Color("#c9c4bb");

/** The inner lip and the back: shared by every disc. */
export const shadeMat = new MeshBasicMaterial({ color: LIP, toneMapped: false });

// One canvas per name, for the session.
const names = new Map<string, { texture: CanvasTexture; material: MeshBasicMaterial }>();
export function nameFor(name: string) {
  let n = names.get(name);
  if (!n) {
    const canvas = document.createElement("canvas");
    canvas.width = NAME_CANVAS;
    canvas.height = NAME_CANVAS;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      drawDiscName(ctx, name);
      texture.needsUpdate = true;
    };
    draw();
    void document.fonts?.ready.then(draw, () => {});
    n = { texture, material: new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }) };
    names.set(name, n);
  }
  return n;
}

/** A disc's own rim (its colour changes while the person talks) and face (its video). */
export const newRimMaterial = () => new MeshBasicMaterial({ color: RIM_LIGHT.clone(), toneMapped: false });
export const newFaceMaterial = () => new MeshBasicMaterial({ toneMapped: false });

let warm: MeshBasicMaterial[] | null = null;
/** One material of each kind a disc draws with, the face on an empty video texture; kept for the session. */
export function discWarmMaterials(): MeshBasicMaterial[] {
  if (!warm) {
    const video = document.createElement("video");
    video.muted = true;
    const texture = new VideoTexture(video);
    texture.colorSpace = SRGBColorSpace;
    const face = newFaceMaterial();
    face.map = texture;
    warm = [face, newRimMaterial(), shadeMat, nameFor(" ").material];
  }
  return warm;
}
