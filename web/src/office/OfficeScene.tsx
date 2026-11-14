import { Html, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { brand } from "../shared/brand";
import { send } from "../shared/bridge";

// Placeholder agents until the backend serves real ones.
const AGENTS = [
  { id: "a1", name: "Researcher", harness: "kiro", color: brand.purple, position: [-3, 0, -1] },
  { id: "a2", name: "Engineer", harness: "claude-code", color: brand.blue, position: [0, 0, -1] },
  { id: "a3", name: "Designer", harness: "codex", color: brand.pink, position: [3, 0, -1] },
] as const;

function Desk({ position }: { position: readonly [number, number, number] }) {
  return (
    <mesh position={[position[0], 0.4, position[2] + 0.9]} castShadow receiveShadow>
      <boxGeometry args={[1.6, 0.08, 0.8]} />
      <meshStandardMaterial color="#c8b59a" />
    </mesh>
  );
}

function Agent({ agent }: { agent: (typeof AGENTS)[number] }) {
  return (
    <group>
      <mesh
        position={[agent.position[0], 0.6, agent.position[2]]}
        castShadow
        onClick={() => send({ type: "office.agentSelected", agentId: agent.id })}
      >
        <capsuleGeometry args={[0.3, 0.6, 8, 16]} />
        <meshStandardMaterial color={agent.color} />
      </mesh>
      <Html position={[agent.position[0], 1.6, agent.position[2]]} center>
        <div style={{ font: "12px -apple-system", padding: "2px 8px", borderRadius: 8, background: "rgba(0,0,0,.6)", color: "white", whiteSpace: "nowrap" }}>
          {agent.name} · {agent.harness}
        </div>
      </Html>
      <Desk position={agent.position} />
    </group>
  );
}

export function OfficeScene() {
  return (
    <Canvas shadows camera={{ position: [0, 5, 8], fov: 45 }}>
      <color attach="background" args={["#1d1f24"]} />
      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 8, 5]} intensity={1.2} castShadow />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#3a3d45" />
      </mesh>
      {AGENTS.map((a) => (
        <Agent key={a.id} agent={a} />
      ))}
      <OrbitControls maxPolarAngle={Math.PI / 2.2} />
    </Canvas>
  );
}
