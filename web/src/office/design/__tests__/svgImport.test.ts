import { describe, expect, it } from "vitest";
import { applyOps, emptyDoc, problems } from "../../../shared/design/ops";
import type { NodeInput, Paint } from "../../../shared/design/types";
import { arcToCubics, decompose, normalizePath, parseTransform, segsBounds, svgToLayers, withAssets, type SvgLayers } from "../svgImport";

const ASSET = "a".repeat(64) + ".png";

/** What Figma's "Copy as SVG" gives for a small frame. */
const FIGMA = `<svg width="393" height="200" viewBox="0 0 393 200" fill="none" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<g clip-path="url(#clip0_1_2)">
<rect width="393" height="200" fill="white"/>
<rect x="24" y="24" width="120" height="48" rx="12" fill="url(#paint0_linear_1_2)"/>
<circle cx="300" cy="48" r="24" fill="#2F6F73" fill-opacity="0.5" stroke="black" stroke-width="2"/>
<path d="M24 120 L 200 120" stroke="#17151F" stroke-width="2"/>
<text fill="#17151F" xml:space="preserve" style="white-space: pre" font-family="Inter" font-size="16" font-weight="600" letter-spacing="0em"><tspan x="24" y="160.5">Hello</tspan><tspan x="24" y="180.5">world &amp; more</tspan></text>
<g transform="translate(200 100) rotate(45)"><rect width="20" height="10" fill="red"/></g>
<rect x="250" y="120" width="40" height="40" fill="url(#pattern0)"/>
<g filter="url(#filter0_d)"><rect x="320" y="120" width="40" height="40" rx="8" fill="#ffffff"/></g>
</g>
<defs>
<filter id="filter0_d" x="316" y="120" width="48" height="48" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
<feFlood flood-opacity="0" result="BackgroundImageFix"/>
<feColorMatrix in="SourceAlpha" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="hardAlpha"/>
<feOffset dy="4"/>
<feGaussianBlur stdDeviation="2"/>
<feComposite in2="hardAlpha" operator="out"/>
<feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"/>
<feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow"/>
<feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow" result="shape"/>
</filter>
<linearGradient id="paint0_linear_1_2" x1="24" y1="24" x2="144" y2="24" gradientUnits="userSpaceOnUse"><stop stop-color="#3355FF"/><stop offset="1" stop-color="white"/></linearGradient>
<clipPath id="clip0_1_2"><rect width="393" height="200" fill="white"/></clipPath>
<pattern id="pattern0" patternContentUnits="objectBoundingBox" width="1" height="1"><use xlink:href="#image0" transform="scale(0.01)"/></pattern>
<image id="image0" width="100" height="100" xlink:href="data:image/png;base64,iVBORw0KGgo="/>
</defs>
</svg>`;

const ok = (r: ReturnType<typeof svgToLayers>): SvgLayers => {
  if ("fail" in r) throw new Error(r.fail);
  return r;
};

describe("SVG import", () => {
  it("turns a Figma frame into editable layers", () => {
    const r = ok(svgToLayers(FIGMA, "Card"));
    const f = r.node;
    expect(f).toMatchObject({ type: "frame", w: 393, h: 200, clip: true, name: "Card" });
    expect((f.fills as Paint[])[0]).toMatchObject({ type: "solid", color: "#ffffff" });
    const kids = f.children!;
    expect(kids.map((k) => k.type)).toEqual(["rect", "ellipse", "vector", "text", "rect", "rect", "frame"]);
    const [rect, circle, , text, turned, pictured, shadowed] = kids;
    expect(rect).toMatchObject({ x: 24, y: 24, w: 120, h: 48, radius: 12 });
    expect((rect.fills as Paint[])[0]).toMatchObject({ type: "linear", angle: 90 });
    expect(circle).toMatchObject({ x: 276, y: 24, w: 48, h: 48, stroke: { color: "#000000", width: 2, align: "center" } });
    expect((circle.fills as Paint[])[0]).toMatchObject({ color: "#2f6f73", opacity: 0.5 });
    expect(text).toMatchObject({ text: "Hello\nworld & more", font: "SF Pro", size: 16, weight: 600, lineHeight: 20, x: 24 });
    expect(turned).toMatchObject({ rotation: 45, w: 20, h: 10 });
    expect((pictured.fills as Paint[])[0]).toMatchObject({ type: "image", asset: "$img:i1" });
    expect(r.images).toHaveLength(1);
    expect(shadowed.effects).toEqual([{ type: "drop-shadow", x: 0, y: 4, blur: 4, spread: 0, color: "#00000040", visible: true }]);
    // The layers go into a file as they are.
    const node = withAssets(f, { i1: ASSET })!;
    const doc = applyOps(emptyDoc(), [{ op: "create", parent: "page-1", node }]).doc;
    expect(problems(doc)).toEqual([]);
    expect(Object.keys(doc.nodes)).toHaveLength(8);
  });

  it("flattens transforms into boxes and path data", () => {
    const r = ok(svgToLayers(`<svg width="100" height="100"><g transform="scale(2)"><rect x="1" y="1" width="10" height="5" fill="#000"/><path d="M0 0h10v10z" transform="translate(5 5)"/></g><ellipse cx="50" cy="50" rx="10" ry="5" transform="matrix(1 0 0.5 1 0 0)"/></svg>`));
    const [group, skewed] = r.node.children!;
    expect(group.type).toBe("group");
    const [rect, path] = group.children!;
    expect(rect).toMatchObject({ type: "rect", x: 2, y: 2, w: 20, h: 10 });
    expect(path).toMatchObject({ type: "vector", x: 10, y: 10, w: 20, h: 20 });
    // A skewed ellipse becomes a vector shaped like it.
    expect(skewed.type).toBe("vector");
  });

  it("makes a nested svg a clipping frame and keeps a lone icon as one vector", () => {
    const r = ok(svgToLayers(`<svg width="200" height="100"><svg x="10" y="20" width="50" height="50" viewBox="0 0 10 10"><rect width="10" height="10" fill="#123456"/></svg><text x="100" y="50" font-size="10">Hi</text></svg>`));
    const frame = r.node.children![0];
    expect(frame).toMatchObject({ type: "frame", x: 10, y: 20, w: 50, h: 50, clip: true });
    expect((frame.fills as Paint[])[0]).toMatchObject({ color: "#123456" });
    const icon = ok(svgToLayers(`<svg viewBox="0 0 24 24" width="24" height="24"><path d="M0 0h24v24H0z" fill="#000"/></svg>`));
    expect(icon.node.type).toBe("vector");
  });

  it("refuses CSS-styled SVG and reads unsupported parts as notes", () => {
    expect(svgToLayers(`<svg width="10" height="10"><style>.a{fill:red}</style><rect class="a" width="10" height="10"/></svg>`)).toEqual({ fail: "it styles its shapes with CSS" });
    expect(svgToLayers(`<svg width="10" height="10"></svg>`)).toEqual({ fail: "nothing in it could become a layer" });
    expect("fail" in svgToLayers("not svg")).toBe(true);
    const r = ok(svgToLayers(`<svg width="10" height="10"><rect width="5" height="5" mask="url(#m)"/><image href="https://example.com/a.png" width="4" height="4"/><rect x="5" width="5" height="5"/></svg>`));
    expect(r.warnings.join(" ")).toMatch(/mask/);
    expect(r.warnings.join(" ")).toMatch(/outside/);
  });

  it("reads transforms, arcs and curve bounds", () => {
    const m = parseTransform("translate(10 20) rotate(90) scale(2 -1)");
    const d = decompose(m);
    expect(d.rotation).toBeCloseTo(90);
    expect(d.sx).toBeCloseTo(2);
    expect(d.sy).toBeCloseTo(-1);
    const circle = normalizePath("M0 10A10 10 0 1 0 20 10A10 10 0 1 0 0 10Z")!;
    const b = segsBounds(circle)!;
    expect(b.x).toBeCloseTo(0, 3);
    expect(b.w).toBeCloseTo(20, 3);
    expect(b.h).toBeCloseTo(20, 2);
    expect(arcToCubics(0, 0, 5, 5, 0, false, true, 10, 0)).toHaveLength(2);
    const curve = segsBounds(normalizePath("M0 0C0 10 10 10 10 0")!)!;
    expect(curve.h).toBeCloseTo(7.5);
    const rel = normalizePath("m1 1 2 0 0 2h-2z")!;
    expect(rel.map((s) => s.c).join("")).toBe("MLLLZ");
  });

  it("keeps pictures as assets to upload, dropping ones that fail", () => {
    const r = ok(svgToLayers(`<svg width="50" height="50"><image href="data:image/png;base64,AAAA" x="5" y="5" width="20" height="10" preserveAspectRatio="none"/><rect width="5" height="5"/></svg>`));
    const img = r.node.children![0] as NodeInput;
    expect(img).toMatchObject({ type: "image", x: 5, y: 5, w: 20, h: 10, fit: "fill", asset: "$img:i1" });
    expect(withAssets(r.node, {})!.children).toHaveLength(1);
  });
});
