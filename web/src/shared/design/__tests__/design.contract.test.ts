import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyOps, childrenOf, color, emptyDoc, inverseOps, normalAngle, OpError, problems, same } from "../ops";
import { presetsJson } from "../presets";
import { fmt, lineSvg, nodeCss, rgba, styleAttr, vectorSvg } from "../style";
import type { DesignDoc, DesignNode, LineNode, Op, VectorNode } from "../types";
import { caseAssetUrl, OPS_CASES, styleDoc } from "./cases";

// Read through Vite (no Node types in this project); written through Node only when updating.
const SAVED = import.meta.glob<string>("../fixtures/*.json", { query: "?raw", import: "default", eager: true });
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const UPDATE = env.UPDATE_DESIGN_FIXTURES === "1";
const written: Record<string, string> = {};

/** Ids n1, n2, ... so results are the same on every run and on the backend. */
const seq = () => {
  let n = 0;
  return () => `n${++n}`;
};

function run(doc: DesignDoc, ops: Op[]) {
  try {
    const r = applyOps(doc, ops, seq());
    return { doc: r.doc, ids: r.ids };
  } catch (e) {
    if (e instanceof OpError) return { refused: true, reason: e.message };
    throw e;
  }
}

async function fixture<T>(name: string, value: T): Promise<T> {
  const text = JSON.stringify(value, null, 2) + "\n";
  if (UPDATE) {
    const fs = (await import(/* @vite-ignore */ ["node", "fs"].join(":"))) as { writeFileSync(path: string, data: string): void };
    fs.writeFileSync(new URL(`../fixtures/${name}`, import.meta.url).pathname, text);
    written[name] = text;
  }
  const saved = written[name] ?? SAVED[`../fixtures/${name}`];
  if (saved === undefined) throw new Error(`fixtures/${name} is missing: run with UPDATE_DESIGN_FIXTURES=1`);
  return JSON.parse(saved) as T;
}

describe("design fixtures", () => {
  it("ops.json matches the cases", async () => {
    const cases = OPS_CASES.map((c) => {
      const result = run(c.doc, c.ops);
      return { name: c.name, doc: c.doc, ops: c.ops, result: "refused" in result ? { refused: true } : result };
    });
    expect(await fixture("ops.json", cases)).toEqual(JSON.parse(JSON.stringify(cases)));
  });

  it("style.json matches the cases", async () => {
    const doc = styleDoc();
    const css: Record<string, Record<string, string>> = {};
    const svg: Record<string, string> = {};
    for (const node of Object.values(doc.nodes)) {
      css[node.id] = nodeCss(node, doc.nodes[node.parent], caseAssetUrl);
      if (node.type === "line") svg[node.id] = lineSvg(node);
      if (node.type === "vector") svg[node.id] = vectorSvg(node);
    }
    const value = { assetUrl: "assets/<asset>", doc, css, svg };
    expect(await fixture("style.json", value)).toEqual(JSON.parse(JSON.stringify(value)));
  });

  it("presets.json matches presets.ts", async () => {
    const value = presetsJson();
    expect(await fixture("presets.json", value)).toEqual(JSON.parse(JSON.stringify(value)));
  });

  it("every refused case is refused for a reason and every applied one is sound", () => {
    for (const c of OPS_CASES) {
      const r = run(c.doc, c.ops);
      if ("refused" in r) expect(r.reason?.length).toBeGreaterThan(5);
      else expect(problems(r.doc)).toEqual([]);
    }
  });
});

describe("ops", () => {
  it("never changes its input", () => {
    for (const c of OPS_CASES) {
      const before = JSON.stringify(c.doc);
      run(c.doc, c.ops);
      expect(JSON.stringify(c.doc)).toBe(before);
    }
  });

  it("keeps untouched nodes by reference", () => {
    const c = OPS_CASES.find((x) => x.name === "values are normalised")!;
    const r = applyOps(c.doc, c.ops, seq());
    expect(r.doc.nodes.f).toBe(c.doc.nodes.f);
    expect(r.doc.nodes.r).not.toBe(c.doc.nodes.r);
  });

  it("names temporary ids in the answer", () => {
    const c = OPS_CASES[1];
    const r = applyOps(c.doc, c.ops, seq());
    expect(r.ids).toEqual({ $screen: "n1", $title: "n2" });
    expect(r.doc.nodes.n2.parent).toBe("n1");
  });

  it("refuses with the op's number", () => {
    const r = run(OPS_CASES.find((x) => x.name === "a batch is all or nothing")!.doc, [{ op: "update", id: "r", set: { x: 1 } }, { op: "delete", id: "nope" }]);
    expect(r).toMatchObject({ refused: true });
    expect((r as { reason: string }).reason).toMatch(/^op 1 \(delete\)/);
  });

  it("normalises colours and angles", () => {
    expect(color("#ABC")).toBe("#aabbcc");
    expect(color("#112233FF")).toBe("#112233");
    expect(color("#11223380")).toBe("#11223380");
    expect(() => color("red")).toThrow(OpError);
    expect(normalAngle(270)).toBe(-90);
    expect(normalAngle(-180)).toBe(180);
    expect(normalAngle(540)).toBe(180);
    expect(Object.is(normalAngle(-360), 0)).toBe(true);
  });
});

describe("inverse", () => {
  it("takes every applied case back to where it started", () => {
    for (const c of OPS_CASES) {
      const r = run(c.doc, c.ops);
      if ("refused" in r) continue;
      const back = applyOps(r.doc, inverseOps(c.doc, r.doc), seq());
      expect(same(normal(back.doc), normal(c.doc)), c.name).toBe(true);
    }
  });

  it("undoes a move that nests a parent inside its old child", () => {
    const d = applyOps(emptyDoc(), [
      { op: "create", parent: "page-1", node: { id: "a", type: "frame", children: [{ id: "b", type: "frame" }] } },
    ]).doc;
    const after = applyOps(d, [
      { op: "move", id: "b", parent: "page-1" },
      { op: "move", id: "a", parent: "b" },
    ]).doc;
    const back = applyOps(after, inverseOps(d, after)).doc;
    expect(same(normal(back), normal(d))).toBe(true);
  });
});

describe("style", () => {
  it("formats numbers the same way as the backend", () => {
    expect(fmt(1.005)).toBe("1"); // 1.005 * 100 is 100.4999... in binary on both sides
    expect(fmt(-2.5)).toBe("-2.5");
    expect(fmt(-0.001)).toBe("0");
    expect(fmt(12)).toBe("12");
    expect(rgba("#00000080")).toBe("rgba(0, 0, 0, 0.502)");
    expect(rgba("#ff0000", 0.5)).toBe("rgba(255, 0, 0, 0.5)");
  });

  it("writes an inline style in sorted order", () => {
    expect(styleAttr({ top: "0", left: "1px" })).toBe("left: 1px; top: 0");
  });

  it("places auto-layout children in the flow and others by x and y", () => {
    const d = styleDoc();
    const css = (id: string) => nodeCss(d.nodes[id], d.nodes[d.nodes[id].parent], caseAssetUrl);
    expect(css("row").position).toBe("relative");
    expect(css("badge").position).toBe("absolute");
    expect(css("row").flex).toBeUndefined();
    expect(css("row")["align-self"]).toBe("stretch");
    expect(css("label").flex).toBe("1 1 0px");
    expect(css("r").left).toBe("16px");
    expect(css("hidden").display).toBe("none");
  });

  it("draws lines and vectors as SVG", () => {
    const d = styleDoc();
    expect(lineSvg(d.nodes.divider as LineNode)).toContain("stroke-dasharray");
    expect(vectorSvg(d.nodes.icon as VectorNode)).toContain('stroke="#6c6979"');
  });
});

describe("properties", () => {
  const ids = ["f", "r", "g", "g1", "g2"];
  const parents = ["page-1", "f", "g"];
  const anOp: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ op: fc.constant("create" as const), parent: fc.constantFrom(...parents), node: fc.record({ type: fc.constantFrom("rect" as const, "frame" as const, "group" as const, "text" as const), x: fc.integer({ min: -50, max: 50 }) }) }),
    fc.record({ op: fc.constant("update" as const), id: fc.constantFrom(...ids), set: fc.record({ x: fc.integer({ min: -100, max: 100 }), y: fc.integer({ min: -100, max: 100 }) }) }),
    fc.record({ op: fc.constant("delete" as const), id: fc.constantFrom(...ids) }),
    fc.record({ op: fc.constant("move" as const), id: fc.constantFrom(...ids), parent: fc.constantFrom(...parents), index: fc.integer({ min: 0, max: 3 }) }),
  ) as fc.Arbitrary<Op>;

  it("random batches leave a sound document, and undo takes them back", () => {
    const start = OPS_CASES.find((x) => x.name === "move into a frame at an index")!.doc;
    fc.assert(
      fc.property(fc.array(anOp, { minLength: 1, maxLength: 8 }), (ops) => {
        const r = run(start, ops);
        if ("refused" in r) return;
        expect(problems(r.doc)).toEqual([]);
        const back = applyOps(r.doc, inverseOps(start, r.doc), seq());
        expect(problems(back.doc)).toEqual([]);
        expect(same(normal(back.doc), normal(start))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

/** A document with refit noise rounded away, for comparing. */
function normal(doc: DesignDoc): DesignDoc {
  const nodes: Record<string, DesignNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) nodes[id] = { ...n, x: Math.round(n.x * 1e4) / 1e4, y: Math.round(n.y * 1e4) / 1e4, w: Math.round(n.w * 1e4) / 1e4, h: Math.round(n.h * 1e4) / 1e4 };
  for (const p of doc.pages) childrenOf(doc, p.id);
  return { ...doc, nodes };
}

describe("react style", () => {
  it("camel-cases keys", async () => {
    const { reactStyle } = await import("../style");
    expect(reactStyle({ "background-image": "x", "-webkit-backdrop-filter": "y", top: "0" })).toEqual({ backgroundImage: "x", WebkitBackdropFilter: "y", top: "0" });
  });
});
