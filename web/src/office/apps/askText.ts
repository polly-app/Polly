// The words of an app ask and of an app's state. Pure.

import type { ActionClass, App, AppAsk, AppsSettings, Level } from "./types";

export const CLASS_LABEL: Record<ActionClass, string> = { read: "Reads only", write: "Makes changes", ask: "Asks every time" };

/** One line on what kind of thing is being asked for. */
export function explain(ask: AppAsk): string {
  if (ask.kind === "connect") return `${ask.appName} is not connected yet.`;
  if (ask.actionClass === "read") return `This only reads. Nothing in ${ask.appName} changes.`;
  if (ask.actionClass === "write") return `This changes things in ${ask.appName}. It does not send or delete.`;
  return "Sending, deleting and anything Polly cannot check are asked about every time.";
}

/** The level an answer would grant: what the action needs. */
export const levelFor = (ask: AppAsk): Level => (ask.actionClass === "write" ? "write" : "read");

const can = (ask: AppAsk): string => (levelFor(ask) === "write" ? `read and change things in ${ask.appName}` : `read ${ask.appName}`);

/** What choosing an option does, in one sentence. `optionId` is the approval option's id. */
export function optionHint(ask: AppAsk, optionId: string): string {
  const who = ask.agentName;
  if (optionId.startsWith("connect:")) {
    if (ask.actionClass === "ask") return `Opens the ${ask.appName} sign-in in your browser. You are asked about this again before anything is sent or deleted.`;
    return `Opens the ${ask.appName} sign-in in your browser. When you are done, ${who} goes on with this one request.`;
  }
  switch (optionId) {
    case "once":
      return ask.kind === "confirm" ? `${who} does this one thing. Next time you are asked again.` : `Just this one time. ${who} asks again next time.`;
    case "project":
      return ask.projectName ? `Everyone on ${ask.projectName} may ${can(ask)} until the team is dismissed.` : `${who} may ${can(ask)} from now on. ${who} is not on a team, so this is the same as always.`;
    case "always":
      return `${who} may ${can(ask)} from now on, on any team.`;
    case "deny":
      return `${who} is told no and carries on without it.`;
    default:
      return "";
  }
}

export const STATE_LABEL: Record<App["state"], string> = {
  linked: "Connected",
  not_linked: "Not connected",
  linking: "Connecting",
  error: "Needs attention",
};

/** The line under an app's name in Settings. */
export function appLine(app: App): string {
  switch (app.state) {
    case "linked":
      return app.account ? `Signed in as ${app.account}` : "Signed in";
    case "linking":
      return app.opened ? "Finish signing in in your browser. This updates by itself." : "Open the sign-in page to go on. This updates by itself.";
    case "error":
      return app.error || "The sign-in did not finish.";
    default:
      return "Your agents cannot use it yet.";
  }
}

/** Where the Composio key stands, for the line under the key field. */
export function keyLine(settings: AppsSettings | null): string {
  if (!settings) return "";
  if (settings.fake) return "Running on the built-in stand-in: no key is needed and no real account is touched.";
  if (!settings.hasKey) return "No key yet. Apps cannot be connected until one is set.";
  if (settings.source === "env") return "A key is set in the environment. It wins over a key saved here.";
  return "A key is set.";
}
