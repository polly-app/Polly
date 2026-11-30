// The tablet's Companion settings group: the words of the consent screen, the shape of the
// backend's settings, and the pure steps (turn on, deny list) the group uses. No React here.
// The backend routes are M1's (`/companion/settings`, `/companion/consent`, `/companion/data`).

/** Must equal `CONSENT_VERSION` in `backend/.../companion/models.py` (a test checks it). Change the
 * consent text below and bump both, so everyone accepts again. */
export const CONSENT_VERSION = 2;

/**
 * What the first-run consent screen says (Requirement 9.1). The Swift copy in
 * `CompanionSettings.swift` (`ConsentCopy`) says the same words; a test checks both.
 * It names the two kinds of model call and says the terms depend on the user's Google key and
 * harness plan. It never claims "zero data collection".
 */
export const CONSENT_COPY = {
  title: "Before Polly turns on",
  reads: "Polly can read the app you are using, the text in its window, and a screenshot when it needs one.",
  when: "It looks only while you hold the keys or a conversation is open, and in the apps you pick for suggestions.",
  leaves: "Some of that leaves your Mac. It goes to two kinds of model call:",
  calls: [
    "Gemini Live, Polly's voice: what you say while you hold the keys, and her spoken replies.",
    "Your agent's own provider, on the harness you pick (Polly's brain): your request, the text on your screen, screenshots with your marks, and suggestions from the apps you turn on.",
  ],
  terms: "The terms depend on your Google key and your harness's plan. Check them with each provider.",
  never: "Polly never reads password managers or Keychain Access. You can add more apps to that list.",
  off: "You can turn Polly off at any time, in Settings or in the menu bar.",
  accept: "Accept and turn on",
  decline: "Not now",
} as const;

/** The consent screen as plain text, one line per paragraph. */
export function consentText(copy: typeof CONSENT_COPY = CONSENT_COPY): string {
  return [copy.title, copy.reads, copy.when, copy.leaves, ...copy.calls.map((c, i) => `${i + 1}. ${c}`), copy.terms, copy.never, copy.off].join("\n");
}

/** `GET /companion/settings`. */
export type CompanionWire = {
  enabled: boolean;
  consentVersion: number;
  consentCurrent: number;
  handsFree: boolean;
  /** The second hotkey, like "control+option+space". Empty: none. */
  hotkey2: string;
  /** The brain's harness. Empty: the office's. */
  harness: string;
  /** The brain's model and effort on that harness: "" the recommended pick, "auto" the harness's
   * own default, else a value the harness lists (`BrainOptions`). */
  brainModel: string;
  brainEffort: string;
  warmBrain: boolean;
  /// "Let Polly use my Mac": computer use (M10). Off until the user turns it on.
  computerUse: boolean;
  browsers: boolean;
  /** The apps the user turned suggestions on for (adapter ids, M12). Off for all by default. */
  proactiveApps: string[];
  denyApps: string[];
  fake?: boolean;
};

export type CompanionPatch = Partial<Pick<CompanionWire, "enabled" | "handsFree" | "hotkey2" | "harness" | "brainModel" | "brainEffort" | "warmBrain" | "computerUse" | "browsers" | "proactiveApps" | "denyApps">>;

type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** The four calls the group makes. Each returns the backend's settings as they are now. */
export function companionApi(request: Request) {
  return {
    get: () => request<CompanionWire>("GET", "/companion/settings"),
    patch: (patch: CompanionPatch) => request<CompanionWire>("PUT", "/companion/settings", patch),
    consent: (version: number) => request<CompanionWire>("POST", "/companion/consent", { version }),
    deleteData: () => request<CompanionWire & { deleteFailed?: string[] }>("DELETE", "/companion/data"),
    brainOptions: (harness = "") => request<BrainOptions>("GET", `/companion/brain-options${harness ? `?harness=${encodeURIComponent(harness)}` : ""}`),
  };
}

export type CompanionApi = ReturnType<typeof companionApi>;

export type BrainChoice = { value: string; name: string; description?: string | null };

/** `GET /companion/brain-options`: what the brain's harness offers. `models` is null until the
 * harness has run once (it reports its list then). */
export type BrainOptions = {
  harness: string;
  harnessName: string;
  models: BrainChoice[] | null;
  efforts: BrainChoice[];
  recommended: { model: string; modelName: string; effort: string; effortName: string; office: boolean };
};

/** The model menu: the recommended pick first (with what it is), the harness's default, then the
 * harness's models. A saved value the harness no longer lists stays, by its value. */
export function brainModelChoices(o: BrainOptions, current: string): { value: string; label: string }[] {
  const r = o.recommended;
  const out = [
    { value: "", label: r.office ? `Same as the office (${r.modelName})` : `Recommended (${r.modelName})` },
    { value: "auto", label: "Harness default" },
    ...(o.models ?? []).map((m) => ({ value: m.value, label: m.name })),
  ];
  if (current && !out.some((c) => c.value === current)) out.push({ value: current, label: current });
  return out;
}

export function brainEffortChoices(o: BrainOptions, current: string): { value: string; label: string }[] {
  const r = o.recommended;
  const out = [
    { value: "", label: r.office ? `Same as the office (${r.effortName})` : `Recommended (${r.effortName})` },
    { value: "auto", label: "Harness default" },
    ...o.efforts.map((e) => ({ value: e.value, label: e.name })),
  ];
  if (current && !out.some((c) => c.value === current)) out.push({ value: current, label: current });
  return out;
}

/** Whether the consent screen must show before turning on. */
export const needsConsent = (s: Pick<CompanionWire, "consentVersion" | "consentCurrent">): boolean => s.consentVersion !== s.consentCurrent;

/**
 * The switch. Turning on with no current consent changes nothing and says the screen must show
 * (nothing is read or stored before Accept). Turning off is always allowed.
 */
export async function setEnabled(api: CompanionApi, s: CompanionWire, on: boolean): Promise<{ settings: CompanionWire; needsConsent: boolean }> {
  if (on && needsConsent(s)) return { settings: s, needsConsent: true };
  return { settings: await api.patch({ enabled: on }), needsConsent: false };
}

export const DEFAULT_HOTKEY2 = "control+option+space";

/**
 * "Let Polly use my Mac". Turning it on never goes over HTTP (the backend answers 403): the page
 * asks the Mac app, which shows its own confirm and tells the backend itself. Turning it off is a
 * plain write. In a browser `send` only logs, so the switch stays off there.
 */
export async function setComputerUse(api: CompanionApi, on: boolean, ask: (msg: { type: string }) => void): Promise<CompanionWire> {
  if (!on) return api.patch({ computerUse: false });
  ask({ type: "companion.computerUse.enable" });
  return api.get();
}

/** Accept: records the consent the backend names as current, then turns on. The second hotkey
 * starts as Control + Option + Space (Requirement 1.2) when the user has not chosen one. */
export async function acceptAndEnable(api: CompanionApi, s: CompanionWire): Promise<CompanionWire> {
  await api.consent(s.consentCurrent);
  return api.patch({ enabled: true, ...(s.hotkey2 === "" ? { hotkey2: DEFAULT_HOTKEY2 } : {}) });
}

/** A bundle id or app name as typed: trimmed. Empty when nothing usable. */
export const cleanApp = (text: string): string => text.trim().slice(0, 200);

export function addDeny(list: readonly string[], text: string): string[] {
  const name = cleanApp(text);
  if (!name || list.some((a) => a.toLowerCase() === name.toLowerCase())) return [...list];
  return [...list, name];
}

export const removeDeny = (list: readonly string[], name: string): string[] => list.filter((a) => a !== name);

/**
 * The apps suggestions can be turned on for (M12), each with the plain line on what Polly reads. The
 * same ids and lines as the adapters in `backend/.../companion/adapters/` (a test checks them).
 */
export const PROACTIVE_APPS: readonly { id: string; name: string; plain: string }[] = [
  { id: "gmail", name: "Gmail", plain: "The title of the open mail and any text you select, in a browser tab on mail.google.com." },
  { id: "apple_mail", name: "Apple Mail", plain: "The subject, sender and text of the message you have open, and text you select." },
  { id: "google_calendar", name: "Google Calendar", plain: "The page title, the event you open (its title and notes), and text you select, on calendar.google.com." },
  { id: "apple_calendar", name: "Apple Calendar", plain: "The window title, the event you open (its title and notes), and text you select." },
  { id: "google_sheets", name: "Google Sheets", plain: "The title of the sheet, the cell you select with the numbers just above it, and text you select, on docs.google.com." },
  { id: "excel", name: "Excel", plain: "The title of the workbook, the cell you select with the numbers just above it, and text you select." },
  { id: "numbers", name: "Numbers", plain: "The title of the document, the cell you select with its column header, the other cells in its row and the numbers just above it, and text you select." },
  { id: "slack", name: "Slack", plain: "The channel name and the messages on screen, or the text you select." },
];

/** Turns suggestions for one app on or off, keeping the order of the list. */
export function toggleProactive(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter((a) => a !== id);
  return on ? [...rest, id] : rest;
}

/** Password managers and Keychain Access come with the list; the same ids as the backend's. */
export const isDefaultDeny = (name: string): boolean => DEFAULT_DENY.includes(name);
export const DEFAULT_DENY: readonly string[] = [
  "com.apple.keychainaccess",
  "com.1password.1password",
  "com.agilebits.onepassword7",
  "com.bitwarden.desktop",
  "com.lastpass.LastPass",
  "com.dashlane.dashlanephonefinal",
  "org.keepassxc.keepassxc",
];

/** The second hotkey choices. The Mac app reads the same names (`HotkeySpec` in CompanionSettings.swift). */
export const HOTKEY2_CHOICES: readonly { value: string; label: string }[] = [
  { value: "", label: "None" },
  { value: "control+option+space", label: "Control + Option + Space" },
  { value: "control+option+j", label: "Control + Option + J" },
  { value: "control+shift+space", label: "Control + Shift + Space" },
  { value: "command+option+space", label: "Command + Option + Space" },
];

export const HOTKEY_NOTE =
  "Hold Control + Fn (the Globe key on newer Macs) to talk. If that key opens the emoji picker or dictation, set \"Press fn key to\" to \"Do Nothing\" in Keyboard settings.";
