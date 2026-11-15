// Sky dome: scattering-based daylight, the sun with its glare, and a layer of fair-weather cumulus
// between 1.3 and 2.3 km up. The clouds are real volumes: each pixel marches a ray through the
// layer and, at every step, a second short ray toward the sun, so they have lit sides, shaded
// bases and soft, eroded edges.

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BackSide, type Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector2 } from "three";
import { atmosphereGLSL, atmosphereUniforms } from "./atmosphere";
import { themeStore } from "../interior/themeStore";
import { cloudNoiseTexture } from "./cloudNoise";
import { captureSkyEnv, invalidateSkyEnv } from "./skyEnv";

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDir = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const fragmentShader = /* glsl */ `
#include <fog_pars_fragment>
${atmosphereGLSL}
uniform sampler3D uNoise;
uniform float uTime;
uniform float uCloudBase;
uniform float uCloudTop;
uniform float uCloudCover;
uniform vec2 uWind;
uniform float uProbeMask;
varying vec3 vDir;

const int STEPS = 40;
const int LIGHT_STEPS = 5;
const float EXTINCTION = 0.024;   // per metre at full density
const float MAX_DIST = 48000.0;
const float SUN_POWER = 1.45;
// Skylight on the clouds: blue from above, greyer and dimmer on the shaded bases.
const vec3 AMBIENT_TOP = vec3(0.33, 0.43, 0.6);
const vec3 AMBIENT_BASE = vec3(0.17, 0.2, 0.27);

// Cloud water content at a point, 0..1. Big shapes come from the Perlin-Worley channel, cut by a
// coverage threshold that varies slowly across the sky; the height profile gives cumulus their
// flat bases and rounded tops; the detail channel then eats into the edges.
float cloudDensity(vec3 p, bool detailed) {
  float h = (p.y - uCloudBase) / (uCloudTop - uCloudBase);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec3 w = p + vec3(uWind.x, 0.0, uWind.y) * uTime;

  float weather = texture(uNoise, vec3(w.x * 2.3e-5, 0.31, w.z * 2.3e-5)).r;
  float threshold = 1.0 - uCloudCover * mix(0.55, 1.35, smoothstep(0.4, 0.85, weather));
  float shape = texture(uNoise, w / 4600.0).r;
  float profile = smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.35, 1.0, h));
  float d = clamp((shape * profile - threshold) / 0.28, 0.0, 1.0);
  if (d <= 0.0 || !detailed) return d;

  // Two sizes of puff: ~200 m lumps and ~60 m crinkle on top of them.
  vec3 drift = vec3(0.0, uTime * 3.0, 0.0);
  float n = texture(uNoise, (w + drift) / 1150.0).g * 0.68 + texture(uNoise, (w - drift) / 370.0).g * 0.32;
  // Wispy underneath, billowing on top.
  float erode = mix(n, 1.0 - n, clamp(h * 4.0, 0.0, 1.0)) * 0.62;
  return clamp((d - erode) / (1.0 - erode), 0.0, 1.0);
}

float hg(float c, float g) {
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}

// Marches the view ray through the cloud layer. Returns the light scattered toward the camera in
// rgb and how much of the sky behind still shows through in a.
vec4 clouds(vec3 dir) {
  if (dir.y < 0.012) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (uCloudBase - cameraPosition.y) / dir.y;
  float t1 = min((uCloudTop - cameraPosition.y) / dir.y, MAX_DIST);
  if (t0 >= t1) return vec4(0.0, 0.0, 0.0, 1.0);

  float dt = (t1 - t0) / float(STEPS);
  // Per-pixel offset turns step banding into fine grain.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * jitter;

  // Sunlight scatters many times inside a cloud. Approximated with three octaves, each dimmer,
  // less directional and able to reach deeper: this is what keeps cloud bodies white, not grey.
  float c = dot(dir, uSunDir);
  vec3 phase = vec3(hg(c, 0.5), hg(c, 0.25), hg(c, 0.1)) * vec3(1.0, 0.4, 0.16);
  vec3 sunLight = uSunColor * SUN_POWER;

  float trans = 1.0;
  vec3 light = vec3(0.0);
  float depthSum = 0.0;
  float weightSum = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = cameraPosition + dir * t;
    float d = cloudDensity(p, t < 22000.0);
    if (d > 0.002) {
      // How much cloud lies between this point and the sun.
      float tau = 0.0;
      float ls = 45.0;
      vec3 lp = p;
      for (int j = 0; j < LIGHT_STEPS; j++) {
        lp += uSunDir * ls;
        tau += cloudDensity(lp, false) * ls;
        ls *= 1.7;
      }
      tau *= EXTINCTION;
      float h = clamp((p.y - uCloudBase) / (uCloudTop - uCloudBase), 0.0, 1.0);
      vec3 sunIn = sunLight * dot(phase, exp(-tau * vec3(1.0, 0.4, 0.14)));
      vec3 ambient = mix(AMBIENT_BASE, AMBIENT_TOP, smoothstep(0.0, 0.7, h));
      float stepTrans = exp(-d * EXTINCTION * dt);
      float w = trans * (1.0 - stepTrans);
      light += w * (sunIn + ambient);
      depthSum += w * t;
      weightSum += w;
      trans *= stepTrans;
      if (trans < 0.02) break;
    }
    t += dt;
  }
  if (weightSum <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);

  // Aerial perspective: distant clouds take on the colour of the air in front of them, then vanish.
  float dist = depthSum / weightSum;
  float airlight = 1.0 - exp(-dist / 26000.0);
  light = mix(light, skyGradient(dir) * (1.0 - trans), airlight);
  float gone = smoothstep(26000.0, MAX_DIST, dist);
  return vec4(light * (1.0 - gone), mix(trans, 1.0, gone));
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyGradient(dir);

  // Sun: a soft-edged disc that melts into its own glare rather than sitting on the sky as a dot.
  float theta = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));
  float disc = 1.0 - smoothstep(0.004, 0.0105, theta);
  vec3 sun = uSunColor * (disc * 30.0 + 9.0 * exp(-theta * 120.0) + 1.1 * exp(-theta * 30.0));

  vec4 cl = clouds(dir);
  col = (col + sun) * cl.a + cl.rgb;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Melt into the same haze the sea fades into, so the horizon has no seam.
  float haze = 1.0 - smoothstep(-0.005, 0.045, dir.y);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(dir), haze * haze * (3.0 - 2.0 * haze));
  // In the towers' reflection probes, alpha marks open sky (0) apart from anything in front of it
  // (1), so the glass can swap in the sharper sky map there (glass.ts).
  gl_FragColor.a = 1.0 - uProbeMask;
}
`;

/** 1 while a tower's reflection probe renders (see Buildings.tsx). */
export const SKY_PROBE_MASK = { value: 0 };

export function SkyDome() {
  const material = useMemo(() => {
    const m = new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        atmosphereUniforms(),
        {
          uNoise: { value: cloudNoiseTexture() },
          uTime: { value: 0 },
          uCloudBase: { value: 1300 },
          uCloudTop: { value: 2300 },
          uCloudCover: { value: 0.25 },
          uWind: { value: new Vector2(7, 2.5) },
        },
      ]),
      vertexShader,
      fragmentShader,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: true,
    });
    m.uniforms.uProbeMask = SKY_PROBE_MASK;
    return m;
  }, []);
  const ref = useRef<Mesh>(null);
  // The outdoor environment map is this sky: captured on the first frame (the fog is attached by
  // then) and again after a theme switch, never per frame.
  useEffect(() => themeStore.subscribe(invalidateSkyEnv), []);
  useFrame(({ camera, gl, scene }, dt) => {
    captureSkyEnv(gl, material, scene.fog);
    material.uniforms.uTime.value += dt;
    ref.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={ref} material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[10000, 48, 24]} />
    </mesh>
  );
}
