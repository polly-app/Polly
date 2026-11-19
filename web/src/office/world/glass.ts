// The curtain-wall shader: a MeshStandardMaterial extended with mullions, floor-edge spandrels,
// louvred plant floors, a tall lobby, offices with real depth behind the glass (interior mapping)
// and reflections from the tower's own probe (see Buildings.tsx). Mullions and sills are
// anodised aluminium with a rounded profile, so their edges catch the sky (skyEnv.ts) and the sun
// as thin bright lines; each pane is a hair out of plane and slightly bowed, so reflections break
// up pane by pane the way real curtain walls do.
//
// Vertex attributes: aFacade (u in panels along the wall, v in metres above the base), aTint
// (glass colour), aGrid (panel width, floor height, spandrel fraction, seed) and aFinish
// (reflectivity, 1 for a louvre screen, plant floor every n floors).

import { CustomBlending, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, type Vector3, type Vector4, type WebGLCubeRenderTarget } from "three";
import { atmosphereGLSL, atmosphereUniforms } from "./atmosphere";
import { skyEnvGLSL, skyEnvUniforms } from "./skyEnv";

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
uniform float uLobbyOpen;
#ifdef TOWER_OPENING
uniform vec4 uOpenA;
uniform vec4 uOpenB;
uniform vec4 uOpenC;
#endif
${atmosphereGLSL}
${skyEnvGLSL}
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
const float LOBBY = 7.0;
const float ENV_RADIUS = ${ENV_RADIUS.toFixed(1)};

// Ground seen in glass: real coated glass mirrors the street darker and greyer than the sky
// (the sunlit lawn would otherwise turn whole towers green from above).
vec3 tameGround(vec3 env, float down) {
  float k = smoothstep(0.0, 0.35, down);
  vec3 grey = vec3(dot(env, vec3(0.2126, 0.7152, 0.0722)));
  return mix(env, mix(grey, env, 0.4) * 0.62, k * 0.85);
}

// Reflection lookup with parallax: the probe sits inside the tower, so trace the reflected ray
// out to a sphere around the probe and look up the direction from the probe to where it lands.
// Until the probe has rendered, the prefiltered sky stands in (or the analytic sky before that).
vec3 sampleEnv(vec3 P, vec3 R, float lod) {
  if (uEnvReady < 0.5) {
    vec3 ground = mix(uHorizon * 0.75, vec3(0.12, 0.15, 0.15), smoothstep(0.0, 0.3, -R.y));
    vec3 sky = uSkyEnvReady > 0.5 ? skyEnv(R, lod * 0.12) : skyGradient(normalize(vec3(R.x, max(R.y, 0.0), R.z)));
    return mix(sky, ground, smoothstep(-0.002, 0.012, -R.y));
  }
  vec3 o = P - uEnvPos;
  float b = dot(o, R);
  float c = dot(o, o) - ENV_RADIUS * ENV_RADIUS;
  float t = -b + sqrt(max(b * b - c, 0.0));
  vec4 probe = textureLod(uEnv, normalize(o + R * t), lod);
  vec3 env = min(probe.rgb, vec3(60.0));
  // Where the probe saw open sky (alpha 0, see Sky.tsx), the sky map is sharper: the sky is at
  // infinity, so it needs no parallax either. (Its levels are blurred per roughness, not plain
  // downsamples, so a probe level maps to a gentler one here.)
  if (uSkyEnvReady > 0.5) env = mix(min(skyEnvLod(R, lod * 0.6), vec3(60.0)), env, smoothstep(0.1, 0.9, probe.a));
  return tameGround(env, -R.y);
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

/** How much of the light behind see-through lobby glass comes through (the rest is the coating). */
const LOBBY_TRANSMIT = 0.88;

/**
 * A department tower's front as its glass opens (interior/building.ts `towerEntrance`), in world
 * terms: `a` the tower's frame (x, z, ry, base y); `b` the window's half width, where it and the
 * doorway start (building-local z), the doorway's half width and where it ends; `c` where the
 * doorway gets lower (under the vestibule's transom), its height there and its height behind.
 */
export type GlassOpening = { a: Vector4; b: Vector4; c: Vector4 };

/**
 * The curtain-wall material. `lobby` (the HQ, and a tower a department can be walked into): a
 * uniform 0 to 1 that turns the lobby glazing (and the porch) from painted rooms into real
 * see-through glass, so the lobby itself shows (see interior/approach.ts). That material is
 * blended, premultiplied: what the glass reflects is added over what is behind it, which comes
 * through dimmed by the coating. It stays opaque (alpha 1) everywhere else and while the uniform
 * is 0. `opening` (a tower): only the front window turns see-through, and once it is open the
 * doorway through the vestibule and the facade is not drawn at all.
 */
export function glassMaterial(env: EnvUniforms, lobby?: { value: number }, opening?: GlassOpening): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.05, metalness: 0 });
  if (opening) mat.defines = { TOWER_OPENING: "" };
  if (lobby) {
    mat.transparent = true;
    mat.blending = CustomBlending;
    mat.blendSrc = OneFactor;
    mat.blendDst = OneMinusSrcAlphaFactor;
  }
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphereUniforms(), skyEnvUniforms(), env, { uLobbyOpen: lobby ?? { value: 0 } });
    if (opening) Object.assign(shader.uniforms, { uOpenA: { value: opening.a }, uOpenB: { value: opening.b }, uOpenC: { value: opening.c } });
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
#ifdef TOWER_OPENING
  // The tower's own frame; the open doorway is not drawn.
  vec2 openD = vWPos.xz - uOpenA.xy;
  vec2 openLocal = vec2(cos(uOpenA.z) * openD.x - sin(uOpenA.z) * openD.y, sin(uOpenA.z) * openD.x + cos(uOpenA.z) * openD.y);
  float openTop = openLocal.y > uOpenC.x ? uOpenC.y : uOpenC.z;
  if (uLobbyOpen > 0.5 && abs(openLocal.x) < uOpenB.z && openLocal.y > uOpenB.y && openLocal.y < uOpenB.w && vWPos.y - uOpenA.w < openTop) discard;
#endif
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
  // Sill: a slimmer aluminium line where the spandrel meets the vision glass.
  float dSill = lobby ? 1e3 : abs(lc.y - vGrid.z) * rowH;
  float mull = max(max(1.0 - smoothstep(0.045 - aa.x, 0.045 + aa.x, dm.x),
                       1.0 - smoothstep(0.055 - aa.y, 0.055 + aa.y, dm.y)),
                   1.0 - smoothstep(0.03 - aa.y, 0.03 + aa.y, dSill));
  // Across the nearest mullion, -1..1, and which way that runs (along the wall or up it): the
  // rounded profile that makes its edges catch the light.
  float ox = (lc.x < 0.5 ? lc.x : lc.x - 1.0) * panelW / 0.045;
  float oy = (lc.y < 0.5 ? lc.y : lc.y - 1.0) * rowH / 0.055;
  float os = lobby ? 1e3 : (lc.y - vGrid.z) * rowH / 0.03;
  float across = abs(ox) < min(abs(oy), abs(os)) ? ox : (abs(oy) < abs(os) ? oy : os);
  float alongWall = abs(ox) < min(abs(oy), abs(os)) ? 1.0 : 0.0;
  // Opaque spandrel band hiding each floor slab.
  float sp = lobby ? 0.0 : 1.0 - smoothstep(vGrid.z * rowH - aa.y, vGrid.z * rowH + aa.y, lc.y * rowH);
  // Where a panel shrinks under a few pixels, fade the pattern to its average instead of shimmering.
  float fadeX = smoothstep(0.1, 0.4, aa.x / panelW);
  float fadeY = smoothstep(0.1, 0.4, aa.y / rowH);
  float fade = max(fadeX, fadeY);
  mull = mix(mull, 0.09 / panelW + 0.17 / rowH, fade);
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
  vec3 mullionCol = vec3(0.2, 0.21, 0.23); // metal: most of its look is the sky it reflects
  vec3 louvreCol = mix(vec3(0.06, 0.065, 0.07), vec3(0.24, 0.25, 0.26), slat);
  diffuseColor.rgb = mix(mix(glassBody, spandrelCol, sp), louvreCol, louvre * (1.0 - mull));
  diffuseColor.rgb = mix(diffuseColor.rgb, mullionCol, mull);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        /* glsl */ `#include <roughnessmap_fragment>
  roughnessFactor = mix(mix(mix(0.04, 0.35, sp), 0.55, louvre), 0.35, mull);`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `{
    vec3 V = normalize(cameraPosition - vWPos);
    vec3 N0 = normalize(vWNormal);
    vec3 T = normalize(vec3(N0.z, 0.0, -N0.x));
    vec3 UPW = vec3(0.0, 1.0, 0.0);
    // Panes are never perfectly coplanar: each tilts a hair, and is bowed a little (some in,
    // some out), so reflections break up per panel and bend across it.
    vec3 jitter = vec3(gHash(cellId + 3.1) - 0.5, (gHash(cellId + 7.7) - 0.5) * 0.5, gHash(cellId + 5.3) - 0.5);
    float bow = (gHash(cellId + 4.6) - 0.5) * 0.05;
    float paneY = sp > 0.5 ? 0.5 : (lc.y - vGrid.z) / max(1.0 - vGrid.z, 0.05);
    vec3 pillow = (T * (fract(vFacade.x) - 0.5) + UPW * (paneY - 0.5) * 0.6) * bow;
    vec3 N = normalize(N0 + (jitter * 0.018 + pillow) * (1.0 - fade));
    vec3 R = reflect(-V, N);
    // One reflection lookup serves the vision glass and the spandrels (which are opaque glass:
    // the same mirror, a little softer, over a dark body).
    float spAmt = sp * (1.0 - louvre) * (1.0 - mull);
    vec3 env = sampleEnv(vWPos, R, spAmt > glassAmt ? 1.5 : 0.0);
    vec3 tintN = vTint / max(max(vTint.r, vTint.g), vTint.b);
    // Coated curtain-wall glass: reflections pick up a little of the coating colour, and the
    // coating varies a touch from pane to pane.
    env *= mix(vec3(1.0), tintN, 0.3) * (0.94 + 0.12 * gHash(cellId + 8.3) * (1.0 - fade));

    float F0 = mix(0.24, 0.48, vFinish.x);
    float F = F0 + (1.0 - F0) * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float Fs = F * 0.85;

    // Each layer below is only worked out where it shows (whole panels at a time, so the
    // branches stay coherent).
    vec3 lit = outgoingLight * (1.0 - F * glassAmt) * (1.0 - Fs * spAmt) * (1.0 - 0.45 * mull)
             + env * mix(vec3(1.0), tintN, 0.3) * Fs * spAmt;

    // See-through lobby glass (the HQ near its doors): no painted room, and the real lobby behind
    // shows through what the glass does not reflect.
    float open = lobby ? uLobbyOpen : 0.0;
#ifdef TOWER_OPENING
    // Only the front window: the vestibule and the plate's front face.
    if (openLocal.y < uOpenB.y || abs(openLocal.x) > uOpenB.x) open = 0.0;
#endif
    float alphaOut = 1.0 - glassAmt * (1.0 - F) * open * ${LOBBY_TRANSMIT.toFixed(2)};

    if (glassAmt > 0.001) {
      // Rooms two panels wide, one floor tall, 7 m deep (the lobby is double height and deeper).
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
      lit += (env * F + inside * (1.0 - F) * (1.0 - open)) * glassAmt;
    }

    if (mull > 0.001) {
      // Mullions and sills: aluminium with rounded edges. The profile tilts the normal across
      // the bar, so its top edges mirror the sky and the sun leaves a thin glint along it.
      float prof = sign(across) * smoothstep(0.35, 1.0, abs(across));
      vec3 Nm = normalize(N0 + (alongWall > 0.5 ? T : UPW) * prof * 0.9 * (1.0 - fade));
      vec3 Rm = reflect(-V, Nm);
      vec3 mEnv = uSkyEnvReady > 0.5 ? skyEnv(Rm, 0.32) : skyGradient(normalize(vec3(Rm.x, max(Rm.y, 0.02), Rm.z)));
      mEnv = tameGround(mEnv, -Rm.y);
      float Fm = 0.5 + 0.5 * pow(1.0 - max(dot(Nm, V), 0.0), 5.0);
      float glint = pow(max(dot(Rm, uSunDir), 0.0), 220.0) * (1.0 - fade);
      // Seen from afar the bars blur into the glass: less mirror, so the lattice doesn't wash it out.
      vec3 metal = mEnv * Fm * vec3(0.8, 0.82, 0.85) * (1.0 - 0.6 * fade) + uSunColor * glint * 5.0;
      lit += metal * mull * 0.55;
    }

    float lAmt = louvre * (1.0 - mull);
    if (lAmt > 0.001) {
      // Louvre slats: metal blades angled up, their tops mirroring the sky.
      vec3 Nl = normalize(N0 + UPW * (slat - 0.4) * 1.3 * (1.0 - fade));
      vec3 Rl = reflect(-V, Nl);
      vec3 lEnv = uSkyEnvReady > 0.5 ? skyEnv(Rl, 0.45) : skyGradient(normalize(vec3(Rl.x, max(Rl.y, 0.02), Rl.z)));
      lit += tameGround(lEnv, -Rl.y) * 0.4 * (0.3 + 0.7 * slat) * lAmt;
    }
    outgoingLight = lit;
    diffuseColor.a = alphaOut;
  }
  #include <opaque_fragment>`,
      );
  };
  return mat;
}
