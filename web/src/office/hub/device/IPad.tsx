// The 3D iPad, drawn in its own transparent canvas over the DOM screen: aluminium body, black
// glass bezel, a glass sheen over the screen, and the hands. The screen opening is cut out of the
// canvas (a depth-only mask), so the DOM screen underneath shows through and stays crisp and
// clickable; the sheen and the thumbs are drawn over it, like real glass and real thumbs.

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Color, type Group, Matrix4, MeshBasicMaterial, MeshPhysicalMaterial, NormalBlending, ShaderMaterial, Vector2 } from "three";
import { brand } from "../../../shared/brand";
import { hubUi } from "../hubUi";
import { buildDevice } from "./geometry";
import { Hands } from "./Hands";
import { blankPose, guessLayout, type Layout, poseAt, screenMatrix, swayLight, syncClock } from "./motion";

export type DeviceShared = {
  /** The screen's rest layout, measured from the DOM by DeviceStage (null until it exists). */
  layout: Layout | null;
  /** Pointer over the window, -1 to 1 on each axis. */
  pointer: Vector2;
};

const SHEEN_VERT = /* glsl */ `
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vUv = position.xy / uSize + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// A soft diagonal band of light and a thinner second streak, with a little extra light along the
// top. Output is premultiplied white, so it only ever lightens the DOM screen underneath.
const SHEEN_FRAG = /* glsl */ `
uniform vec2 uLight;
uniform float uTilt;
uniform float uMotion;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float d = vUv.x * 0.62 + vUv.y * 0.78;
  float c = 1.02 + uLight.x * 0.9 - uLight.y * 0.5 - uTilt * 1.3;
  float band = exp(-pow((d - c) / 0.17, 2.0));
  float streak = exp(-pow((d - c + 0.3) / 0.035, 2.0));
  float top = smoothstep(0.7, 1.0, vUv.y);
  float a = band * 0.07 + streak * 0.035 + top * 0.025;
  a *= (1.0 + uMotion * 1.8) * uOpacity;
  a = min(a, 0.32);
  gl_FragColor = vec4(vec3(a), a);
}`;

const m = new Matrix4();
const aim = new Vector2();

export function IPad({ shared }: { shared: RefObject<DeviceShared> }) {
  const group = useRef<Group>(null);
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const pose = useMemo(blankPose, []);
  const light = useRef(new Vector2());

  // Geometry follows the screen's size and corner radius in metres; rebuilt only when they change.
  const [dims, setDims] = useState(() => {
    const l = guessLayout(size.width, size.height);
    return { w: l.wM, h: l.hM, r: l.radius / l.scale, inset: 1 / l.scale };
  });
  const geo = useMemo(() => buildDevice(dims.w, dims.h, dims.r, dims.inset), [dims]);
  useEffect(() => () => geo.dispose(), [geo]);

  const mats = useMemo(() => {
    const body = new MeshPhysicalMaterial({
      // Anodised aluminium with a lilac tint, satin rather than chrome.
      color: new Color(brand.lilac).lerp(new Color(brand.white), 0.25),
      metalness: 0.55,
      roughness: 0.3,
      clearcoat: 0.5,
      clearcoatRoughness: 0.18,
      envMapIntensity: 1.25,
    });
    const glass = new MeshPhysicalMaterial({
      color: new Color(brand.ink).multiplyScalar(0.3),
      metalness: 0,
      roughness: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.1,
    });
    const mask = new MeshBasicMaterial({ colorWrite: false });
    const sheen = new ShaderMaterial({
      vertexShader: SHEEN_VERT,
      fragmentShader: SHEEN_FRAG,
      uniforms: {
        uSize: { value: new Vector2(dims.w, dims.h) },
        uLight: { value: new Vector2() },
        uTilt: { value: 0 },
        uMotion: { value: 0 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: NormalBlending,
    });
    return { body, glass, mask, sheen };
  }, []);
  useEffect(() => () => Object.values(mats).forEach((x) => x.dispose()), [mats]);

  useFrame(() => {
    const now = performance.now();
    const c = syncClock(hubUi.get().open, now);
    poseAt(c, now, pose);
    const l = shared.current?.layout ?? guessLayout(size.width, size.height);
    const w = l.wM;
    const h = l.hM;
    const r = l.radius / l.scale;
    if (Math.abs(w - dims.w) > 1e-5 || Math.abs(h - dims.h) > 1e-5 || Math.abs(r - dims.r) > 1e-5) {
      setDims({ w, h, r, inset: 1 / l.scale });
      mats.sheen.uniforms.uSize.value.set(w, h);
    }
    const g = group.current;
    if (g) {
      screenMatrix(l, pose, m);
      g.matrix.copy(m);
      g.matrixWorldNeedsUpdate = true;
    }
    // Reflections drift slowly while held and lean toward the pointer, so light slides across the
    // bezel, the aluminium edges and the screen glass even when the screen itself is still.
    const p = shared.current?.pointer;
    const drift = swayLight(now);
    light.current.lerp(aim.set(drift.x + (p?.x ?? 0) * 0.22, drift.y + (p?.y ?? 0) * 0.12), 0.08);
    scene.environmentRotation.set(light.current.y + pose.rx * 0.5, light.current.x * 2.2, 0);
    const u = mats.sheen.uniforms;
    u.uLight.value.copy(light.current);
    u.uTilt.value = pose.rx;
    u.uMotion.value = pose.motion;
    u.uOpacity.value = pose.opacity;
  });

  return (
    <>
      <Environment resolution={256} frames={1} background={false} environmentIntensity={1}>
        {/* A big soft window up and behind the viewer, a tall strip to the right, a ceiling, and
            brand-tinted bounce from below and the side: the light the glass and metal reflect. */}
        <Lightformer form="rect" intensity={2.4} position={[-2.5, 3.5, 5]} scale={[7, 2.6, 1]} />
        {/* Right behind the viewer, so the flat glass of the bezel shows a soft gradient. */}
        <Lightformer form="rect" intensity={1.3} position={[0, 2.1, 6]} scale={[16, 2.4, 1]} />
        <Lightformer form="rect" intensity={3.2} position={[4.5, 0.8, 3.5]} scale={[0.7, 7, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[0, 6, 0]} scale={[10, 10, 1]} />
        <Lightformer form="rect" intensity={1.1} position={[0, 2, -6]} scale={[9, 3, 1]} />
        <Lightformer form="rect" intensity={0.7} color={brand.lilac} position={[0, -5, 2]} scale={[10, 10, 1]} />
        <Lightformer form="rect" intensity={0.6} color={brand.blue} position={[-6, 0, -1]} scale={[3, 6, 1]} />
      </Environment>
      <hemisphereLight args={[brand.white, brand.lilac, 0.55]} />
      <directionalLight position={[-0.6, 1.2, 1]} intensity={1.6} />
      <group ref={group} matrixAutoUpdate={false}>
        <mesh geometry={geo.body} material={mats.body} frustumCulled={false} />
        <mesh geometry={geo.bezel} material={mats.glass} frustumCulled={false} />
        {/* Depth only: hides the body behind the opening, leaves the canvas clear there. */}
        <mesh geometry={geo.screen} material={mats.mask} renderOrder={-1} frustumCulled={false} />
        <mesh geometry={geo.screen} material={mats.sheen} position-z={0.0002} renderOrder={2} frustumCulled={false} />
        <Hands outerW={geo.outerW} outerH={geo.outerH} />
      </group>
    </>
  );
}
