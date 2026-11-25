// Repaints the face of `dartboard.glb` (made by convert_game_room.py) as a regulation board, so a
// dart lands on the colour it scores: the downloaded texture's bull is twice the real size and its
// rings are a few millimetres off. The rings, the segment order and the wire spider come from the
// shared scoring (`BOARD`, `SEGMENTS` in shared/net/games/darts/board.ts, copied here because this
// runs in plain Node), drawn in the colours of a tournament board: black and linen singles, deep
// red and green doubles and trebles, silver wire, silver numbers in a black number ring. The
// leather rim, the sides and the back keep the file's own texture.
//
//   node web/scripts/agents/paint_dartboard.mjs <dartboard.glb in> <dartboard.glb out>
//
// The face's UV layout is read from the file: an affine fit from the face vertices' board
// positions to their UVs places the new picture exactly. Its normal and roughness maps are
// flattened over the face (they carried the old rings as bumps).

import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import sharp from "sharp";

const [IN, OUT] = process.argv.slice(2);
const BOARD = { bull: 0.00635, outerBull: 0.0159, trebleIn: 0.099, trebleOut: 0.107, doubleIn: 0.162, doubleOut: 0.17 };
const SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** The black number ring reaches to here; the leather rim beyond it stays as it is. */
const FACE_R = 0.2165;
const C = { black: "#1a1918", linen: "#e9dfc8", red: "#b3202a", green: "#1d6e3c", wire: "#c9cbcf", number: "#e4e4e2" };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(IN);
const [mesh] = doc.getRoot().listMeshes();
const [prim] = mesh.listPrimitives();
const mat = prim.getMaterial();
const pos = prim.getAttribute("POSITION");
const uv = prim.getAttribute("TEXCOORD_0");

// The face: the vertices on the front plane (largest z) inside the rim.
let zMax = -Infinity;
for (let i = 0; i < pos.getCount(); i++) zMax = Math.max(zMax, pos.getElement(i, [])[2]);
const rows = [];
for (let i = 0; i < pos.getCount(); i++) {
  const [x, y, z] = pos.getElement(i, []);
  if (z > zMax - 1e-4 && Math.hypot(x, y) < FACE_R + 0.004) rows.push([x, y, ...uv.getElement(i, [])]);
}
if (rows.length < 6) throw new Error(`only ${rows.length} face vertices`);

/** Least squares for t = a x + b y + c over the rows. */
function fit(k) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const B = [0, 0, 0];
  for (const r of rows) {
    const v = [r[0], r[1], 1];
    for (let i = 0; i < 3; i++) {
      B[i] += v[i] * r[k];
      for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j];
    }
  }
  // Cramer's rule.
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(A);
  return [0, 1, 2].map((c) => det(A.map((row, i) => row.map((x, j) => (j === c ? B[i] : x)))) / d);
}
const [ua, ub, uc] = fit(2);
const [va, vb, vc] = fit(3);
let worst = 0;
for (const r of rows) worst = Math.max(worst, Math.abs(ua * r[0] + ub * r[1] + uc - r[2]), Math.abs(va * r[0] + vb * r[1] + vc - r[3]));
if (worst > 0.004) throw new Error(`the face UVs are not affine (off by ${worst})`);

const tex = mat.getBaseColorTexture();
const meta = await sharp(Buffer.from(tex.getImage())).metadata();
const W = meta.width;
const H = meta.height;
// Board metres to texture pixels.
const m = [ua * W, va * H, ub * W, vb * H, uc * W, vc * H].map((x) => +x.toFixed(4));

/** A ring sector as a polygon (angles in degrees clockwise from straight up; board +y is up). */
const arc = (r0, r1, a0, a1) => {
  const p = (r, a) => [r * Math.sin((a * Math.PI) / 180), r * Math.cos((a * Math.PI) / 180)].map((x) => x.toFixed(6)).join(" ");
  const n = 12;
  const out = [];
  for (let k = 0; k <= n; k++) out.push(p(r1, a0 + ((a1 - a0) * k) / n));
  for (let k = n; k >= 0; k--) out.push(p(r0, a0 + ((a1 - a0) * k) / n));
  return `M ${out.join(" L ")} Z`;
};
const parts = [`<circle r="${FACE_R}" fill="${C.black}"/>`];
SEGMENTS.forEach((n, i) => {
  const a0 = i * 18 - 9;
  const a1 = a0 + 18;
  const even = i % 2 === 0;
  const single = even ? C.black : C.linen;
  const ring = even ? C.red : C.green;
  parts.push(`<path d="${arc(BOARD.outerBull, BOARD.trebleIn, a0, a1)}" fill="${single}"/>`);
  parts.push(`<path d="${arc(BOARD.trebleIn, BOARD.trebleOut, a0, a1)}" fill="${ring}"/>`);
  parts.push(`<path d="${arc(BOARD.trebleOut, BOARD.doubleIn, a0, a1)}" fill="${single}"/>`);
  parts.push(`<path d="${arc(BOARD.doubleIn, BOARD.doubleOut, a0, a1)}" fill="${ring}"/>`);
});
parts.push(`<circle r="${BOARD.outerBull}" fill="${C.green}"/>`, `<circle r="${BOARD.bull}" fill="${C.red}"/>`);
// The spider: round wires, then the radial ones from the outer bull to the double's outside.
const wire = 0.0009;
for (const r of [BOARD.bull, BOARD.outerBull, BOARD.trebleIn, BOARD.trebleOut, BOARD.doubleIn, BOARD.doubleOut])
  parts.push(`<circle r="${r}" fill="none" stroke="${C.wire}" stroke-width="${wire}"/>`);
for (let i = 0; i < 20; i++) {
  const a = ((i * 18 - 9) * Math.PI) / 180;
  const [s, c] = [Math.sin(a), Math.cos(a)];
  parts.push(`<line x1="${(s * BOARD.outerBull).toFixed(6)}" y1="${(c * BOARD.outerBull).toFixed(6)}" x2="${(s * BOARD.doubleOut).toFixed(6)}" y2="${(c * BOARD.doubleOut).toFixed(6)}" stroke="${C.wire}" stroke-width="${wire}"/>`);
}
parts.push(`<circle r="${FACE_R - 0.0012}" fill="none" stroke="${C.wire}" stroke-width="0.0016"/>`);

// Fine sisal grain over the playing area.
const grain = `<filter id="g" x="-1" y="-1" width="3" height="3"><feTurbulence type="fractalNoise" baseFrequency="1400" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.16 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>`;
const face = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${grain}</defs><g transform="matrix(${m.join(" ")})">${body}</g></svg>`;
// The number ring, in pixels (a font at board scale renders badly): upright numbers, each drawn
// with the face's own turn and mirror so it reads right on the board.
const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
const L = [m[0] / scale, m[1] / scale, -m[2] / scale, -m[3] / scale];
const rn = (BOARD.doubleOut + FACE_R) / 2;
const numbers = SEGMENTS.map((n, i) => {
  const a = (i * 18 * Math.PI) / 180;
  const [x, y] = [Math.sin(a) * rn, Math.cos(a) * rn];
  const px = m[0] * x + m[2] * y + m[4];
  const py = m[1] * x + m[3] * y + m[5];
  return `<text transform="matrix(${L.map((v) => v.toFixed(5)).join(" ")} ${px.toFixed(2)} ${py.toFixed(2)})" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="700" font-size="${(0.024 * scale).toFixed(1)}" fill="${C.number}" text-anchor="middle" dominant-baseline="central">${n}</text>`;
}).join("");
const paint = face(`${parts.join("")}<circle r="${BOARD.doubleOut}" fill="#000" filter="url(#g)"/>`).replace("</svg>", `${numbers}</svg>`);
const base = await sharp(Buffer.from(tex.getImage())).composite([{ input: Buffer.from(paint) }]).png().toBuffer();
tex.setImage(new Uint8Array(base)).setMimeType("image/png");

// Flat normals and an even matte roughness over the face.
const disc = (fill) => face(`<circle r="${FACE_R}" fill="${fill}"/>`);
const flatten = async (t, fill) => {
  if (!t) return;
  const out = await sharp(Buffer.from(t.getImage())).composite([{ input: Buffer.from(disc(fill)) }]).png().toBuffer();
  t.setImage(new Uint8Array(out)).setMimeType("image/png");
};
await flatten(mat.getNormalTexture(), "rgb(128,128,255)");
await flatten(mat.getMetallicRoughnessTexture(), "rgb(0,225,0)");
await io.write(OUT, doc);
console.log(`painted ${W}x${H}, ${rows.length} face vertices, fit within ${worst.toExponential(1)}`);
