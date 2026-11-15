// Bakes a model into a hemi-octahedral impostor atlas: N x N frames, each an orthographic view of
// the model's bounding sphere from one direction (see octahedron.ts).
//
// Two atlases per model:
// - albedo (sRGB RGBA8): the unlit surface colour (material colour x map x vertex colour) with
//   alpha 1 where the model covers the pixel, 0 elsewhere;
// - normal (linear RGBA8, half resolution): rg the octahedral-encoded model-space normal (facing
//   the viewer for double-sided leaves), b the texel's sky visibility, a coverage. Every channel
//   is 0 where nothing is drawn, so filtered values divide back by coverage.
// Sky visibility is a shadow test against a depth map of the model seen from straight above:
// how much of the canopy above a leaf blocks the high sun and the sky. It does not depend on the
// instance's yaw, so it stays right for every instance, and it gives the canopy the dark interior
// the real model gets from its own shadows.
// The impostor shader lights all this with the live sun and sky, so every instance is lit from
// the right side whatever its yaw, and the result follows the Theme and the sun direction like the
// real model (Requirement 7.5). The bake runs with the real materials' maps and cut-out settings,
// so the silhouette is the model's own.

import {
  BufferGeometry,
  Color,
  DepthTexture,
  DoubleSide,
  FrontSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  NoBlending,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { LodPart } from "../cull/registry";
import { frameDirection, frameUp } from "./octahedron";

export type ImpostorAtlas = {
  albedo: WebGLRenderTarget;
  normal: WebGLRenderTarget;
  /** Model-space bounding sphere the frames are fitted to. */
  center: Vector3;
  radius: number;
  frames: number;
  dispose(): void;
};

export type BakeOptions = { frames: number; frameSize: number; normalFrameSize: number };
export const DEFAULT_BAKE: BakeOptions = { frames: 8, frameSize: 128, normalFrameSize: 64 };

/** Bounding sphere of all parts, in model space. */
export function partsSphere(parts: LodPart[]): { center: Vector3; radius: number } {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of parts) {
    if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
    min.min(p.geometry.boundingBox!.min);
    max.max(p.geometry.boundingBox!.max);
  }
  const center = min.clone().add(max).multiplyScalar(0.5);
  let r = 0;
  const v = new Vector3();
  for (const p of parts) {
    const pos = p.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) r = Math.max(r, v.fromBufferAttribute(pos, i).distanceTo(center));
  }
  return { center, radius: r * 1.01 };
}

type Std = MeshStandardMaterial & { alphaMap: Texture | null };

function albedoMaterial(src: Material): Material {
  const s = src as Std;
  return new MeshBasicMaterial({
    color: s.color ? (s.color as Color).clone() : new Color(1, 1, 1),
    map: s.map ?? null,
    alphaMap: s.alphaMap ?? null,
    alphaTest: s.alphaTest || (s.alphaMap ? 0.45 : 0),
    vertexColors: s.vertexColors,
    side: s.side === DoubleSide ? DoubleSide : FrontSide,
    toneMapped: false,
    blending: NoBlending,
  });
}

const normalVertex = /* glsl */ `
uniform mat4 uTopMatrix;
varying vec3 vNormalM;
varying vec2 vUv;
varying vec3 vTop;
void main() {
  vNormalM = normal;
  vUv = uv;
  vec4 t = uTopMatrix * vec4(position, 1.0);
  vTop = t.xyz / t.w * 0.5 + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const normalFragment = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uAlphaMap;
uniform float uUseMap;
uniform float uUseAlphaMap;
uniform float uAlphaTest;
uniform sampler2D uTopDepth;
uniform float uTopBias;
varying vec3 vNormalM;
varying vec2 vUv;
varying vec3 vTop;
vec2 octWrap(vec2 v) { return (1.0 - abs(v.yx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0); }
vec2 octEncode(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 p = n.z >= 0.0 ? n.xy : octWrap(n.xy);
  return p * 0.5 + 0.5;
}
void main() {
  float a = 1.0;
  if (uUseMap > 0.5) a *= texture2D(uMap, vUv).a;
  if (uUseAlphaMap > 0.5) a *= texture2D(uAlphaMap, vUv).g;
  if (a < uAlphaTest) discard;
  vec3 n = normalize(vNormalM) * (gl_FrontFacing ? 1.0 : -1.0);
  // Visibility from above: 3x3 PCF against the top-down depth map.
  float vis = 0.0;
  vec2 texel = vec2(1.0 / 512.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float d = texture2D(uTopDepth, vTop.xy + vec2(float(x), float(y)) * texel * 1.5).r;
    vis += vTop.z - uTopBias <= d ? 1.0 : 0.0;
  }
  gl_FragColor = vec4(octEncode(n), vis / 9.0, 1.0);
}`;

function normalMaterial(src: Material, top: { matrix: Matrix4; depth: Texture; bias: number }): Material {
  const s = src as Std;
  return new ShaderMaterial({
    vertexShader: normalVertex,
    fragmentShader: normalFragment,
    uniforms: {
      uMap: { value: s.map ?? null },
      uAlphaMap: { value: s.alphaMap ?? null },
      uUseMap: { value: s.map && s.alphaTest ? 1 : 0 },
      uUseAlphaMap: { value: s.alphaMap ? 1 : 0 },
      uAlphaTest: { value: s.alphaTest || (s.alphaMap ? 0.45 : 0) },
      uTopMatrix: { value: top.matrix },
      uTopDepth: { value: top.depth },
      uTopBias: { value: top.bias },
    },
    side: s.side === DoubleSide ? DoubleSide : FrontSide,
    blending: NoBlending,
  });
}

function atlasTarget(size: number, srgb: boolean): WebGLRenderTarget {
  const rt = new WebGLRenderTarget(size, size, {
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
  });
  if (srgb) rt.texture.colorSpace = SRGBColorSpace;
  return rt;
}

/**
 * Renders the atlases in steps: the top-down depth, then one row of N views per step, albedo
 * then normals. Each step saves and restores the renderer state it touches, so other rendering
 * can run between steps. The impostor baker runs one step per frame (about 1 ms each), so a
 * bake never makes a long frame. Mipmaps are generated once, on each pass's last view.
 */
export function* bakeImpostorSteps(gl: WebGLRenderer, parts: LodPart[], opts: BakeOptions = DEFAULT_BAKE): Generator<void, ImpostorAtlas> {
  const { center, radius } = partsSphere(parts);
  const n = opts.frames;
  const albedo = atlasTarget(n * opts.frameSize, true);
  const normal = atlasTarget(n * opts.normalFrameSize, false);

  const scene = new Scene();
  const meshes = parts.map((p) => {
    // A plain (not instanced) mesh: the foliage sway is instancing-only, so the bake is still.
    const geometry = new BufferGeometry();
    geometry.index = p.geometry.index;
    for (const [k, a] of Object.entries(p.geometry.attributes)) geometry.setAttribute(k, a);
    const m = new Mesh(geometry, albedoMaterial(p.material));
    m.userData.source = p.material;
    m.userData.albedo = m.material;
    m.frustumCulled = false;
    scene.add(m);
    return m;
  });

  // Depth of the model seen from straight above, for the visibility term.
  const topCam = new OrthographicCamera(-radius, radius, radius, -radius, 0.01, radius * 4);
  topCam.up.set(0, 0, -1);
  topCam.position.set(center.x, center.y + radius * 2, center.z);
  topCam.lookAt(center);
  topCam.updateMatrixWorld();
  const topTarget = new WebGLRenderTarget(512, 512, { depthTexture: new DepthTexture(512, 512), depthBuffer: true });
  const top = {
    matrix: new Matrix4().multiplyMatrices(topCam.projectionMatrix, topCam.matrixWorldInverse),
    depth: topTarget.depthTexture as Texture,
    // About two leaf thicknesses, as a share of the camera's depth range.
    bias: 0.04 / (radius * 4),
  };
  for (const m of meshes) m.userData.normal = normalMaterial(m.userData.source as Material, top);
  const cam = new OrthographicCamera(-radius, radius, radius, -radius, 0.01, radius * 4);
  const clear = new Color();

  /** Runs `fn` with the bake's renderer state, then puts the previous state back. */
  const withState = (fn: () => void) => {
    const prevTarget = gl.getRenderTarget();
    gl.getClearColor(clear);
    const prevAlpha = gl.getClearAlpha();
    const prevAutoClear = gl.autoClear;
    const prevShadow = gl.shadowMap.enabled;
    gl.shadowMap.enabled = false;
    gl.setClearColor(0x000000, 0);
    gl.autoClear = false;
    try {
      fn();
    } finally {
      gl.setRenderTarget(prevTarget);
      gl.setClearColor(clear, prevAlpha);
      gl.autoClear = prevAutoClear;
      gl.shadowMap.enabled = prevShadow;
    }
  };

  const row = (rt: WebGLRenderTarget, size: number, useNormal: boolean, i: number) => {
    for (const m of meshes) m.material = useNormal ? m.userData.normal : m.userData.albedo;
    if (i === 0) {
      gl.setRenderTarget(rt);
      rt.scissorTest = false;
      gl.clear(true, true, true);
    }
    rt.scissorTest = true;
    for (let j = 0; j < n; j++) {
      const d = frameDirection(i, j, n);
      const up = frameUp(d);
      cam.up.set(up.x, up.y, up.z);
      cam.position.set(center.x + d.x * radius * 2, center.y + d.y * radius * 2, center.z + d.z * radius * 2);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      rt.viewport.set(i * size, j * size, size, size);
      rt.scissor.copy(rt.viewport);
      // three.js regenerates mipmaps after every render into a target; only the last view needs it.
      rt.texture.generateMipmaps = i === n - 1 && j === n - 1;
      gl.setRenderTarget(rt);
      gl.render(scene, cam);
    }
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
    rt.scissor.set(0, 0, rt.width, rt.height);
  };

  let finished = false;
  try {
    withState(() => {
      gl.setRenderTarget(topTarget);
      gl.clear(true, true, true);
      gl.render(scene, topCam);
    });
    yield;
    for (const [rt, size, useNormal] of [[albedo, opts.frameSize, false], [normal, opts.normalFrameSize, true]] as const) {
      for (let i = 0; i < n; i++) {
        withState(() => row(rt, size, useNormal, i));
        yield;
      }
    }
    finished = true;
  } finally {
    // An abandoned or failed bake frees its atlases too.
    if (!finished) {
      albedo.dispose();
      normal.dispose();
    }
    topTarget.depthTexture?.dispose();
    topTarget.dispose();
    for (const m of meshes) {
      (m.userData.albedo as Material).dispose();
      (m.userData.normal as Material).dispose();
    }
  }
  return {
    albedo,
    normal,
    center,
    radius,
    frames: n,
    dispose() {
      albedo.dispose();
      normal.dispose();
    },
  };
}

/** Renders the atlases in one go (tests and tools); the live scene uses the stepped bake. */
export function bakeImpostor(gl: WebGLRenderer, parts: LodPart[], opts: BakeOptions = DEFAULT_BAKE): ImpostorAtlas {
  const steps = bakeImpostorSteps(gl, parts, opts);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}
