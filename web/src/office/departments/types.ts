// The department kit's records, as the backend sends them (`backend/.../departments/models.py`).
// Nothing in the web knows a kind by id: every kind-specific word and look comes from these.

export type Look = "studio" | "workshop";
export type Accent = "purple" | "lilac" | "blue" | "lime" | "yellow";
export type ItemKind = "image" | "video";
export type TrayAction = "approve" | "comment" | "redo";

export type DepartmentKind = {
  id: string;
  name: string;
  summary: string;
  /** What it makes, plural ("pictures"). */
  makesWhat: string;
  look: { model: Look; accent: Accent; sign: string; interior?: InteriorLookSpec };
  workspace: string;
  allowedApps: { app: string; level: "read" | "write"; why: string }[];
  residents: { name: string; title: string; takesJobs: boolean; makes: boolean; harness: string }[];
  tools: string[];
  trayActions: TrayAction[];
  itemKind: ItemKind;
  maxCount: number;
};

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
  settings: { teamsWithoutAsking: boolean };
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
  createdAt: number;
  updatedAt: number;
};

export type ImagesStatus = { ready: boolean; provider: string; model: string; message: string };

export type DepartmentsSnapshot = {
  kinds: DepartmentKind[];
  departments: Department[];
  jobs: Job[];
  items: Item[];
  images: ImagesStatus;
  /** raea is on this Mac: the studio can render motion. */
  motion: boolean;
};

/** Ids of the studio's asks in Needs you (`service.py`). */
export const JOB_ASK = "deptjob-";
export const REVIEW_ASK = "deptreview-";
export const isDeptAskId = (id: string): boolean => id.startsWith(JOB_ASK) || id.startsWith(REVIEW_ASK);
