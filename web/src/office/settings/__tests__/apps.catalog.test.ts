// Every app Polly offers (the backend's catalog, exported to catalog.json) has its words in
// Settings and a mark: a logo, or a letter tile in its brand colour.

import { describe, expect, it } from "vitest";
import { BRAND } from "../../apps/appIcons";
import catalog from "../../marketplace/catalog.json";
import { APP_INFO, APP_NAMES, LOGOS } from "../connections";

const apps = catalog.apps as { slug: string; name: string }[];

describe("the apps in Settings", () => {
  it("lists every app in the catalog before the backend answers", () => {
    expect(APP_NAMES.map(([slug]) => slug)).toEqual(apps.map((a) => a.slug));
    expect(apps.length).toBe(50);
  });

  it("says what agents can do in each app, and asks before anything that sends, deletes or pays", () => {
    for (const { slug } of apps) {
      const info = APP_INFO[slug];
      expect(info, slug).toBeDefined();
      expect(info.blurb.length, slug).toBeGreaterThan(10);
      expect(info.can.length, slug).toBeGreaterThan(0);
      for (const a of info.can) {
        if (/\b(send|delete|share|post|publish|merge(?! requests)|refund|charge|cancel|reply)\b/i.test(a.text) && a.kind !== "ask") throw new Error(`${slug}: "${a.text}" should ask`);
      }
    }
  });

  it("has a mark for each app", () => {
    for (const { slug } of apps) expect(LOGOS[slug] ?? BRAND[slug], slug).toBeDefined();
  });
});
