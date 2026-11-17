// Records of the connected-apps feature, as the backend sends them
// (backend/src/polly_backend/apps/models.py). Pure types.

export type AppState = "not_linked" | "linking" | "linked" | "error";
/** What a grant allows. Write includes read. */
export type Level = "read" | "write";
/** What an action is. `ask` is always-ask: sending, deleting, and anything Polly cannot place. */
export type ActionClass = "read" | "write" | "ask";
export type Scope = "project" | "always";

export type App = {
  slug: string;
  name: string;
  state: AppState;
  /** The linked account, when Composio names it. */
  account: string | null;
  /** Why linking failed. */
  error: string | null;
  /** While linking: the sign-in page, and whether the backend opened it in the user's browser. */
  linkUrl: string | null;
  opened: boolean;
};

export type Subject = { kind: "agent" | "team"; id: string };

export type Grant = { id: string; subject: Subject; app: string; level: Level; scope: Scope; createdAt: number };

/** An "allow once" answer. In memory at the backend only; it never allows a second call. */
export type OnceUse = { id: string; agentId: string; app: string; action: string; summary: string; createdAt: number; usedAt: number | null };

export type AppsSettings = { hasKey: boolean; source: "env" | "file" | "fake" | null; fake: boolean };

export type AskField = { label: string; text: string };

/** An app ask in Needs you, with the structure its card shows. Its id is the approval's id. */
export type AppAsk = {
  id: string;
  agentId: string;
  agentName: string;
  /** connect: the app is not linked. permit: no grant covers the call. confirm: an always-ask action. */
  kind: "connect" | "permit" | "confirm";
  app: string;
  appName: string;
  action: string;
  actionName: string;
  actionClass: ActionClass;
  title: string;
  detail: string;
  fields: AskField[];
  /** The team "for this project" covers, or "" for an agent on its own. */
  projectName: string;
  connecting: boolean;
  linkError: string | null;
  ts: number;
};

/** A team, as far as these screens need one. */
export type TeamLite = { id: string; name: string };

/** The `/ws` events these screens read. */
export type AppsEvent =
  | { type: "app.state"; app: App }
  | { type: "app.ask"; ask: AppAsk }
  | { type: "grant.added"; grant: Grant }
  | { type: "grant.removed"; id: string }
  | { type: "grant.once"; once: OnceUse }
  | { type: "approval.resolved"; id: string };

export const isAppAskId = (approvalId: string): boolean => approvalId.startsWith("appask-");
