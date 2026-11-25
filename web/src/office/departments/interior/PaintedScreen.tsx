// One wall screen drawn from HTML: near enough to read, the markup itself (through ScreenHtml), sharp
// at the display's resolution; far away, a canvas texture painted from a hidden copy of the same
// markup (`paintDom`), so the hand-over is only a gain in sharpness. The texture is painted again
// only when what the screen shows changes (`sig`, a picture arriving), a moment after the change and
// not while the HTML is up; picking the screen only frames the last painting in the accent.
// Used by the UI Studio's Designs screen and the Media Studio's Video and Posters screens.

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { CanvasTexture, type Mesh, MeshBasicMaterial, SRGBColorSpace } from "three";
import { ScreenHtml } from "../../worldScreen/ScreenHtml";
import { paintDom } from "./domPaint";
import type { WallScreen } from "./screenLayout";

/** How long after a change the texture is painted, ms (changes in a burst paint once). */
const PAINT_DELAY_MS = 150;

type Props = {
  screen: WallScreen;
  /** The markup's own size in px (the texture's too). */
  px: { w: number; h: number };
  accent: string;
  targeted: boolean;
  onMesh(m: Mesh | null): void;
  /** The screen's markup; `targeted` frames it (the live HTML only). */
  body(targeted: boolean): ReactNode;
  /** What the markup shows: painted again only when one of these changes (compared by identity). */
  sig: readonly unknown[];
};

export function PaintedScreen({ screen, px, accent, targeted, onMesh, body, sig }: Props) {
  const gfx = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = px.w;
    canvas.height = px.h;
    const content = document.createElement("canvas");
    content.width = px.w;
    content.height = px.h;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return { canvas, content, texture, material: new MeshBasicMaterial({ map: texture, toneMapped: false }) };
  }, [px.w, px.h]);
  const [html, setHtml] = useState(false);
  const s = useRef({ html: false, dirty: true, targeted, timer: 0 as ReturnType<typeof setTimeout> | 0, inner: null as HTMLElement | null, root: null as Root | null, drawn: null as unknown[] | null, pictures: new Map<string, HTMLImageElement | null>() });
  s.current.html = html;
  s.current.targeted = targeted;

  /** The last painting onto the texture, framed in the accent when picked. */
  const compose = useRef<() => void>(() => undefined);
  compose.current = () => {
    const ctx = gfx.canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, px.w, px.h);
    ctx.drawImage(gfx.content, 0, 0);
    if (s.current.targeted) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 12;
      ctx.strokeRect(6, 6, px.w - 12, px.h - 12);
    }
    gfx.texture.needsUpdate = true;
  };

  const paint = useRef<() => void>(() => undefined);
  paint.current = () => {
    const st = s.current;
    st.timer = 0;
    if (st.html) {
      st.dirty = true;
      return;
    }
    const ctx = gfx.content.getContext("2d");
    if (!ctx || !st.inner) return;
    st.dirty = false;
    paintDom(ctx, st.inner, (url) => {
      const pic = st.pictures.get(url);
      if (pic) return pic.complete && pic.naturalWidth ? pic : null;
      if (pic === undefined) {
        const img = new Image();
        st.pictures.set(url, img);
        img.onload = () => schedule();
        img.onerror = () => st.pictures.set(url, null);
        img.src = url;
      }
      return null;
    });
    compose.current();
  };
  const schedule = () => {
    const st = s.current;
    if (st.timer) return;
    st.timer = setTimeout(() => paint.current(), PAINT_DELAY_MS);
  };

  // The hidden copy the texture is painted from: its own React root, off screen, laid out at the
  // screen's size. A fresh container per mount (React's development double run mounts twice).
  useLayoutEffect(() => {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = `position:fixed;left:-30000px;top:0;width:${px.w}px;height:${px.h}px;contain:strict;pointer-events:none;`;
    document.body.appendChild(host);
    const root = createRoot(host);
    const st = s.current;
    st.inner = host;
    st.root = root;
    st.drawn = null;
    void document.fonts?.ready.then(() => st.root === root && schedule());
    return () => {
      if (st.root === root) {
        st.root = null;
        st.inner = null;
      }
      clearTimeout(st.timer || undefined);
      st.timer = 0;
      host.remove();
      queueMicrotask(() => root.unmount());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [px.w, px.h]);
  // Drawn again only when what it shows changed; painted once React has put it on the page.
  useLayoutEffect(() => {
    const st = s.current;
    const next = [...sig, accent];
    if (!st.root || (st.drawn && next.length === st.drawn.length && next.every((v, i) => v === st.drawn![i]))) return;
    st.drawn = next;
    st.root.render(<Drawn onDrawn={schedule}>{body(false)}</Drawn>);
  });

  // The HTML handed back: bring the texture up to date at once.
  useEffect(() => {
    if (!html && s.current.dirty) paint.current();
  }, [html]);
  useEffect(() => compose.current(), [targeted, accent]);

  useEffect(
    () => () => {
      gfx.texture.dispose();
      gfx.material.dispose();
    },
    [gfx],
  );

  return (
    <group position={[screen.dx, screen.dy, 0]}>
      <mesh ref={onMesh} material={gfx.material}>
        <planeGeometry args={[screen.w, screen.h]} />
        <ScreenHtml width={screen.w} height={screen.h} px={px} maxZoom={2} onShown={setHtml}>
          {body(targeted)}
        </ScreenHtml>
      </mesh>
    </group>
  );
}

/** Tells its owner each time its content has been committed to the page. */
function Drawn({ onDrawn, children }: { onDrawn(): void; children: ReactNode }) {
  useEffect(() => onDrawn());
  return children;
}
