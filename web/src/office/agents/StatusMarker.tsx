// The small marker over an agent's head that shows its state. Drawn in code: a sprite with a
// canvas texture per marker kind (three dots, an exclamation mark, a question mark, a dash).
// One texture per kind is shared by every agent.

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { CanvasTexture, type Object3D, type Sprite, SRGBColorSpace } from "three";
import { brand } from "../../shared/brand";
import type { MarkerKind } from "./stateBody";

const SIZE = 96;
/** Height of the marker above the character's feet: just over the name tag. */
const MARKER_Y = 2.52;

type Look = { fill: string; ink: string; draw(c: CanvasRenderingContext2D): void };

const glyph = (text: string) => (c: CanvasRenderingContext2D) => {
  c.font = `900 ${SIZE * 0.62}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(text, SIZE / 2, SIZE / 2 + SIZE * 0.03);
};

const LOOKS: Record<Exclude<MarkerKind, "none">, Look> = {
  dots: {
    fill: brand.blue,
    ink: brand.white,
    draw(c) {
      for (const x of [-1, 0, 1]) {
        c.beginPath();
        c.arc(SIZE / 2 + x * SIZE * 0.19, SIZE / 2, SIZE * 0.07, 0, Math.PI * 2);
        c.fill();
      }
    },
  },
  alert: { fill: brand.yellow, ink: "#1a1622", draw: glyph("!") },
  question: { fill: brand.purple, ink: brand.white, draw: glyph("?") },
  dash: {
    fill: "#8a8794",
    ink: brand.white,
    draw(c) {
      c.fillRect(SIZE * 0.3, SIZE / 2 - SIZE * 0.05, SIZE * 0.4, SIZE * 0.1);
    },
  },
};

const textures = new Map<string, CanvasTexture>();

function markerTexture(kind: Exclude<MarkerKind, "none">): CanvasTexture {
  let t = textures.get(kind);
  if (!t) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const c = canvas.getContext("2d")!;
    const look = LOOKS[kind];
    c.beginPath();
    c.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 5, 0, Math.PI * 2);
    c.fillStyle = look.fill;
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = "rgba(255,255,255,0.9)";
    c.stroke();
    c.fillStyle = look.ink;
    look.draw(c);
    t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    textures.set(kind, t);
  }
  return t;
}

/**
 * The marker for `kind`, floating over `anchor` (the character's group). A marker that asks for
 * the user (`alert`) bobs; the others sit still.
 */
export function StatusMarker({ kind, anchor }: { kind: MarkerKind; anchor: { current: Object3D | null } }) {
  const sprite = useRef<Sprite>(null);
  const texture = useMemo(() => (kind === "none" ? null : markerTexture(kind)), [kind]);
  useFrame(({ clock }) => {
    const s = sprite.current;
    const a = anchor.current;
    if (!s || !a) return;
    const bob = kind === "alert" ? Math.abs(Math.sin(clock.elapsedTime * 3.2)) * 0.09 : 0;
    s.position.set(a.position.x, a.position.y + MARKER_Y + bob, a.position.z);
  });
  if (!texture) return null;
  return (
    <sprite ref={sprite} scale={0.3} renderOrder={5}>
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}
