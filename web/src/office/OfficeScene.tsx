import { AgentsFullScreen, OfficeHint } from "./interior/AgentsFullScreen";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { type ComponentRef, lazy, Suspense, useEffect, useRef, useState } from "react";
import { subscribe as onBridge } from "../shared/bridge";
import { MathUtils, Vector3 } from "three";
import { AgentsLayer } from "./agents/AgentsLayer";
import { TabletZoom } from "./agents/TabletZoom";
import { LabelLayer } from "./characters/LabelLayer";
import { configureLoaders } from "./characters/loaders";
import { CharacterPreload } from "./characters/preload";
import { attachWindowKeys, exploreInput } from "./explore/input";
import { ExploreBoundary, Explorer } from "./explore/Explorer";
import { Hud } from "./explore/Hud";
import { HubOverlay, HubScene } from "./hub";
import { TalkLayer } from "./talk/TalkLayer";
import { MapOverlay, MapScene } from "./map";
import { MeetingDirector, MeetingHud } from "./meeting";
import { GameDirector, GameHud } from "./games";
import { modeStore, useAvailability, useFlying, useMode, wireBridge } from "./explore/mode";
import { DOLLHOUSE, dollhouseCenter } from "./interior/dollhouse";
import { Interior } from "./interior/Interior";
import { interiorSession, useInterior } from "./interior/interiorStore";
import { InteriorFill } from "./interior/InteriorFill";
import { InteriorRuntime } from "./interior/InteriorRuntime";
import { ModelPrewarm } from "./interior/ModelPrewarm";
import { Tablet } from "./interior/Tablet";
import { TeamsPanel } from "./teams/TeamsPanel";
import { DepartmentHint } from "./departments/DepartmentHint";
import { RideHint } from "./explore/ride/RideHint";
import { Scooters } from "./explore/ride/Scooters";
import { Helicopter } from "./heli/Helicopter";
import { Helipad } from "./world/Helipad";
import { SpaceScreenHint } from "./spaces/screens/SpaceScreenHint";
import { DepartmentsWorld } from "./departments/world/DepartmentsWorld";
import { useAdaptiveDpr } from "./perf/dprStore";
import { WorldScreenLayer } from "./worldScreen/layer";
import { PerfProbe } from "./perf/PerfProbe";
import { PerfRoot } from "./perf/PerfRoot";
import { EXPOSURE, TONE_MAPPING } from "./world/grade";
import { Buildings } from "./world/Buildings";
import { CullSystem } from "./world/cull/CullSystem";
import { pushOutOfTowers } from "./world/city";
import { groundHeight } from "./world/island";
import { Roads } from "./world/Roads";
import { BlobShadows } from "./world/shadows/BlobShadows";
import { ShadowSystem } from "./world/shadows/ShadowSystem";
import { SkyDome } from "./world/Sky";
import { Terrain } from "./world/Terrain";
import { Trees } from "./world/Trees";
import { Vegetation } from "./world/Vegetation";
import { Water } from "./world/Water";
import { JoinPrompt, PresenceChip } from "./multiplayer/InvitePane";
import { PresenceSender, RemotePeople } from "./multiplayer/RemotePeople";
import { MicControls, VoiceRuntime } from "./voice/MicControls";
import { Cinematic } from "./intro/Cinematic";
import { IntroOverlay } from "./intro/IntroOverlay";
import { SetupAgain } from "./onboarding/SetupAgain";
import { IntroWarmup } from "./intro/IntroWarmup";
import { useIntro } from "./intro/introStore";

// The interior's development panel exists only in development: in a production build the condition
// is false at build time, so the dynamic import and the module are dropped.
const DevPanel = import.meta.env.DEV ? lazy(() => import("./interior/DevPanel")) : null;

type OrbitControlsImpl = ComponentRef<typeof OrbitControls>;
// Haze colour picked to match the sky just above the horizon, so the sea fades into it seamlessly.
const HAZE = "#d3e3ec";

// Camera limits: never so far out that the world's edge shows, never under the ground.
// Close enough to see people at the plaza.
const MIN_DISTANCE = 4;
const MAX_DISTANCE = 560;
const PAN_RADIUS = 230;
const INITIAL_TARGET: [number, number, number] = [0, 4, 0];

/**
 * Keeps the orbit target over the island and the camera above the ground and the sea. In the
 * Dollhouse (world view inside the HQ) it keeps the target on the current floor instead.
 */
function CameraBounds({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const centre = useRef(new Vector3());
  useFrame(() => {
    const c = controls.current;
    if (!c || !c.enabled) return;
    const t = c.target;
    if (interiorSession.active) {
      dollhouseCenter(interiorSession.level, centre.current);
      const dx = t.x - centre.current.x;
      const dz = t.z - centre.current.z;
      const d = Math.hypot(dx, dz);
      if (d > DOLLHOUSE.targetRadius) {
        const k = DOLLHOUSE.targetRadius / d;
        t.x = centre.current.x + dx * k;
        t.z = centre.current.z + dz * k;
      }
      t.y = centre.current.y;
      return;
    }
    const d = Math.hypot(t.x, t.z);
    if (d > PAN_RADIUS) {
      const k = PAN_RADIUS / d;
      c.object.position.x -= t.x * (1 - k);
      c.object.position.z -= t.z * (1 - k);
      t.x *= k;
      t.z *= k;
    }
    t.y = MathUtils.clamp(t.y, 0, 12);
    const cam = c.object.position;
    pushOutOfTowers(cam);
    const floor = Math.max(groundHeight(cam.x, cam.z), 0) + 1.6;
    if (cam.y < floor) cam.y = floor;
  });
  return null;
}

function IslandWorld() {
  const controls = useRef<OrbitControlsImpl>(null);
  const mode = useMode();
  const availability = useAvailability();
  const flying = useFlying();
  const inside = useInterior().active;
  const intro = useIntro();
  // The orbit camera runs in world view (once the fly-out has landed), and until the player has
  // loaded. It stays mounted so its state survives the trip; the explorer moves its target.
  // Behind the title screen the cinematic has the camera instead.
  const orbit = intro !== "menu" && intro !== "loading" && (availability !== "ready" || (mode === "world" && !flying));
  return (
    <>
      <color attach="background" args={[HAZE]} />
      <fog attach="fog" args={[HAZE, 900, 5200]} />
      <SkyDome />
      {/* Near-noon sun: bright, slightly warm white. With the sun this high, faces turned away from
          it are lit by the sky alone, so the sky fill is strong; the bounce below is the pale paving
          and grass, so it's lighter than plain green. */}
      <hemisphereLight args={["#dde8f4", "#8f9670", 1.5]} />
      <ShadowSystem />
      <Terrain />
      <Roads />
      <Buildings />
      <DepartmentsWorld />
      <Vegetation />
      <Suspense fallback={null}>
        <Trees />
      </Suspense>
      <Water />
      <CullSystem />
      <BlobShadows />
      <Suspense fallback={null}>
        <ExploreBoundary>
          <Explorer />
          <CharacterPreload />
        </ExploreBoundary>
      </Suspense>
      <InteriorRuntime />
      <Interior />
      <ModelPrewarm />
      <InteriorFill />
      <Suspense fallback={null}>
        <RemotePeople />
      </Suspense>
      <Suspense fallback={null}>
        <Scooters />
      </Suspense>
      <Helipad />
      <Helicopter />
      <PresenceSender />
      <MeetingDirector />
      <GameDirector />
      <OrbitControls
            ref={controls}
            makeDefault
            enabled={orbit}
            target={INITIAL_TARGET}
            enableDamping
            dampingFactor={0.07}
            rotateSpeed={0.55}
            zoomSpeed={0.8}
            panSpeed={0.8}
            zoomToCursor={!inside}
            screenSpacePanning={false}
            enablePan={!inside}
            minDistance={inside ? DOLLHOUSE.minDistance : MIN_DISTANCE}
            maxDistance={inside ? DOLLHOUSE.maxDistance : MAX_DISTANCE}
            minPolarAngle={inside ? DOLLHOUSE.minPolarAngle : 0.12}
            maxPolarAngle={inside ? DOLLHOUSE.maxPolarAngle : 1.52}
      />
      <CameraBounds controls={controls} />
      <Cinematic />
      <IntroWarmup />
      <LabelLayer />
    </>
  );
}

export function OfficeScene() {
  const dpr = useAdaptiveDpr();
  const intro = useIntro();
  // The app hides the office behind other pages; stop rendering then.
  const [visible, setVisible] = useState(true);
  useEffect(
    () =>
      onBridge((msg) => {
        if (msg.type === "office.setVisible") setVisible(msg.visible !== false);
      }),
    [],
  );
  useEffect(() => {
    if (!visible) exploreInput.reset();
  }, [visible]);
  useEffect(() => {
    const detachKeys = attachWindowKeys(window, exploreInput, modeStore);
    const detachBridge = wireBridge();
    return () => {
      detachKeys();
      detachBridge();
    };
  }, []);
  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      {/* Live screen HTML, under the canvas: seen through the holes the screens cut in it. */}
      <WorldScreenLayer />
      <Canvas
        onCreated={({ gl }) => {
          // The HQ's materials clip against the Dollhouse cut plane.
          gl.localClippingEnabled = true;
          configureLoaders(gl);
        }}
        frameloop={visible ? "always" : "never"}
        shadows="soft" dpr={dpr} gl={{ toneMapping: TONE_MAPPING, toneMappingExposure: EXPOSURE }} camera={{ position: [270, 170, 270], fov: 42, near: 0.3, far: 30000 }}>
        <IslandWorld />
        <TabletZoom />
        <HubScene />
        <MapScene />
        <PerfProbe />
      </Canvas>
      {/* The world's own UI waits behind the title screen (hidden, still mounted so the stores
          connect while the menu is up). */}
      <div className="office-ui" data-hidden={intro !== "done" || undefined}>
        <Hud />
        <Tablet />
        <AgentsLayer />
        <HubOverlay />
        <TalkLayer />
        <TeamsPanel />
        <MapOverlay />
        <DepartmentHint />
        <RideHint />
        <OfficeHint />
        <SpaceScreenHint />
        <AgentsFullScreen />
        <PresenceChip />
        <VoiceRuntime />
        <MicControls />
        <MeetingHud />
        <GameHud />
        <JoinPrompt />
        {DevPanel && (
          <Suspense fallback={null}>
            <DevPanel />
          </Suspense>
        )}
      </div>
      <IntroOverlay />
      <SetupAgain />
      <PerfRoot />
    </div>
  );
}
