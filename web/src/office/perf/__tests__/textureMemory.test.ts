import { describe, expect, it } from "vitest";
import { textureBytes } from "../textureMemory";

describe("textureBytes", () => {
  it("BC7 and ASTC 4x4 are one byte per texel", () => {
    expect(textureBytes(2048, 2048, "bc7", false)).toBe(4194304);
    expect(textureBytes(1024, 1024, "astc4x4", false)).toBe(1048576);
  });
  it("ETC2 RGB is half a byte per texel, ETC2 RGBA one", () => {
    expect(textureBytes(1024, 1024, "etc2-rgb", false)).toBe(524288);
    expect(textureBytes(1024, 1024, "etc2-rgba", false)).toBe(1048576);
  });
  it("RGBA8 is four bytes per texel", () => {
    expect(textureBytes(2048, 2048, "rgba8", false)).toBe(16777216);
  });
  it("a mip chain adds a third", () => {
    expect(textureBytes(2048, 2048, "rgba8", true)).toBe(Math.ceil((16777216 * 4) / 3));
    expect(textureBytes(1024, 1024, "bc7", true)).toBe(Math.ceil((1048576 * 4) / 3));
  });
  it("an empty image is zero bytes", () => {
    expect(textureBytes(0, 512, "rgba8", true)).toBe(0);
  });
});
