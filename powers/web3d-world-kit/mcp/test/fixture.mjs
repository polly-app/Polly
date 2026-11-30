// A small test model with known problems: centimetre units, a floating origin, a 4096 texture,
// a see-through material and a transmission material. Built in code, so tests need no downloads.

import { Document } from "@gltf-transform/core";
import { KHRMaterialsTransmission } from "@gltf-transform/extensions";
import sharp from "sharp";
import { io } from "../src/gltf.mjs";

function box(doc, buffer, sx, sy, sz, oy) {
  const p = [];
  const n = [];
  const uv = [];
  const idx = [];
  const faces = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  for (const [nn, u, v] of faces) {
    const base = p.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = (nn[0] + u[0] * a + v[0] * b) * sx / 2;
      const y = (nn[1] + u[1] * a + v[1] * b) * sy / 2 + oy;
      const z = (nn[2] + u[2] * a + v[2] * b) * sz / 2;
      p.push(x, y, z);
      n.push(...nn);
      uv.push((a + 1) / 2, (b + 1) / 2);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const acc = (type, arr, Ctor) => doc.createAccessor().setType(type).setArray(new Ctor(arr)).setBuffer(buffer);
  return doc
    .createPrimitive()
    .setAttribute("POSITION", acc("VEC3", p, Float32Array))
    .setAttribute("NORMAL", acc("VEC3", n, Float32Array))
    .setAttribute("TEXCOORD_0", acc("VEC2", uv, Float32Array))
    .setIndices(acc("SCALAR", idx, Uint16Array));
}

export async function makeFixture(path, { texSize = 4096 } = {}) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const png = await sharp({ create: { width: texSize, height: texSize, channels: 3, background: { r: 200, g: 150, b: 90 } } })
    .composite([{ input: Buffer.from(`<svg width="${texSize}" height="${texSize}"><rect x="0" y="0" width="${texSize / 2}" height="${texSize / 2}" fill="#3a6"/></svg>`) }])
    .png()
    .toBuffer();
  const tex = doc.createTexture("wood").setImage(new Uint8Array(png)).setMimeType("image/png");
  const wood = doc.createMaterial("Wood").setBaseColorTexture(tex).setRoughnessFactor(0.8);
  const glass = doc.createMaterial("Glass").setAlphaMode("BLEND").setBaseColorFactor([0.8, 0.9, 1, 0.3]);
  const ext = doc.createExtension(KHRMaterialsTransmission);
  glass.setExtension("KHR_materials_transmission", ext.createTransmission().setTransmissionFactor(1));
  // Centimetres, 20 cm above the origin.
  const top = doc.createMesh("table_top").addPrimitive(box(doc, buffer, 120, 4, 70, 92).setMaterial(wood));
  const pane = doc.createMesh("glass_pane").addPrimitive(box(doc, buffer, 110, 1, 60, 95).setMaterial(glass));
  const leg = doc.createMesh("leg").addPrimitive(box(doc, buffer, 5, 90, 5, 65).setMaterial(wood));
  const scene = doc.createScene("Scene");
  scene.addChild(doc.createNode("top").setMesh(top));
  scene.addChild(doc.createNode("pane").setMesh(pane));
  for (const [x, z] of [[-55, -30], [55, -30], [-55, 30], [55, 30]]) scene.addChild(doc.createNode("leg").setMesh(leg).setTranslation([x, 0, z]));
  await (await io()).write(path, doc);
  return path;
}
