import { beforeAll, describe, expect, it, vi } from "vitest";
import { shareIdOf } from "../types";

let shareUi: typeof import("../shareUi").shareUi;
let hubUi: typeof import("../../hub/hubUi").hubUi;

beforeAll(async () => {
  // Inside Polly's app: the bridge puts `window.polly` up for the app to call.
  vi.stubGlobal("window", {});
  ({ shareUi } = await import("../shareUi"));
  ({ hubUi } = await import("../../hub/hubUi"));
});

const ID = "AbCdEfGhIjKlMnOpQrSt-_";

describe("share links", () => {
  it("finds the id in every form a link comes in", () => {
    expect(shareIdOf(`https://d2xls5n65cxffj.cloudfront.net/a/${ID}`)).toBe(ID);
    expect(shareIdOf(`https://d2xls5n65cxffj.cloudfront.net/a/${ID}/`)).toBe(ID);
    expect(shareIdOf(`  polly://agent/${ID} `)).toBe(ID);
    expect(shareIdOf(ID)).toBe(ID);
    expect(shareIdOf("https://d2xls5n65cxffj.cloudfront.net/a/short")).toBeNull();
    expect(shareIdOf("polly://agent/../../x")).toBeNull();
    expect(shareIdOf("")).toBeNull();
  });

  it("hands a link from the Mac app to the Marketplace once", () => {
    window.polly?.receive({ type: "share.open", link: `polly://agent/${ID}` });
    expect(shareUi.pending()).toBe(`polly://agent/${ID}`);
    expect(hubUi.get().open).toBe(true);
    expect(hubUi.get().tab).toBe("market");
    expect(shareUi.take()).toBe(`polly://agent/${ID}`);
    expect(shareUi.take()).toBeNull();
  });

  it("ignores anything that is not a share link", () => {
    window.polly?.receive({ type: "share.open", link: "https://example.com" });
    window.polly?.receive({ type: "share.open", link: 42 });
    expect(shareUi.pending()).toBeNull();
  });
});
