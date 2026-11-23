// The tablet's Companion settings group: the words of the consent screen, the shape of the
// backend's settings, and the pure steps (turn on, deny list) the group uses. No React here.
// The backend routes are M1's (`/companion/settings`, `/companion/consent`, `/companion/data`).

/** Must equal `CONSENT_VERSION` in `backend/.../companion/models.py` (a test checks it). Change the
 * consent text below and bump both, so everyone accepts again. */
export const CONSENT_VERSION = 1;

/**
 * What the first-run consent screen says (Requirement 9.1). The Swift copy in
 * `CompanionSettings.swift` (`ConsentCopy`) says the same words; a test checks both.
 * It names the three kinds of model call and says the terms depend on the user's Google key and
 * plan. It never claims "zero data collection".
 */
export const CONSENT_COPY = {
  title: "Before Polly turns on",
  reads: "Polly can read the app you are using, the text in its window, and a screenshot when it needs one.",
  when: "It looks only while you hold the keys or a conversation is open, and in the apps you pick for suggestions.",
  leaves: "Some of that leaves your Mac. It goes to three kinds of model call:",
  calls: [
    "Gemini Live: your voice, the text on your screen and screenshots.",
    "The Gemini API, for explainers, finding things on screen and suggestions: screen text, and a screenshot when finding something.",
    "Your agent's own provider, on the harness you pick: the task text and some screen text.",
  ],
  terms: "The terms depend on your Google key and plan. Check them with Google.",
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
  warmBrain: boolean;
  /// "Let Polly use my Mac": computer use (M10). Off until the user turns it on.
  computerUse: boolean;
  browsers: boolean;
  denyApps: string[];
  fake?: boolean;
};

export type CompanionPatch = Partial<Pick<CompanionWire, "enabled" | "handsFree" | "hotkey2" | "harness" | "warmBrain" | "computerUse" | "browsers" | "denyApps">>;

type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** The four calls the group makes. Each returns the backend's settings as they are now. */
export function companionApi(request: Request) {
  return {
    get: () => request<CompanionWire>("GET", "/companion/settings"),
    patch: (patch: CompanionPatch) => request<CompanionWire>("PUT", "/companion/settings", patch),
    consent: (version: number) => request<CompanionWire>("POST", "/companion/consent", { version }),
    deleteData: () => request<CompanionWire & { deleteFailed?: string[] }>("DELETE", "/companion/data"),
  };
}

export type CompanionApi = ReturnType<typeof companionApi>;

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
