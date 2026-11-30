// Just enough GLB reading for asset_check: the header, the JSON chunk, and the sizes of embedded
// pictures from their first bytes (PNG, JPEG, KTX2, WebP). No three.js, no gltf-transform, and
// files are read in slices, so a 50 MB model costs a few kilobytes. Pure parts are exported for
// tests.

import { closeSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

export type GltfJson = {
  asset?: { version?: string; generator?: string };
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{ mesh?: number; children?: number[]; extensions?: Record<string, { attributes?: Record<string, number> } | undefined> }>;
  meshes?: Array<{ name?: string; primitives: Array<{ mode?: number; indices?: number; attributes: Record<string, number> }> }>;
  accessors?: Array<{ count: number }>;
  materials?: unknown[];
  textures?: Array<{ source?: number; extensions?: Record<string, { source?: number } | undefined> }>;
  images?: Array<{ name?: string; uri?: string; mimeType?: string; bufferView?: number }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number }>;
  animations?: unknown[];
  skins?: unknown[];
  extensionsUsed?: string[];
};

const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export type GlbLayout = { version: number; length: number; jsonOffset: number; jsonLength: number; binOffset: number | null; binLength: number };

/** The GLB header and chunk layout from the first 20 bytes and the BIN chunk header. */
export function glbLayout(head: Buffer, binHead?: Buffer): GlbLayout {
  if (head.length < 20 || head.readUInt32LE(0) !== MAGIC) throw new Error("not a GLB (no glTF magic)");
  const version = head.readUInt32LE(4);
  const length = head.readUInt32LE(8);
  const jsonLength = head.readUInt32LE(12);
  if (head.readUInt32LE(16) !== JSON_CHUNK) throw new Error("the first chunk is not JSON");
  const jsonOffset = 20;
  let binOffset: number | null = null;
  let binLength = 0;
  if (binHead && binHead.length >= 8 && binHead.readUInt32LE(4) === BIN_CHUNK) {
    binLength = binHead.readUInt32LE(0);
    binOffset = jsonOffset + jsonLength + 8;
  }
  return { version, length, jsonOffset, jsonLength, binOffset, binLength };
}

/** Triangles one primitive draws: indices or vertices / 3 for triangles, n - 2 for strips and fans, 0 else. */
export function primitiveTriangles(p: { mode?: number; indices?: number; attributes: Record<string, number> }, accessors: ReadonlyArray<{ count: number }>): number {
  const mode = p.mode ?? 4;
  const n = p.indices !== undefined ? (accessors[p.indices]?.count ?? 0) : (accessors[p.attributes.POSITION]?.count ?? 0);
  if (mode === 4) return Math.floor(n / 3);
  if (mode === 5 || mode === 6) return Math.max(0, n - 2);
  return 0;
}

export type GltfStats = {
  /** Triangles drawn by the default scene: each node's mesh, times its GPU instances. */
  triangles: number;
  /** Each mesh counted once. */
  uniqueTriangles: number;
  meshes: number;
  primitives: number;
  materials: number;
  textures: number;
  images: number;
  nodes: number;
  animations: number;
  skins: number;
  extensions: string[];
};

/**
 * Counts from the JSON. `triangles` walks the default scene (so an MSFT_lod file counts its first
 * level only, as its other levels hang off the extension, not the scene), times
 * EXT_mesh_gpu_instancing counts. With no scene, every node with a mesh counts.
 */
export function gltfStats(json: GltfJson): GltfStats {
  const acc = json.accessors ?? [];
  const meshTris = (json.meshes ?? []).map((m) => m.primitives.reduce((n, p) => n + primitiveTriangles(p, acc), 0));
  const nodes = json.nodes ?? [];
  const scene = json.scenes?.[json.scene ?? 0];
  let triangles = 0;
  const seen = new Set<number>();
  const visit = (i: number) => {
    if (seen.has(i) || !nodes[i]) return;
    seen.add(i);
    const n = nodes[i];
    if (n.mesh !== undefined) {
      const inst = n.extensions?.EXT_mesh_gpu_instancing?.attributes;
      const first = inst ? Object.values(inst)[0] : undefined;
      triangles += (meshTris[n.mesh] ?? 0) * (first !== undefined ? (acc[first]?.count ?? 1) : 1);
    }
    for (const c of n.children ?? []) visit(c);
  };
  if (scene?.nodes) for (const i of scene.nodes) visit(i);
  else nodes.forEach((_, i) => visit(i));
  return {
    triangles,
    uniqueTriangles: meshTris.reduce((a, b) => a + b, 0),
    meshes: json.meshes?.length ?? 0,
    primitives: (json.meshes ?? []).reduce((n, m) => n + m.primitives.length, 0),
    materials: json.materials?.length ?? 0,
    textures: json.textures?.length ?? 0,
    images: json.images?.length ?? 0,
    nodes: nodes.length,
    animations: json.animations?.length ?? 0,
    skins: json.skins?.length ?? 0,
    extensions: json.extensionsUsed ?? [],
  };
}

export type ImageSize = { width: number; height: number; format: "png" | "jpeg" | "ktx2" | "webp" };

const KTX2_ID = Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A picture's size from its first bytes, or null when the format is unknown or the bytes too few. */
export function imageSize(b: Buffer): ImageSize | null {
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString("ascii", 12, 16) === "IHDR")
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), format: "png" };
  if (b.length >= 28 && b.subarray(0, 12).equals(KTX2_ID)) return { width: b.readUInt32LE(20), height: b.readUInt32LE(24), format: "ktx2" };
  if (b.length >= 30 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3), format: "webp" };
    if (kind === "VP8L") {
      const bits = b.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), format: "webp" };
    }
    if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff, format: "webp" };
    return null;
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // Walk the JPEG segments to the first start-of-frame (SOF0..SOF15, not DHT/JPG/DAC).
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m === 0xff) {
        i++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5), format: "jpeg" };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        i += 2;
        continue;
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  return null;
}

/** Reads `length` bytes at `offset` of an open file (fewer at its end). */
function readAt(fd: number, offset: number, length: number): Buffer {
  const b = Buffer.alloc(Math.max(0, length));
  const n = readSync(fd, b, 0, b.length, offset);
  return b.subarray(0, n);
}

/** A picture's head: 64 KB is enough for PNG, KTX2 and WebP, and for JPEG unless EXIF is large. */
const HEAD = 64 * 1024;

export type GlbInfo = {
  size: number;
  mtimeMs: number;
  stats: GltfStats;
  /** Each image's size (null when unknown or external and missing). */
  imageSizes: Array<(ImageSize & { name?: string }) | null>;
  largestTexture: (ImageSize & { index: number; name?: string }) | null;
};

/** One GLB's stats from its JSON chunk and the heads of its pictures. Throws the words on a bad file. */
export function readGlb(path: string): GlbInfo {
  const st = statSync(path);
  const fd = openSync(path, "r");
  try {
    const head = readAt(fd, 0, 20);
    const pre = glbLayout(head);
    const binHead = readAt(fd, 20 + pre.jsonLength, 8);
    const layout = glbLayout(head, binHead);
    const json = JSON.parse(readAt(fd, layout.jsonOffset, layout.jsonLength).toString("utf8").replace(/[\s\0]+$/, "")) as GltfJson;
    const stats = gltfStats(json);
    const imageSizes = (json.images ?? []).map((img) => {
      let bytes: Buffer | null = null;
      if (img.bufferView !== undefined && layout.binOffset !== null) {
        const bv = json.bufferViews?.[img.bufferView];
        if (bv && bv.buffer === 0) {
          const at = layout.binOffset + (bv.byteOffset ?? 0);
          bytes = readAt(fd, at, Math.min(bv.byteLength, HEAD));
          if (!imageSize(bytes) && bv.byteLength > HEAD) bytes = readAt(fd, at, Math.min(bv.byteLength, 1024 * 1024));
        }
      } else if (img.uri?.startsWith("data:")) bytes = Buffer.from(img.uri.slice(img.uri.indexOf(",") + 1, img.uri.indexOf(",") + 1 + Math.ceil((HEAD * 4) / 3)), "base64");
      else if (img.uri) {
        try {
          const ext = openSync(join(dirname(path), decodeURIComponent(img.uri)), "r");
          try {
            bytes = readAt(ext, 0, HEAD);
          } finally {
            closeSync(ext);
          }
        } catch {
          bytes = null;
        }
      }
      const s = bytes ? imageSize(bytes) : null;
      return s ? { ...s, ...(img.name ? { name: img.name } : {}) } : null;
    });
    let largestTexture: GlbInfo["largestTexture"] = null;
    imageSizes.forEach((s, index) => {
      if (s && (!largestTexture || s.width * s.height > largestTexture.width * largestTexture.height)) largestTexture = { ...s, index };
    });
    return { size: st.size, mtimeMs: st.mtimeMs, stats, imageSizes, largestTexture };
  } finally {
    closeSync(fd);
  }
}
