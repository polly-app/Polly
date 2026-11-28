import { describe, expect, it } from "vitest";
import swift from "../../../../../apps/macos/Polly/Features/Companion/CompanionSettings.swift?raw";
import appleCalendar from "../../../../../backend/src/polly_backend/companion/adapters/apple_calendar.py?raw";
import googleSheets from "../../../../../backend/src/polly_backend/companion/adapters/google_sheets.py?raw";
import excel from "../../../../../backend/src/polly_backend/companion/adapters/excel.py?raw";
import numbers from "../../../../../backend/src/polly_backend/companion/adapters/numbers.py?raw";
import slack from "../../../../../backend/src/polly_backend/companion/adapters/slack.py?raw";
import appleMail from "../../../../../backend/src/polly_backend/companion/adapters/apple_mail.py?raw";
import gmail from "../../../../../backend/src/polly_backend/companion/adapters/gmail.py?raw";
import googleCalendar from "../../../../../backend/src/polly_backend/companion/adapters/google_calendar.py?raw";
import models from "../../../../../backend/src/polly_backend/companion/models.py?raw";
import {
  acceptAndEnable,
  brainEffortChoices,
  brainModelChoices,
  addDeny,
  CONSENT_COPY,
  CONSENT_VERSION,
  type CompanionWire,
  companionApi,
  consentText,
  DEFAULT_DENY,
  HOTKEY2_CHOICES,
  needsConsent,
  PROACTIVE_APPS,
  removeDeny,
  setEnabled,
  setComputerUse,
  toggleProactive,
} from "../companion";

/** A stand-in for the backend's three companion routes, with the same rules (M1's service.py). */
function fakeBackend() {
  const fresh = (): CompanionWire => ({
    enabled: false,
    consentVersion: 0,
    consentCurrent: CONSENT_VERSION,
    handsFree: false,
    hotkey2: "",
    harness: "",
    brainModel: "",
    brainEffort: "",
    warmBrain: false,
    computerUse: false,
    browsers: false,
    proactiveApps: [],
    denyApps: [...DEFAULT_DENY],
  });
  const log: string[] = [];
  let s = fresh();
  const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    log.push(`${method} ${path} ${JSON.stringify(body ?? null)}`);
    if (method === "GET" && path === "/companion/settings") return structuredClone(s) as T;
    if (method === "PUT" && path === "/companion/settings") {
      const patch = body as Partial<CompanionWire>;
      if (patch.computerUse === true) throw new Error("computer-use-only-from-the-app");
      if (patch.enabled && s.consentVersion !== CONSENT_VERSION) throw new Error("consent-required");
      s = { ...s, ...patch };
      return structuredClone(s) as T;
    }
    if (method === "POST" && path === "/companion/consent") {
      s = { ...s, consentVersion: (body as { version: number }).version };
      return structuredClone(s) as T;
    }
    if (method === "DELETE" && path === "/companion/data") {
      s = fresh();
      return structuredClone(s) as T;
    }
    throw new Error(`no route ${method} ${path}`);
  };
  return { request, log, api: () => companionApi(request) };
}

describe("consent copy", () => {
  it("is pinned word for word", () => {
    expect(consentText()).toMatchSnapshot();
  });

  it("names the two model calls and the terms note, and claims no zero collection", () => {
    const text = consentText();
    expect(CONSENT_COPY.calls).toHaveLength(2);
    expect(text).toMatch(/Gemini Live/);
    expect(text).toMatch(/harness/);
    expect(text).toMatch(/agent's own provider/);
    expect(text).toMatch(/depend on your Google key and your harness's plan/);
    expect(text.toLowerCase()).not.toMatch(/zero data|no data/);
  });

  it("uses the backend's consent version", () => {
    expect(Number(/^CONSENT_VERSION = (\d+)/m.exec(models)?.[1])).toBe(CONSENT_VERSION);
  });

  it("says the same words in the Mac app", () => {
    const c = CONSENT_COPY;
    for (const line of [c.title, c.reads, c.when, c.leaves, ...c.calls, c.terms, c.never, c.off]) expect(swift).toContain(line);
  });

  it("lists the same default deny apps as the backend", () => {
    for (const id of DEFAULT_DENY) expect(models).toContain(`"${id}"`);
  });

  it("offers the second hotkeys the Mac app can read", () => {
    for (const { value } of HOTKEY2_CHOICES) {
      if (value) for (const part of value.split("+")) expect(swift).toContain(`"${part}"`);
    }
  });
});

describe("turning on", () => {
  it("changes nothing before consent: no write reaches the backend, the screen must show", async () => {
    const b = fakeBackend();
    const api = b.api();
    const s = await api.get();
    expect(s.enabled).toBe(false);
    expect(needsConsent(s)).toBe(true);
    const r = await setEnabled(api, s, true);
    expect(r.needsConsent).toBe(true);
    expect(r.settings.enabled).toBe(false);
    expect(b.log.filter((l) => l.startsWith("PUT") || l.startsWith("POST"))).toEqual([]);
  });

  it("accepting records the consent first, then turns on", async () => {
    const b = fakeBackend();
    const api = b.api();
    const on = await acceptAndEnable(api, await api.get());
    expect(on.enabled).toBe(true);
    expect(on.consentVersion).toBe(CONSENT_VERSION);
    const writes = b.log.filter((l) => !l.startsWith("GET"));
    expect(writes[0]).toMatch(/^POST \/companion\/consent/);
    expect(writes[1]).toMatch(/^PUT \/companion\/settings .*"enabled":true/);
  });

  it("turns on directly once consent is current, and off at any time", async () => {
    const b = fakeBackend();
    const api = b.api();
    await acceptAndEnable(api, await api.get());
    const off = await setEnabled(api, await api.get(), false);
    expect(off.settings.enabled).toBe(false);
    const again = await setEnabled(api, await api.get(), true);
    expect(again.needsConsent).toBe(false);
    expect(again.settings.enabled).toBe(true);
  });

  it("asks again when the consent text changes", async () => {
    const b = fakeBackend();
    const api = b.api();
    const s = await acceptAndEnable(api, await api.get());
    expect(needsConsent({ ...s, consentCurrent: CONSENT_VERSION + 1 })).toBe(true);
  });
});

describe("the deny list", () => {
  it("adds and removes, keeps a name once, and survives a reload", async () => {
    const b = fakeBackend();
    const api = b.api();
    let s = await api.get();
    s = await api.patch({ denyApps: addDeny(s.denyApps, "  com.apple.Notes ") });
    expect(s.denyApps).toContain("com.apple.Notes");
    expect(addDeny(s.denyApps, "COM.APPLE.NOTES")).toEqual(s.denyApps);
    expect(addDeny(s.denyApps, "   ")).toEqual(s.denyApps);

    // A reload: a new client over the same backend.
    const reloaded = await b.api().get();
    expect(reloaded.denyApps).toContain("com.apple.Notes");

    s = await api.patch({ denyApps: removeDeny(reloaded.denyApps, "com.apple.Notes") });
    expect(s.denyApps).toEqual(DEFAULT_DENY);
    expect((await b.api().get()).denyApps).toEqual(DEFAULT_DENY);
  });
});

describe("Delete my companion data", () => {
  it("calls the delete route and leaves it off with consent gone", async () => {
    const b = fakeBackend();
    const api = b.api();
    await acceptAndEnable(api, await api.get());
    const gone = await api.deleteData();
    expect(b.log.some((l) => l.startsWith("DELETE /companion/data"))).toBe(true);
    expect(gone.enabled).toBe(false);
    expect(needsConsent(gone)).toBe(true);
  });
});



describe("suggestions switches (M12)", () => {
  const sources: Record<string, string> = { gmail, apple_mail: appleMail, google_calendar: googleCalendar, apple_calendar: appleCalendar, google_sheets: googleSheets, excel, numbers, slack };

  it("lists the same apps, with the same plain lines, as the backend adapters", () => {
    expect(PROACTIVE_APPS.map((a) => a.id).sort()).toEqual(Object.keys(sources).sort());
    for (const a of PROACTIVE_APPS) {
      expect(sources[a.id]).toContain(`id="${a.id}"`);
      expect(sources[a.id]).toContain(`name="${a.name}"`);
      expect(sources[a.id]).toContain(a.plain);
    }
  });

  it("turns an app on and off, off by default, with no repeats", () => {
    expect(toggleProactive([], "gmail", true)).toEqual(["gmail"]);
    expect(toggleProactive(["gmail"], "gmail", true)).toEqual(["gmail"]);
    expect(toggleProactive(["gmail", "apple_mail"], "gmail", false)).toEqual(["apple_mail"]);
    expect(toggleProactive([], "gmail", false)).toEqual([]);
  });
});

describe("Let Polly use my Mac", () => {
  it("asks the Mac app to turn it on and never writes it over HTTP", async () => {
    const b = fakeBackend();
    const api = b.api();
    const sent: { type: string }[] = [];
    const s = await setComputerUse(api, true, (m) => sent.push(m));
    expect(sent).toEqual([{ type: "companion.computerUse.enable" }]);
    expect(b.log.some((l) => l.startsWith("PUT") && l.includes("computerUse"))).toBe(false);
    expect(s.computerUse).toBe(false); // still off until the app confirms
  });

  it("turns off with a plain write and sends nothing to the app", async () => {
    const b = fakeBackend();
    const api = b.api();
    const sent: { type: string }[] = [];
    const s = await setComputerUse(api, false, (m) => sent.push(m));
    expect(sent).toEqual([]);
    expect(b.log.some((l) => l.startsWith("PUT") && l.includes('"computerUse":false'))).toBe(true);
    expect(s.computerUse).toBe(false);
  });
});

describe("brain model and effort menus", () => {
  const options = {
    harness: "claude-code",
    harnessName: "Claude Code",
    models: [
      { value: "claude-fable-5-2", name: "Fable 5.2" },
      { value: "claude-opus-5-5", name: "Opus 5.5" },
    ],
    efforts: [
      { value: "medium", name: "Medium" },
      { value: "high", name: "High" },
    ],
    recommended: { model: "claude-opus-5-5", modelName: "Opus 5.5", effort: "high", effortName: "High", office: false },
  };

  it("puts the recommended pick first, then the harness default, then the harness's list", () => {
    expect(brainModelChoices(options, "").map((c) => c.label)).toEqual(["Recommended (Opus 5.5)", "Harness default", "Fable 5.2", "Opus 5.5"]);
    expect(brainEffortChoices(options, "").map((c) => c.value)).toEqual(["", "auto", "medium", "high"]);
  });

  it("keeps a saved model the harness no longer lists, and says 'Same as the office' for the office's", () => {
    expect(brainModelChoices(options, "claude-old").at(-1)).toEqual({ value: "claude-old", label: "claude-old" });
    expect(brainModelChoices({ ...options, recommended: { ...options.recommended, office: true } }, "")[0].label).toBe("Same as the office (Opus 5.5)");
  });

  it("works before the harness has listed its models", () => {
    expect(brainModelChoices({ ...options, models: null }, "")).toHaveLength(2);
  });
});

