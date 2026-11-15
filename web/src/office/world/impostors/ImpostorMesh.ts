// The LOD2 impostor: a camera-facing quad per instance that samples the model's hemi-octahedral
// atlases (bakeImpostor.ts). It blends the four frames around the view direction (bilinear in
// the grid), each projected through its own frame plane, so turning around a tree is smooth. The
// view direction is taken in the instance's own frame (yaw and scale from its instance matrix),
// so each instance shows its own silhouette; lighting uses the baked normals rotated back to
// world space with the live sun and sky, so each instance is lit from the right side.
//
// The quad is a LodPart like any other: CullSystem writes the same instance matrices, tints and
// dither codes into it as into the meshes, and the dither patch (ditherMaterial.ts) applies.

import {
  Color,
  PlaneGeometry,
  ShaderMaterial,
  type Texture,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from "three";
import type { LodPart } from "../cull/registry";
import type { ImpostorAtlas } from "./bakeImpostor";

const vertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform vec3 uCenter;
uniform float uRadius;
uniform float uFrames;
varying vec4 vUv01;
varying vec4 vUv23;
varying vec4 vCell01;
varying vec4 vCell23;
varying vec4 vWeights;
varying vec3 vTint;
varying mat3 vRot;

vec2 hemiOctEncode(vec3 d) {
  d.y = max(d.y, 0.0);
  d /= abs(d.x) + d.y + abs(d.z);
  return vec2(d.x + d.z, d.x - d.z);
}
vec3 hemiOctDecode(vec2 p) {
  float tx = (p.x + p.y) * 0.5;
  float tz = (p.x - p.y) * 0.5;
  return normalize(vec3(tx, 1.0 - abs(tx) - abs(tz), tz));
}
vec2 frameUv(vec2 cell, vec3 Pm, vec3 Vm) {
  vec3 F = hemiOctDecode(cell / (uFrames - 1.0) * 2.0 - 1.0);
  vec3 up0 = abs(F.y) > 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
  vec3 r = normalize(cross(up0, F));
  vec3 u = cross(F, r);
  // Where the view ray through this billboard point meets the frame's plane.
  vec3 Q = Pm - Vm * (dot(Pm, F) / max(dot(Vm, F), 0.05));
  return vec2(dot(Q, r), dot(Q, u)) / (2.0 * uRadius) + 0.5;
}

void main() {
  mat4 world = modelMatrix * instanceMatrix;
  vec3 centerW = (world * vec4(uCenter, 1.0)).xyz;
  mat3 rs = mat3(world);
  float s = length(rs[0]);
  mat3 rot = rs / s;
  vRot = rot;
  vec3 V = normalize(cameraPosition - centerW);
  vec3 Vm = transpose(rot) * V;
  Vm = normalize(vec3(Vm.x, max(Vm.y, 0.0) + 1e-4, Vm.z));

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 offW = (camRight * position.x + camUp * position.y) * (2.0 * uRadius * s);
  vec3 Pm = transpose(rot) * offW / s;

  vec2 g = (hemiOctEncode(Vm) * 0.5 + 0.5) * (uFrames - 1.0);
  vec2 g0 = min(floor(g), vec2(uFrames - 2.0));
  vec2 f = clamp(g - g0, 0.0, 1.0);
  vec2 c0 = g0, c1 = g0 + vec2(1.0, 0.0), c2 = g0 + vec2(0.0, 1.0), c3 = g0 + vec2(1.0, 1.0);
  vUv01 = vec4(frameUv(c0, Pm, Vm), frameUv(c1, Pm, Vm));
  vUv23 = vec4(frameUv(c2, Pm, Vm), frameUv(c3, Pm, Vm));
  vCell01 = vec4(c0, c1);
  vCell23 = vec4(c2, c3);
  // Sharpened bilinear weights: mostly one frame, a short blend between neighbours (less ghosting).
  f = smoothstep(0.2, 0.8, f);
  vWeights = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  #ifdef USE_INSTANCING_COLOR
    vTint = instanceColor;
  #else
    vTint = vec3(1.0);
  #endif
  vec4 mvPosition = viewMatrix * vec4(centerW + offW, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const fragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform float uFrames;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uSky;
uniform vec3 uGround;
uniform float uSunVisibility;
varying vec4 vUv01;
varying vec4 vUv23;
varying vec4 vCell01;
varying vec4 vCell23;
varying vec4 vWeights;
varying vec3 vTint;
varying mat3 vRot;

void tap(vec2 uv, vec2 cell, float w, inout vec4 albedo, inout vec4 nrm) {
  if (w <= 0.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return;
  vec2 a = (cell + uv) / uFrames;
  albedo += w * texture2D(uAlbedo, a);
  nrm += w * texture2D(uNormal, a);
}

vec3 octDecode(vec2 f) {
  f = f * 2.0 - 1.0;
  vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y));
  float t = clamp(-n.z, 0.0, 1.0);
  n.x += n.x >= 0.0 ? -t : t;
  n.y += n.y >= 0.0 ? -t : t;
  return normalize(n);
}

void main() {
  vec4 albedo = vec4(0.0);
  vec4 nrm = vec4(0.0);
  tap(vUv01.xy, vCell01.xy, vWeights.x, albedo, nrm);
  tap(vUv01.zw, vCell01.zw, vWeights.y, albedo, nrm);
  tap(vUv23.xy, vCell23.xy, vWeights.z, albedo, nrm);
  tap(vUv23.zw, vCell23.zw, vWeights.w, albedo, nrm);
  // Stochastic alpha test: a sparse canopy keeps its average coverage instead of filling in when
  // the mips average thin leaves. Interleaved gradient noise, so it does not line up with the
  // LOD crossfade's Bayer pattern.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (albedo.a < mix(0.25, 0.75, noise)) discard;
  // Uncovered texels are zero in both atlases, so dividing by coverage un-premultiplies.
  vec3 base = albedo.rgb / albedo.a * vTint;
  // Normal atlas: rg octahedral normal, b visibility from above, a coverage (all premultiplied).
  float cover = max(nrm.a, 1e-3);
  vec3 n = nrm.a > 0.0 ? normalize(vRot * octDecode(nrm.rg / cover)) : vec3(0.0, 1.0, 0.0);
  float vis = nrm.a > 0.0 ? clamp(nrm.b / cover, 0.0, 1.0) : 1.0;
  // Lambert under the scene's sun and hemisphere light (three.js: irradiance x albedo / pi).
  float ndl = max(dot(n, uSunDir), 0.0);
  vec3 sky = mix(uGround, uSky, 0.5 * n.y + 0.5) * mix(0.55, 1.0, vis);
  vec3 outgoing = base * RECIPROCAL_PI * (uSun * ndl * vis * uSunVisibility + sky);
  gl_FragColor = vec4(outgoing, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export type ImpostorLighting = { sunDir: Vector3; sun: Color; sky: Color; ground: Color; sunVisibility: number };

export function createImpostorMaterial(lighting: ImpostorLighting): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        uAlbedo: { value: null as Texture | null },
        uNormal: { value: null as Texture | null },
        uFrames: { value: 8 },
        uCenter: { value: new Vector3() },
        uRadius: { value: 1 },
        uSunDir: { value: lighting.sunDir.clone().normalize() },
        uSun: { value: lighting.sun.clone() },
        uSky: { value: lighting.sky.clone() },
        uGround: { value: lighting.ground.clone() },
        uSunVisibility: { value: lighting.sunVisibility },
      },
    ]),
  });
}

/** Points the material at a baked atlas (swapping in one frame when a rebake finishes). */
export function useAtlas(material: ShaderMaterial, atlas: ImpostorAtlas): void {
  material.uniforms.uAlbedo.value = atlas.albedo.texture;
  material.uniforms.uNormal.value = atlas.normal.texture;
  material.uniforms.uFrames.value = atlas.frames;
  material.uniforms.uCenter.value.copy(atlas.center);
  material.uniforms.uRadius.value = atlas.radius;
}

const QUAD = new PlaneGeometry(1, 1);

/** The LOD2 part of a model: one quad, drawn with the impostor material. */
export function impostorPart(material: ShaderMaterial): LodPart {
  return { geometry: QUAD, material };
}
