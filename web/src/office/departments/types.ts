// The department kit's records, as the backend sends them (`backend/.../departments/models.py`).
// Nothing in the web knows a kind by id: every kind-specific word and look comes from these.

export type Look = "studio" | "workshop";
export type Accent = "purple" | "lilac" | "blue" | "lime" | "yellow";
/** The kinds of work. Old saved items may still say `image` (read as a poster) until the backend moves them,
 * or `audio` and `game`, which are no longer made and show nowhere. */
export type ItemKind = "poster" | "video" | "clip" | "audio" | "game" | "design" | "image";
/** The Media Studio's two editors (and wall screens): video and clips share one. */
export type MediaGroup = "video" | "posters";
/** Every group of work: the media groups, and the UI Studio's design files. */
export type WorkGroup = MediaGroup | "designs";
/** What a studio floor's wall shows: the media wall (Video and Posters), or the designs screen. */
export type WallKind = "media" | "designs";
export type TrayAction = "approve" | "comment" | "redo";

export type DepartmentKind = {
  id: string;
  name: string;
  summary: string;
  /** What it makes, plural ("pictures"). */
  makesWhat: string;
  look: { model: Look; accent: Accent; sign: string; interior?: InteriorLookSpec; wall?: WallKind };
  workspace: string;
  allowedApps: { app: string; level: "read" | "write"; why: string }[];
  residents: { name: string; title: string; harness: string }[];
  tools: string[];
  trayActions: TrayAction[];
  itemKind: ItemKind;
  maxCount: number;
  /** What it makes (the Media Studio: all five). Absent on older backends. */
  workKinds?: ItemKind[];
  /** Ready-made sizes for new jobs (square, story, landscape). */
  formats?: FormatPreset[];
  /** Part of every office: there from the start and never moved out. */
  builtIn?: boolean;
};

export type FormatPreset = { id: string; name: string; width: number; height: number };
export type Format = { width: number; height: number; seconds: number | null };

/**
 * How a kind's tower looks inside (`look.interior` in its config): surface colours over the theme's
 * palette (role name to hex; `halloween` over the Halloween palette) and its furniture choices.
 * Everything is optional: a kind without it gets the theme's palette and the default furniture.
 */
export type InteriorLookSpec = {
  palette?: Record<string, string>;
  halloween?: Record<string, string>;
  furniture?: Partial<Record<"workplace" | "lounge" | "table" | "plant" | "rug" | "storage", string>>;
};

export type DepartmentStatus = "starting" | "ready" | "removing";
export type Department = {
  id: string;
  kindId: string;
  plotId: string;
  name: string;
  status: DepartmentStatus;
  residentIds: string[];
  grantIds: string[];
  settings: { teamsWithoutAsking: boolean; maxSeconds?: number };
  createdAt: number;
};

export type JobStatus = "waiting_approval" | "making" | "review" | "done" | "failed" | "cancelled";
export type Job = {
  id: string;
  departmentId: string;
  from: { kind: "user" | "team"; id: string; name: string; agentId: string };
  brief: string;
  count: number;
  status: JobStatus;
  reason: string;
  takenAsIs: boolean;
  workKind?: ItemKind | null;
  format?: Format | null;
  plan?: string;
  /** The resident who makes it, start to finish ("" until one is picked). */
  ownerId?: string;
  /** What it starts from: the user's files, earlier pieces, connected apps' files. */
  inputs?: { source: "upload" | "item" | "app"; ref: string; name: string }[];
  createdAt: number;
  updatedAt: number;
};

export type ItemState = "making" | "review" | "approved" | "commented" | "redo" | "failed";
export type Item = {
  id: string;
  jobId: string;
  departmentId: string;
  kind: ItemKind;
  brief: string;
  group: string;
  version: number;
  versionOf: string | null;
  file: string;
  state: ItemState;
  comment: string;
  reason: string;
  madeBy: string;
  /** The render report file ("" when none). */
  report?: string;
  /** A still for lists and screens ("" when none). */
  cover?: string;
  /** Ids of this item's notes. */
  notes?: string[];
  /** A game's short controls help. */
  help?: string;
  /** When the user archived the result (every version carries it); absent or null when not. */
  archivedAt?: number | null;
  createdAt: number;
  updatedAt: number;
};

/** Feedback pinned to a moment (`at`, seconds; null on a poster) and a spot (x, y in 0..1). */
/** A change made by hand on the video's timeline, for the maker to apply. Times in seconds. */
export type NoteEdit = {
  op: "split" | "delete" | "move" | "trim" | "speed" | "volume";
  element: string;
  start?: number | null;
  end?: number | null;
  wasStart?: number | null;
  wasEnd?: number | null;
  /** speed: playback rate; volume: 0..2 of the original. */
  value?: number | null;
};

/** Strokes drawn over the picture, each a list of [x, y] points as 0..1 of the frame. */
export type Marks = [number, number][][];

export type Note = {
  id: string;
  itemId: string;
  at: number | null;
  /** The end of the stretch the note is about (marked on the timeline). Absent on older backends. */
  to?: number | null;
  x: number;
  y: number;
  element: string | null;
  marks?: Marks;
  edit?: NoteEdit | null;
  /** The earlier note this one reopens. */
  reopens?: string;
  still: string;
  text: string;
  state: "open" | "dealt" | "not_dealt";
  /** The maker's words about it, once dealt with (or not). */
  reply?: string;
  /** The version it was sent back with ("" until it is sent). */
  versionId?: string;
  createdAt: number;
};

export type RenderStage = "check" | "stills" | "render" | "file_checks";
export type RenderProgress = { itemId: string; done: number; stage: RenderStage };

/** One element of a scene in the render report. `box` is 0..1 of the frame (null when it was
 * not on screen at the scene's middle); `boxes` are pixel boxes sampled over time. */
export type ReportElement = {
  id: string;
  label: string;
  from?: number;
  to?: number;
  tag?: string;
  track?: number | null;
  box: [number, number, number, number] | null;
  boxes?: { at: number; box: [number, number, number, number] }[];
};

/** A finding of the engine's checks (blocking ones refuse the work; these are what was told). */
export type ReportCheck = { code: string; why: string; hint?: string; severity: "error" | "warning" | "info"; element?: string | null; at?: number | null };

/** What each stretch of a render shows (the render report). */
export type RenderReport = {
  width: number;
  height: number;
  duration: number;
  fps: number;
  scenes: { id?: string; from: number; to: number; title: string; elements: ReportElement[] }[];
  /** Every timed element once, for the timeline's tracks. Absent on older reports. */
  elements?: { id: string; label: string; from: number; to: number; tag?: string; track?: number | null; scene?: boolean }[];
  checks?: ReportCheck[];
};

export type EngineStatus = { ready: boolean; message: string; engine?: string };

export type ImagesStatus = { ready: boolean; provider: string; model: string; message: string };

export type DepartmentsSnapshot = {
  kinds: DepartmentKind[];
  departments: Department[];
  jobs: Job[];
  items: Item[];
  images: ImagesStatus;
  /** raea is on this Mac: the studio can render motion. */
  motion: boolean;
  /** The media engine (HyperFrames) is on this Mac. Absent on older backends. */
  engine?: EngineStatus;
  notes?: Note[];
  progress?: RenderProgress[];
};

/** Ids of the studio's asks in Needs you (`service.py`). */
export const JOB_ASK = "deptjob-";
export const REVIEW_ASK = "deptreview-";
export const isDeptAskId = (id: string): boolean => id.startsWith(JOB_ASK) || id.startsWith(REVIEW_ASK);
