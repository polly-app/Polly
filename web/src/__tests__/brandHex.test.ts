// Brand colors live in brand.ts, base.css and Brand.swift only. Everything else uses the tokens.
// White and the notch black are brand tokens but also plain neutrals, so they are not policed.
import { describe, expect, it } from "vitest";
import { brand } from "../shared/brand";

const sources = {
  ...import.meta.glob<string>("/src/**/*.{ts,tsx,css,html}", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>("/scripts/**/*.{ts,js,mjs,json}", { query: "?raw", import: "default", eager: true }),
};
const ALLOWED = new Set(["/src/shared/brand.ts", "/src/shared/base.css"]);

describe("brand tokens", () => {
  it("no brand hex outside brand.ts and base.css", () => {
    const hexes = Object.entries(brand)
      .filter(([name]) => name !== "white" && name !== "notch")
      .map(([, hex]) => hex.toLowerCase().replace("#", ""));
    const pattern = new RegExp(`#(${hexes.join("|")})\\b`, "i");
    const offenders: string[] = [];
    for (const [path, text] of Object.entries(sources)) {
      if (ALLOWED.has(path) || path.includes("/__tests__/")) continue;
      text.split("\n").forEach((line, i) => {
        if (pattern.test(line)) offenders.push(`${path}:${i + 1}`);
      });
    }
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });
});
