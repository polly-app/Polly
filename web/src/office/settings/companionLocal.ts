// Settings › Private Intelligence: the backend's shape (`/companion/local/*`), its consent words, the
// sources as the page names them, and the pure helpers the panel uses. No React here.

/** Must equal `LOCAL_CONSENT_VERSION` in `backend/.../companion/local/settings.py` (a test checks it). */
export const LOCAL_CONSENT_VERSION = 1;

export const LOCAL_CONSENT = {
  title: "Before Private Intelligence turns on",
  lines: [
    "Polly runs two models on this Mac: an assistant model that writes and answers, and a search model that finds what you need in your memory.",
    "Each night, while your Mac is idle and plugged in, Polly reads the sources you choose and keeps what matters in a memory on this Mac, encrypted with a key in your Keychain.",
    "While this mode is on, nothing goes to a cloud model: no voice, no harness, no Gemini. The only network use is downloading the models, now and when you press Repair.",
    "Polly never reads password managers or Keychain Access, skips one-time codes, password resets and card numbers, and never sends anything for you.",
  ],
  accept: "Accept and continue",
} as const;

export type SourceId = "mail" | "calendar" | "contacts" | "notes" | "messages" | "folders" | "screenshots";
export type ModelKind = "assistant" | "search";

export type LocalModel = {
  id: string;
  kind: ModelKind;
  name: string;
  bytes: number;
  minRamGb: number;
  license: { name: string; url: string };
  allowed: boolean;
  accepted: boolean;
};

export type SourceState = { on: boolean; days: number; error: string; fullDisk: boolean; fromApp: boolean };

export type Progress = { state: "idle" | "running" | "done" | "failed" | "cancelled" | "paused" | "stopped"; stage?: string; phase?: string; done?: number; total?: number; error?: string; read?: number; built?: number; dropped?: number };

/** `GET /companion/local/status`. */
export type LocalStatus = {
  on: boolean;
  wanted: boolean;
  consentVersion: number;
  consentCurrent: number;
  companionOn: boolean;
  fake: boolean;
  ramGb: number;
  assistant: string;
  recommended: string;
  models: LocalModel[];
  modelsReady: boolean;
  runtimeReady: boolean;
  needsLicence: string[];
  freeBytes: number;
  missingBytes: number;
  sources: Record<SourceId, SourceState>;
  folders: string[];
  buildHour: number;
  lastBuild: number;
  buildError: string;
  download: Progress;
  build: Progress;
  memory: { items: number; people: number; projects: number; facts: number } | null;
  memoryLocked: boolean;
  problem: string;
};

export type LocalPatch = Partial<{ on: boolean; assistant: string; sources: Partial<Record<SourceId, Partial<{ on: boolean; days: number }>>>; folders: string[]; buildHour: number }>;

export type MemoryEntity = { id: number; type: string; name: string; emails: string[]; org: string; mentions: number; facts: number; summary: string };
export type MemoryList = { stats: { items: number; people: number; projects: number; facts: number }; people: MemoryEntity[]; projects: MemoryEntity[]; me: { summary: string; style: string } };
export type MemoryFact = { id: number; text: string; at: number; edited: boolean; source: { kind: string; title: string; at: number } | null };
export type EntityDetail = { id: number; type: string; name: string; emails: string[]; org: string; summary: string; links: { id: number; name: string; kind: string }[]; facts: MemoryFact[] };

type Request = <T>(method: string, path: string, body?: unknown) => Promise<T>;

export function localApi(request: Request) {
  return {
    status: () => request<LocalStatus>("GET", "/companion/local/status"),
    patch: (p: LocalPatch) => request<LocalStatus>("PUT", "/companion/local/settings", p),
    consent: (licences: string[]) => request<LocalStatus>("POST", "/companion/local/consent", { version: LOCAL_CONSENT_VERSION, licences }),
    download: () => request<Progress>("POST", "/companion/local/download"),
    cancelDownload: () => request<LocalStatus>("DELETE", "/companion/local/download"),
    repair: () => request<Progress>("POST", "/companion/local/repair"),
    build: () => request<Progress>("POST", "/companion/local/build"),
    stopBuild: () => request<LocalStatus>("DELETE", "/companion/local/build"),
    memory: (q = "") => request<MemoryList>("GET", `/companion/local/memory${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    entity: (id: number) => request<EntityDetail>("GET", `/companion/local/memory/entities/${id}`),
    editFact: (id: number, text: string) => request<{ ok: boolean }>("PATCH", `/companion/local/memory/facts/${id}`, { text }),
    deleteFact: (id: number) => request<{ ok: boolean }>("DELETE", `/companion/local/memory/facts/${id}`),
    forget: (id: number) => request<{ ok: boolean }>("DELETE", `/companion/local/memory/entities/${id}`),
    deleteMemory: () => request<LocalStatus>("DELETE", "/companion/local/memory"),
    graph: () => request<import("./memoryGraph/layout").Graph>("GET", "/companion/local/memory/graph"),
    deleteAll: () => request<LocalStatus>("DELETE", "/companion/local"),
  };
}
export type LocalApi = ReturnType<typeof localApi>;

/** Each source as the panel shows it, in this order. */
export const SOURCES: readonly { id: SourceId; name: string; reads: string; perm?: "fullDiskAccess" | "calendar" }[] = [
  { id: "mail", name: "Mail", reads: "Messages in Apple Mail: who wrote, the subject and the text. Not junk, promotions or newsletters.", perm: "fullDiskAccess" },
  { id: "messages", name: "Messages", reads: "Your iMessage and SMS chats, a day at a time.", perm: "fullDiskAccess" },
  { id: "calendar", name: "Calendar", reads: "Events, who is invited and their notes, up to a month ahead.", perm: "calendar" },
  { id: "notes", name: "Notes", reads: "The text of your notes. Locked notes are never read.", perm: "fullDiskAccess" },
  { id: "contacts", name: "Contacts", reads: "Names, emails and phones, to know who people are. Read with Mail or Messages.", perm: "fullDiskAccess" },
  { id: "folders", name: "Folders", reads: "Text, Markdown, PDF, Word and Pages files in folders you choose." },
  { id: "screenshots", name: "Screenshots", reads: "The text in your screenshots, read on this Mac." },
];

/** Each source's real macOS app icon (rendered from the system apps into `public/logos/apple/`). */
export const SOURCE_ICON: Record<SourceId, string> = {
  mail: "/logos/apple/mail.png",
  messages: "/logos/apple/messages.png",
  calendar: "/logos/apple/calendar.png",
  notes: "/logos/apple/notes.png",
  contacts: "/logos/apple/contacts.png",
  folders: "/logos/apple/finder.png",
  screenshots: "/logos/apple/screenshot.png",
};
/** Gemma is Google's: its models show the Gemini mark. */
export const MODEL_LOGO = "/logos/gemini.svg";

export const DAY_CHOICES: readonly { value: number; label: string }[] = [
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 3 months" },
  { value: 365, label: "Last year" },
  { value: 1095, label: "Last 3 years" },
];

/** A size in plain words: "3.6 GB", "212 MB". */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB`;
  return `${Math.max(1, Math.round(n / 1e6))} MB`;
}

/** A word on each assistant model, shown above its name. */
export const MODEL_NOTES: Record<string, string> = {
  "gemma-4-e2b": "Fastest",
  "gemma-4-e4b": "Balanced",
  "gemma-4-26b-a4b": "Most capable",
};

export const assistantModels = (s: LocalStatus) => s.models.filter((m) => m.kind === "assistant");
export const searchModel = (s: LocalStatus) => s.models.find((m) => m.kind === "search");
export const chosenAssistant = (s: LocalStatus) => s.models.find((m) => m.id === s.assistant);

/** What both downloads weigh, for the pick shown. */
export function downloadSize(s: LocalStatus): number {
  return (chosenAssistant(s)?.bytes ?? 0) + (searchModel(s)?.bytes ?? 0);
}

/** The setup's steps and which one is next. */
export type Step = "consent" | "download" | "sources" | "ready";
export function nextStep(s: LocalStatus): Step {
  if (s.consentVersion !== s.consentCurrent || s.needsLicence.length > 0) return "consent";
  if (!s.modelsReady) return "download";
  // Sources stay open until the user presses Continue (the panel keeps that), then Turn it on.
  if (!s.wanted) return "sources";
  return "ready";
}

/** A download or build's progress as one line. */
export function progressLine(p: Progress, kind: "download" | "build"): string {
  if (kind === "download") {
    if (p.state === "running") {
      if (p.stage === "runtime") return "Installing the local runtime";
      if (p.stage === "verify") return "Checking every file";
      return `Downloading ${formatBytes(p.done ?? 0)} of ${formatBytes(p.total ?? 0)}`;
    }
    if (p.state === "failed") return DOWNLOAD_ERRORS[p.error ?? ""] ?? "The download stopped. Try again.";
    if (p.state === "done") return "Both models are ready.";
    return "";
  }
  if (p.state === "running") {
    if (p.phase === "read") return p.done ? `Reading your sources: ${p.done} new` : "Reading your sources";
    return p.total ? `Learning from ${p.done ?? 0} of ${p.total} items` : "Learning";
  }
  if (p.state === "paused") return "Paused. It goes on at the next chance.";
  if (p.state === "failed") return "The last build did not finish.";
  if (p.state === "done") return `Done: ${p.built ?? 0} new ${p.built === 1 ? "item" : "items"} learned.`;
  return "";
}

/** 0 to 1 for the bar, or null when there is nothing to show. */
export function fraction(p: Progress): number | null {
  if (p.state !== "running") return null;
  if (!p.total) return p.stage === "runtime" || p.phase === "read" ? null : 0;
  return Math.min(1, Math.max(0, (p.done ?? 0) / p.total));
}

const DOWNLOAD_ERRORS: Record<string, string> = {
  "no-space": "Not enough free disk space. Free some space and try again.",
  network: "The connection dropped. Press Download to go on from where it stopped.",
  "hash-mismatch": "A file did not match its checksum and was removed. Press Download to fetch it again.",
  "runtime-install-unavailable": "The local runtime could not be installed: uv was not found.",
  "runtime-install-failed": "Installing the local runtime failed. Try again.",
  http: "The model host refused the download. Try again later.",
};

/** The one line shown when something is wrong; empty when all is well. */
export function problemLine(s: LocalStatus): string {
  switch (s.problem) {
    case "":
      return "";
    case "models-missing":
      return "A model is missing or damaged, so Private Intelligence turned off. Press Repair.";
    case "memory-locked":
      return "The memory could not be opened with this Mac's key.";
    case "build-failed":
      return "Last night's build did not finish.";
    case "source-failed": {
      const bad = SOURCES.filter((x) => s.sources[x.id]?.error).map((x) => x.name);
      return bad.length ? `${bad.join(", ")} could not be read last time.` : "";
    }
    default:
      return "Something needs attention.";
  }
}

export const SOURCE_ERRORS: Record<string, string> = {
  "no-full-disk-access": "Needs Full Disk Access",
  "not-found": "Not found on this Mac",
  schema: "This macOS version stores it differently",
  "read-failed": "Could not be read",
  "no-calendar-access": "Needs Calendar access",
  "no-folder-access": "Polly cannot open the screenshot folder",
  "not-connected": "Needs the Polly app",
  "too-many-events": "Too many events in the range",
};

/** "Tonight after 1 am" / "Last built today at 3:12". */
export function buildLine(s: LocalStatus, now = Date.now()): string {
  if (!s.lastBuild) return `First build tonight after ${hourLabel(s.buildHour)}, while your Mac is idle and plugged in.`;
  const d = new Date(s.lastBuild * 1000);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `Last built ${sameDay ? "today" : d.toLocaleDateString([], { weekday: "long" })} at ${time}. Next: after ${hourLabel(s.buildHour)}, while idle and plugged in.`;
}

export function hourLabel(h: number): string {
  const ampm = h < 12 ? "am" : "pm";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh} ${ampm}`;
}

export const BUILD_HOURS = [22, 23, 0, 1, 2, 3, 4, 5];
