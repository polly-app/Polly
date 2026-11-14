// Sky dome: atmospheric gradient, a visible sun with its glow, and a layer of fair-weather
// cumulus 1.3 km up, painted from fractal noise with grey cores, bright rims and a silver lining
// toward the sun.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BackSide, type Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector2 } from "three";
import { atmosphereGLSL, atmosphereUniforms, noiseGLSL } from "./atmosphere";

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
${noiseGLSL}
${atmosphereGLSL}
uniform float uTime;
uniform float uCloudBase;
uniform float uCloudCover;
uniform vec2 uWind;
varying vec3 vDir;

const float CLOUD_SCALE = 0.0007; // noise units per metre: cloud clusters are ~1.5 km across

float fbm(vec2 p, int octaves) {
  float s = 0.0;
  float a = 0.5;
  const mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    s += a * snoise(p);
    p = m * p;
    a *= 0.5;
  }
  return s;
}

// Cloud layer seen from below: the view ray is projected onto a plane at cloud-base height and the
// clouds are painted there from domain-warped fractal noise. No raymarching, so no sampling
// artefacts; shading comes from the noise itself: thick cores are grey (their bases are in their
// own shadow), thin edges are bright, and edges facing the sun get a silver lining.
float cloudField(vec2 p, int octaves) {
  vec2 warp = vec2(fbm(p * 0.5 + vec2(3.1, 1.7), 3), fbm(p * 0.5 + vec2(8.3, 2.9), 3));
  return fbm(p + warp * 0.55, octaves) * 0.5 + 0.5;
}

vec4 clouds(vec3 dir) {
  if (dir.y < 0.005) return vec4(0.0);
  float t = (uCloudBase - cameraPosition.y) / dir.y;
  vec2 p = (cameraPosition.xz + dir.xz * t + uWind * uTime) * CLOUD_SCALE;

  // Fewer octaves and softer edges toward the horizon, where detail shrinks below a pixel.
  float far = smoothstep(6000.0, 40000.0, t);
  int octaves = far > 0.6 ? 3 : far > 0.25 ? 4 : 6;
  float n = cloudField(p, octaves);

  float threshold = 1.0 - uCloudCover;
  float soft = mix(0.16, 0.3, far);
  float cover = smoothstep(threshold, threshold + soft, n);
  if (cover <= 0.0) return vec4(0.0);
  float dens = smoothstep(threshold, threshold + 0.38, n); // 0 at the rim, 1 in the core

  // Self-shadow: denser cloud toward the sun darkens this side.
  vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * 0.05;
  float towardSun = cloudField(p + toSun, 3);
  float shade = clamp((towardSun - n) * 5.0, 0.0, 1.0);

  float cosT = max(dot(dir, uSunDir), 0.0);
  vec3 bright = vec3(1.08, 1.06, 1.04) + uSunColor * 0.12;
  vec3 base = mix(uHorizon, vec3(0.52, 0.55, 0.62), 0.6);
  vec3 col = mix(bright, base, pow(dens, 1.4) * 0.8);
  col *= 1.0 - 0.22 * shade;
  col += uSunColor * (pow(cosT, 6.0) * 0.5 + pow(cosT, 30.0) * 1.5) * (1.0 - dens); // silver lining

  // Distant clouds sink into the haze.
  col = mix(col, skyGradient(dir), far * 0.6);
  float alpha = cover * smoothstep(0.005, 0.07, dir.y) * (1.0 - far * 0.35);
  return vec4(col, alpha);
}

void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyGradient(dir);

  float c = dot(dir, uSunDir);
  // Sun disc (a little larger than life so it reads on screen) and a tight bloom around it.
  float disc = smoothstep(0.999935, 0.99996, c);
  vec3 sun = uSunColor * (disc * 60.0 + pow(max(c, 0.0), 1200.0) * 3.0 + pow(max(c, 0.0), 160.0) * 0.5);

  vec4 cl = clouds(dir);
  col += sun * (1.0 - cl.a);
  col = mix(col, cl.rgb, cl.a);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Melt into the same haze the sea fades into, so the horizon has no seam.
  float haze = 1.0 - smoothstep(-0.005, 0.11, dir.y);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(dir), haze * haze * (3.0 - 2.0 * haze));
}
`;

export function SkyDome() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: UniformsUtils.merge([
          UniformsLib.fog,
          atmosphereUniforms(),
          {
            uTime: { value: 0 },
            uCloudBase: { value: 1300 },
            uCloudCover: { value: 0.42 },
            uWind: { value: new Vector2(7, 2.5) },
          },
        ]),
        vertexShader,
        fragmentShader,
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        fog: true,
      }),
    [],
  );
  const ref = useRef<Mesh>(null);
  useFrame(({ camera }, dt) => {
    material.uniforms.uTime.value += dt;
    ref.current?.position.copy(camera.position);
  });
  return (
    <mesh ref={ref} material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[10000, 48, 24]} />
    </mesh>
  );
}
