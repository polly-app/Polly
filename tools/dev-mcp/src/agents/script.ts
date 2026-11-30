// The practice agent's script steps (backend agents/practice_script.py), checked here first so a
// wrong step is named before the agent plays anything. Keep the two in step.

import { z } from "zod";

const status = z.enum(["pending", "in_progress", "completed"]);
const option = z.object({ id: z.string(), name: z.string(), kind: z.enum(["allow_once", "allow_always", "reject_once", "reject_always"]) }).strict();

const steps = [
  z.object({ say: z.string() }).strict(),
  z.object({ think: z.string() }).strict(),
  z.object({ plan: z.array(z.object({ content: z.string(), status: status.optional() }).strict()) }).strict(),
  z
    .object({
      tool: z
        .object({
          title: z.string(),
          kind: z.string().optional(),
          status: z.enum(["completed", "failed"]).optional(),
          output: z.string().optional(),
          diff: z.object({ path: z.string(), old: z.string().nullable().optional(), new: z.string() }).strict().optional(),
          ms: z.number().int().min(0).max(60_000).optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ file: z.object({ path: z.string().min(1), text: z.string() }).strict() }).strict(),
  z
    .object({
      permission: z
        .object({
          title: z.string(),
          kind: z.string().optional(),
          options: z.array(option).min(1).optional(),
          onDeny: z.enum(["stop", "continue"]).optional(),
          input: z.unknown().optional(),
          // What the step shows once allowed (a replayed edit's diff, a command's output).
          diff: z.object({ path: z.string(), old: z.string().nullable().optional(), new: z.string() }).strict().optional(),
          output: z.string().optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ mcp: z.object({ server: z.string(), tool: z.string(), args: z.record(z.string(), z.unknown()).optional(), title: z.string().optional(), required: z.boolean().optional() }).strict() }).strict(),
  z.object({ wait: z.number().int().min(0).max(600_000) }).strict(),
  z.object({ fail: z.string() }).strict(),
  z.object({ crash: z.number().int().min(1).max(255) }).strict(),
  z.object({ hang: z.literal(true) }).strict(),
  z.object({ stop: z.enum(["end_turn", "max_tokens", "max_turn_requests", "refusal", "cancelled"]) }).strict(),
] as const;

export const ScriptStep = z.union(steps);
export const ScriptSteps = z.array(ScriptStep).min(1).max(200);
export type ScriptStep = z.infer<typeof ScriptStep>;

/** A file-safe script or replay name. */
export const scriptName = (name: string): string => name.replace(/\.json$/i, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 60) || "script";
