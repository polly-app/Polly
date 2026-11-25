// Paints laid-out HTML into a 2D canvas, roughly: boxes with their colours, corners, borders,
// outlines, outer shadows and pictures, gradients from their colours, clipping, opacity, and text
// word by word where it is large enough to read (smaller text as soft bars, the way design tools
// draw text too small to read). SVG (icons, lines, vectors) is left out. Used for a wall screen's
// texture, which is seen only from far away, so the HTML that takes over up close is only sharper.
//
// Reads layout and computed styles only (no cloning, no foreignObject, so the canvas is never
// tainted and stays usable as a WebGL texture). Pictures come from `picture`, which answers null
// until one has loaded.

export type PictureOf = (url: string) => CanvasImageSource | null;

const TRANSPARENT = /^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/;
const COLOR = /(rgba?\([^)]*\)|#[0-9a-f]{3,8}\b)/gi;

/** Text drawn smaller than this (canvas px) is drawn as bars. */
const READABLE_PX = 7;

type Rect = { left: number; top: number; width: number; height: number };

/** Corner radii on the page (lengths are the element's own, so scaled; percentages of its box). */
function radii(cs: CSSStyleDeclaration, r: Rect, scale: number): [number, number, number, number] {
  const one = (v: string) => {
    const n = parseFloat(v) || 0;
    return v.endsWith("%") ? (Math.min(r.width, r.height) * n) / 100 : n * scale;
  };
  return [one(cs.borderTopLeftRadius), one(cs.borderTopRightRadius), one(cs.borderBottomRightRadius), one(cs.borderBottomLeftRadius)];
}

function boxPath(ctx: CanvasRenderingContext2D, r: Rect, rad: [number, number, number, number], inset = 0) {
  ctx.beginPath();
  const w = Math.max(0, r.width - inset * 2);
  const h = Math.max(0, r.height - inset * 2);
  const cap = Math.min(w, h) / 2;
  const rr = rad.map((v) => Math.max(0, Math.min(cap, v - inset))) as [number, number, number, number];
  if (rr.some((v) => v > 0)) ctx.roundRect(r.left + inset, r.top + inset, w, h, rr);
  else ctx.rect(r.left + inset, r.top + inset, w, h);
}

/** The outermost outer shadow of a computed `box-shadow` ("rgba(…) 0px 8px 28px 0px, …"). */
function outerShadow(v: string): { color: string; x: number; y: number; blur: number } | null {
  if (!v || v === "none") return null;
  const parts = v.split(/,(?![^(]*\))/).filter((p) => !p.includes("inset"));
  const last = parts[parts.length - 1];
  if (!last) return null;
  const color = last.match(COLOR)?.[0];
  const nums = last.replace(COLOR, "").trim().split(/\s+/).map(parseFloat);
  if (!color || nums.length < 3) return null;
  return { color, x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0 };
}

/** How much an element is scaled on screen (a CSS transform on it or a parent). */
function scaleOf(el: Element, r: Rect): number {
  const w = (el as HTMLElement).offsetWidth;
  return w > 0 ? r.width / w : 1;
}

function drawPicture(ctx: CanvasRenderingContext2D, pic: CanvasImageSource, r: Rect, size: string) {
  const iw = (pic as HTMLImageElement).naturalWidth || r.width;
  const ih = (pic as HTMLImageElement).naturalHeight || r.height;
  if (!iw || !ih) return;
  if (size === "100% 100%") {
    ctx.drawImage(pic, r.left, r.top, r.width, r.height);
    return;
  }
  const s = size === "contain" ? Math.min(r.width / iw, r.height / ih) : Math.max(r.width / iw, r.height / ih);
  ctx.drawImage(pic, r.left + (r.width - iw * s) / 2, r.top + (r.height - ih * s) / 2, iw * s, ih * s);
}

const usable = (url: string) => !!url && !url.startsWith("data:image/svg") && !url.startsWith("data:image/gif");

function backgroundImage(ctx: CanvasRenderingContext2D, el: Element, cs: CSSStyleDeclaration, r: Rect, picture: PictureOf) {
  const bg = cs.backgroundImage;
  if (!bg || bg === "none") return;
  const dots = (el as HTMLElement).dataset?.dots;
  if (dots) {
    // The canvas's dot grid: spacing, then the offset.
    const [g, ox, oy] = dots.split(" ").map(Number);
    if (!(g > 2)) return;
    ctx.fillStyle = "rgba(23, 21, 31, 0.13)";
    for (let x = r.left + (((ox % g) + g) % g) + g / 2 - g; x < r.left + r.width; x += g)
      for (let y = r.top + (((oy % g) + g) % g) + g / 2 - g; y < r.top + r.height; y += g) ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
    return;
  }
  const url = /url\("?([^")]+)"?\)/.exec(bg)?.[1];
  if (url) {
    if (!usable(url)) return;
    const pic = picture(url);
    if (pic) drawPicture(ctx, pic, r, cs.backgroundSize);
    return;
  }
  if (bg.includes("gradient")) {
    const colors = bg.match(COLOR) ?? [];
    if (!colors.length) return;
    const deg = parseFloat(/(-?[\d.]+)deg/.exec(bg)?.[1] ?? "180");
    const a = ((deg - 90) * Math.PI) / 180;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const half = (Math.abs(r.width * Math.cos(a)) + Math.abs(r.height * Math.sin(a))) / 2;
    const grad = bg.startsWith("radial")
      ? ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(r.width, r.height) / 2)
      : ctx.createLinearGradient(cx - Math.cos(a) * half, cy - Math.sin(a) * half, cx + Math.cos(a) * half, cy + Math.sin(a) * half);
    colors.forEach((c, i) => grad.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, c));
    ctx.fillStyle = grad;
    ctx.fill();
  }
}

function drawText(ctx: CanvasRenderingContext2D, t: Text, cs: CSSStyleDeclaration, scale: number, range: Range) {
  const text = t.data;
  if (!text.trim()) return;
  ctx.fillStyle = cs.color;
  const size = (parseFloat(cs.fontSize) || 12) * scale;
  range.selectNodeContents(t);
  if (size < READABLE_PX) {
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * 0.45;
    for (const l of range.getClientRects()) if (l.width > 0.5) ctx.fillRect(l.left, l.top + l.height * 0.3, l.width, Math.max(0.6, l.height * 0.38));
    ctx.globalAlpha = was;
    return;
  }
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${size}px ${cs.fontFamily}`;
  ctx.textBaseline = "middle";
  const upper = cs.textTransform === "uppercase";
  const word = /\S+/g;
  for (let m = word.exec(text); m; m = word.exec(text)) {
    range.setStart(t, m.index);
    range.setEnd(t, m.index + m[0].length);
    const box = range.getClientRects()[0];
    if (!box || box.width <= 0) continue;
    // Squeezed into the word's own width: letter spacing and kerning stay as the page set them.
    ctx.fillText(upper ? m[0].toUpperCase() : m[0], box.left, box.top + box.height / 2 + size * 0.04, box.width + 0.5);
  }
}

/** Paints `root`'s content into the whole of `ctx`'s canvas (the root's box fills it). */
export function paintDom(ctx: CanvasRenderingContext2D, root: HTMLElement, picture: PictureOf): void {
  const base = root.getBoundingClientRect();
  if (!base.width || !base.height) return;
  const range = document.createRange();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.scale(ctx.canvas.width / base.width, ctx.canvas.height / base.height);
  ctx.translate(-base.left, -base.top);

  const walk = (el: Element, alpha: number) => {
    if (el instanceof SVGElement) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const a = alpha * (parseFloat(cs.opacity) || 0);
    if (a < 0.01) return;
    const r = el.getBoundingClientRect();
    const scale = scaleOf(el, r);
    const rad = radii(cs, r, scale);
    ctx.globalAlpha = a;
    const fill = !TRANSPARENT.test(cs.backgroundColor) ? cs.backgroundColor : null;
    const shadow = outerShadow(cs.boxShadow);
    if (r.width > 0 && r.height > 0) {
      if (fill || shadow || cs.backgroundImage !== "none") boxPath(ctx, r, rad);
      if (shadow && (fill || !el.firstElementChild)) {
        ctx.save();
        ctx.shadowColor = shadow.color;
        ctx.shadowBlur = shadow.blur * scale;
        ctx.shadowOffsetX = shadow.x * scale;
        ctx.shadowOffsetY = shadow.y * scale;
        ctx.fillStyle = fill ?? "#ffffff";
        ctx.fill();
        ctx.restore();
      } else if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (cs.backgroundImage !== "none") {
        ctx.save();
        ctx.clip();
        backgroundImage(ctx, el, cs, r, picture);
        ctx.restore();
      }
      if (el instanceof HTMLImageElement && usable(el.currentSrc || el.src)) {
        const pic = picture(el.currentSrc || el.src);
        if (pic) drawPicture(ctx, pic, r, cs.objectFit === "contain" ? "contain" : "cover");
      }
      const bw = (parseFloat(cs.borderTopWidth) || 0) * scale;
      if (bw > 0 && cs.borderTopStyle !== "none" && !TRANSPARENT.test(cs.borderTopColor)) {
        boxPath(ctx, r, rad, bw / 2);
        ctx.strokeStyle = cs.borderTopColor;
        ctx.lineWidth = bw;
        ctx.stroke();
      }
    }
    const clip = cs.overflowX !== "visible" || cs.overflowY !== "visible";
    if (clip) {
      ctx.save();
      boxPath(ctx, r, rad);
      ctx.clip();
    }
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        ctx.globalAlpha = a;
        drawText(ctx, child as Text, cs, scale, range);
      } else if (child.nodeType === Node.ELEMENT_NODE) walk(child as Element, a);
    }
    if (clip) ctx.restore();
    // An outline (how the design layers draw their strokes), over the content as CSS paints it.
    const ow = (parseFloat(cs.outlineWidth) || 0) * scale;
    if (ow > 0 && cs.outlineStyle !== "none" && !TRANSPARENT.test(cs.outlineColor) && r.width > 0) {
      ctx.globalAlpha = a;
      boxPath(ctx, r, rad, -((parseFloat(cs.outlineOffset) || 0) * scale + ow / 2));
      ctx.strokeStyle = cs.outlineColor;
      ctx.lineWidth = ow;
      ctx.stroke();
    }
  };
  for (const child of root.children) walk(child, 1);
  ctx.restore();
}
