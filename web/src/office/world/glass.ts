// The curtain-wall shader: a MeshStandardMaterial extended with mullions, floor-edge spandrels,
// louvred plant floors, a tall lobby, offices with real depth behind the glass (interior mapping)
// and reflections from the tower's own probe (see Buildings.tsx).
//
// Vertex attributes: aFacade (u in panels along the wall, v in metres above the base), aTint
// (glass colour), aGrid (panel width, floor height, spandrel fraction, seed) and aFinish
// (reflectivity, 1 for a louvre screen, plant floor every n floors).

import { MeshStandardMaterial, type Vector3, type WebGLCubeRenderTarget } from "three";
import { atmosphereGLSL, atmosphereUniforms } from "./atmosphere";

const ENV_RADIUS = 280;

export type EnvUniforms = {
  uEnv: { value: WebGLCubeRenderTarget["texture"] };
  uEnvPos: { value: Vector3 };
  uEnvReady: { value: number };
};

const glassVertex = /* glsl */ `
attribute vec2 aFacade;
attribute vec3 aTint;
attribute vec4 aGrid;
attribute vec3 aFinish;
varying vec2 vFacade;
varying vec3 vTint;
varying vec4 vGrid;
varying vec3 vFinish;
varying vec3 vWPos;
varying vec3 vWNormal;
`;

const glassFragmentHead = /* glsl */ `
varying vec2 vFacade;
varying vec3 vTint;
varying vec4 vGrid;
varying vec3 vFinish;
varying vec3 vWPos;
varying vec3 vWNormal;
uniform samplerCube uEnv;
uniform vec3 uEnvPos;
uniform float uEnvReady;
${atmosphereGLSL}
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
const float LOBBY = 7.0;
const float ENV_RADIUS = ${ENV_RADIUS.toFixed(1)};

// Reflection lookup with parallax: the probe sits inside the tower, so trace the reflected ray
// out to a sphere around the probe and look up the direction from the probe to where it lands.
vec3 sampleEnv(vec3 P, vec3 R) {
  if (uEnvReady < 0.5) {
    vec3 sky = skyGradient(normalize(vec3(R.x, max(R.y, 0.0), R.z)));
    vec3 ground = mix(uHorizon * 0.75, vec3(0.12, 0.15, 0.15), smoothstep(0.0, 0.3, -R.y));
    return mix(sky, ground, smoothstep(-0.002, 0.012, -R.y));
  }
  vec3 o = P - uEnvPos;
  float b = dot(o, R);
  float c = dot(o, o) - ENV_RADIUS * ENV_RADIUS;
  float t = -b + sqrt(max(b * b - c, 0.0));
  return min(texture(uEnv, normalize(o + R * t)).rgb, vec3(60.0));
}

// Offices behind the glass, by interior mapping: trace the view ray into a box room behind each
// pair of panels and shade whichever surface it hits.
vec3 room(vec2 lc, vec2 size, float depth, vec3 d, float h, float h2, bool lobby) {
  vec3 p = vec3(lc * size, 0.0);
  vec3 t3 = vec3(
    d.x > 0.0 ? (size.x - p.x) / d.x : -p.x / min(d.x, -1e-4),
    d.y > 0.0 ? (size.y - p.y) / d.y : -p.y / min(d.y, -1e-4),
    depth / max(d.z, 1e-4)
  );
  float t = min(min(t3.x, t3.y), t3.z);
  vec3 hit = p + d * t;
  bool lit = h > 0.72 || lobby;
  vec3 col;
  if (t == t3.z) {
    // Back wall: partitions, the odd bright window to the far side.
    col = vec3(0.06, 0.06, 0.058) * (0.7 + 0.6 * h2);
  } else if (t == t3.y) {
    if (d.y > 0.0) {
      // Ceiling with a row of light panels.
      float panel = step(0.35, fract(hit.z / 2.4)) * step(fract(hit.z / 2.4), 0.65);
      col = vec3(0.075) + (lit ? vec3(0.9, 0.82, 0.62) * panel : vec3(0.0));
    } else {
      // Carpet, with desks as dark blocks.
      float desk = step(0.5, fract(hit.z / 3.0)) * step(0.25, fract(hit.x / size.x + 0.1));
      col = mix(vec3(0.035, 0.035, 0.04), vec3(0.015), desk);
    }
  } else {
    col = vec3(0.07, 0.068, 0.064);
  }
  col *= lit ? 1.9 : 1.0;
  col *= exp(-t * 0.06); // further in is darker
  return col;
}
`;

export function glassMaterial(env: EnvUniforms): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.05, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphereUniforms(), env);
    shader.vertexShader =
      glassVertex +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
  vFacade = aFacade;
  vTint = aTint;
  vGrid = aGrid;
  vFinish = aFinish;
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vWNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `${glassFragmentHead}\nvoid main() {`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
  // Curtain-wall grid. u counts panels along the wall, v is metres above the base.
  float panelW = vGrid.x;
  float floorH = vGrid.y;
  float seed = vGrid.w;
  bool screen = vFinish.y > 0.5;
  bool lobby = vFacade.y < LOBBY && !screen;
  float rowH = lobby ? LOBBY : floorH;
  float fy = lobby ? vFacade.y : vFacade.y - LOBBY;
  vec2 cell = vec2(floor(vFacade.x), lobby ? -1.0 : floor(fy / rowH));
  vec2 lc = vec2(fract(vFacade.x), lobby ? fy / rowH : fract(fy / rowH));
  vec2 aa = max(fwidth(vec2(vFacade.x * panelW, vFacade.y)), vec2(1e-4));
  vec2 dm = vec2(min(lc.x, 1.0 - lc.x) * panelW, min(lc.y, 1.0 - lc.y) * rowH);
  float mull = max(1.0 - smoothstep(0.045 - aa.x, 0.045 + aa.x, dm.x),
                   1.0 - smoothstep(0.055 - aa.y, 0.055 + aa.y, dm.y));
  // Opaque spandrel band hiding each floor slab.
  float sp = lobby ? 0.0 : 1.0 - smoothstep(vGrid.z * rowH - aa.y, vGrid.z * rowH + aa.y, lc.y * rowH);
  // Where a panel shrinks under a few pixels, fade the pattern to its average instead of shimmering.
  float fadeX = smoothstep(0.1, 0.4, aa.x / panelW);
  float fadeY = smoothstep(0.1, 0.4, aa.y / rowH);
  float fade = max(fadeX, fadeY);
  mull = mix(mull, 0.09 / panelW + 0.11 / rowH, fade);
  sp = mix(sp, lobby ? 0.0 : vGrid.z, fadeY);

  // Louvres: the rooftop screen and every few floors a plant-room band.
  float mechK = vFinish.z;
  float louvre = screen ? 1.0 : (!lobby && mechK > 0.5 && mod(cell.y + floor(seed), mechK) > mechK - 1.5) ? 1.0 : 0.0;
  float slat = smoothstep(0.35, 0.65, fract(vFacade.y / 0.32));
  slat = mix(slat, 0.5, smoothstep(0.08, 0.25, aa.y / 0.32));
  float glassAmt = (1.0 - mull) * (1.0 - sp) * (1.0 - louvre);
  vec2 cellId = cell + seed + floor(vWNormal.xz * 4.0 + 0.5) * vec2(17.0, 31.0);
  float h1 = gHash(cellId);

  vec3 glassBody = vTint * 0.05;
  vec3 spandrelCol = vTint * 0.22 + 0.012;
  vec3 mullionCol = vec3(0.36, 0.38, 0.41);
  vec3 louvreCol = mix(vec3(0.05, 0.055, 0.06), vec3(0.16, 0.17, 0.18), slat);
  diffuseColor.rgb = mix(mix(glassBody, spandrelCol, sp), louvreCol, louvre * (1.0 - mull));
  diffuseColor.rgb = mix(diffuseColor.rgb, mullionCol, mull);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
  roughnessFactor = mix(mix(mix(0.04, 0.35, sp), 0.55, louvre), 0.4, mull);`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `{
    vec3 V = normalize(cameraPosition - vWPos);
    vec3 N0 = normalize(vWNormal);
    // Panes are never perfectly coplanar: each tilts a hair, so reflections break up per panel.
    vec3 jitter = vec3(gHash(cellId + 3.1) - 0.5, (gHash(cellId + 7.7) - 0.5) * 0.5, gHash(cellId + 5.3) - 0.5);
    vec3 N = normalize(N0 + jitter * 0.018 * (1.0 - fade));
    vec3 R = reflect(-V, N);
    vec3 env = sampleEnv(vWPos, R);
    vec3 tintN = vTint / max(max(vTint.r, vTint.g), vTint.b);
    // Coated curtain-wall glass: reflections pick up a little of the coating colour.
    env *= mix(vec3(1.0), tintN, 0.22);

    float F0 = mix(0.28, 0.5, vFinish.x);
    float F = F0 + (1.0 - F0) * pow(1.0 - max(dot(N, V), 0.0), 5.0);

    // Rooms two panels wide, one floor tall, 7 m deep (the lobby is double height and deeper).
    vec3 T = normalize(vec3(N0.z, 0.0, -N0.x));
    vec3 d = -V;
    vec3 rd = normalize(vec3(dot(d, T), d.y, -dot(d, N0)));
    vec2 roomLc = vec2(fract(vFacade.x * 0.5), lc.y);
    vec2 roomSize = vec2(panelW * 2.0, rowH);
    vec3 inside = room(roomLc, roomSize, lobby ? 12.0 : 7.0, rd, h1, gHash(cellId + 9.2), lobby);
    // Some offices have their blinds down.
    float blindLine = 1.0 - (gHash(cellId + 2.4) * 0.8 + 0.2);
    if (!lobby && h1 > 0.45 && h1 < 0.72 && lc.y > blindLine) inside = vec3(0.13, 0.13, 0.12);
    inside = mix(inside, vec3(0.045), fade);
    inside *= mix(vec3(1.0), tintN, 0.6);

    outgoingLight = outgoingLight * (1.0 - F * glassAmt)
                  + (env * F + inside * (1.0 - F)) * glassAmt
                  + env * 0.06 * (sp + louvre * 0.5) * (1.0 - mull);
  }
  #include <opaque_fragment>`,
      );
  };
  return mat;
}
