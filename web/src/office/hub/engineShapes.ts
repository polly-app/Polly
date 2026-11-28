// Pure: no React, no network, no bridge.

import { readScreens, readSpaceMeta } from "../spaces/wire";
import type { Card, FileRef } from "../agents/types";
import type { Approval, ApprovalOption, ChatMessage, HubEvent } from "./contract";

// The agent engine's wire shapes, read into the tablet's own. Each reader accepts both, so the
// in-page demo and older events still pass through unchanged.
export type Wire = Record<string, unknown>;
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);

const optionKind = (kind: string): ApprovalOption["kind"] => (kind.startsWith("allow") ? "allow" : /^(deny|reject)/.test(kind) ? "deny" : "other");

export function readApproval(a: Wire): Approval {
  const options = Array.isArray(a.options) ? (a.options as Wire[]) : [];
  return {
    id: str(a.id),
    agentId: str(a.agentId),
    kind: a.kind === "question" ? "question" : "approval",
    title: str(a.title),
    detail: str(a.detail),
    options: options.map((o) => ({ id: str(o.id), label: str(o.label), kind: optionKind(str(o.kind)) })),
    createdAt: typeof a.createdAt === "number" ? a.createdAt : typeof a.ts === "number" ? a.ts : 0,
    ...(a.computerLogin === true ? { computerLogin: true } : {}),
    ...(readVaultRequest(a.vaultRequest) ? { vaultRequest: readVaultRequest(a.vaultRequest)! } : {}),
    ...(isAskCard(a.card) ? { card: a.card } : {}),
  };
}

/** A choice or form card an agent asked with (backend `ui/cards.py`), a call or a skill an agent
 *  wrote; anything else is left out. */
function isAskCard(v: unknown): v is Card {
  if (!v || typeof v !== "object") return false;
  const c = v as Wire;
  return (c.type === "choice" && Array.isArray(c.options)) || (c.type === "form" && Array.isArray(c.fields)) || (c.type === "call" && typeof c.callId === "string") || (c.type === "skill" && typeof c.draftId === "string");
}

function readVaultRequest(v: unknown): Approval["vaultRequest"] | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Wire;
  if (typeof r.name !== "string") return null;
  return { name: r.name, why: str(r.why), hosts: Array.isArray(r.hosts) ? r.hosts.filter((h): h is string => typeof h === "string") : [] };
}

export function readMessage(agentId: string, m: Wire): ChatMessage {
  return {
    id: str(m.id),
    agentId: str(m.agentId, agentId),
    role: m.role === "user" ? "user" : "agent",
    text: str(m.text),
    done: typeof m.done === "boolean" ? m.done : m.streaming !== true,
    ...(Array.isArray(m.files) && m.files.length ? { files: m.files as FileRef[] } : {}),
  };
}

/** One `/ws` event as the tablet reads it, or null for an event it does not use. */
export function readEvent(e: Wire): HubEvent | null {
  switch (e.type) {
    case "agent.created":
    case "agent.updated":
      return e as unknown as HubEvent;
    case "agent.removed":
      return { type: "agent.removed", agentId: str(e.agentId, str(e.id)) };
    case "agent.cleared":
      return { type: "agent.cleared", agentId: str(e.agentId) };
    case "agent.message": {
      const message = (e.message ?? {}) as Wire;
      return {
        type: "agent.message",
        agentId: str(e.agentId),
        messageId: str(e.messageId, str(message.id)),
        role: (e.role ?? message.role) === "user" ? "user" : "agent",
        // A chunk carries only the new text: the engine calls it `delta`.
        text: typeof e.delta === "string" ? e.delta : str(e.text),
        done: typeof e.done === "boolean" ? e.done : message.streaming !== true,
        ...(Array.isArray(message.files) && message.files.length ? { files: message.files as FileRef[] } : {}),
      };
    }
    case "agent.activity": {
      const activity = (e.activity ?? {}) as Wire;
      // A voice call's start or end is not something the agent is doing.
      if (activity.kind === "call") return null;
      return { type: "agent.activity", agentId: str(e.agentId), text: str(e.text, str(activity.title)) };
    }
    case "approval.requested":
      return { type: "approval.requested", approval: readApproval((e.approval ?? {}) as Wire) };
    case "memory.updated":
      return { type: "memory.updated", scope: str(e.scope) };
    case "skills.updated":
      return { type: "skills.updated" };
    case "space.updated": {
      const space = readSpaceMeta(e.space);
      return space ? { type: "space.updated", space } : null;
    }
    case "space.state":
    case "space.removed":
      return typeof e.id === "string" ? { type: e.type, id: e.id } : null;
    case "space.screens":
      return { type: "space.screens", screens: readScreens(e.screens) };
    // meeting-agent: the meeting session's events, for the host's bridge.
    case "meeting.agent.state":
      return typeof e.meetingId === "string" ? { type: e.type, meetingId: e.meetingId, words: str(e.words), busy: e.busy === true } : null;
    case "meeting.agent.answer":
      return typeof e.meetingId === "string" && typeof e.askId === "string" ? { type: e.type, meetingId: e.meetingId, askId: e.askId, text: str(e.text) } : null;
    case "meeting.board.put": {
      const pic = (e.picture ?? {}) as Wire;
      if (typeof e.meetingId !== "string" || typeof e.boardId !== "string" || typeof e.html !== "string" || typeof e.screen !== "number") return null;
      const highlights = (Array.isArray(pic.highlights) ? pic.highlights : []).flatMap((h) => {
        const x = h as Wire;
        return x && typeof x.label === "string" && typeof x.value === "string" ? [{ label: x.label, value: x.value }] : [];
      });
      return {
        type: e.type,
        meetingId: e.meetingId,
        screen: e.screen,
        boardId: e.boardId,
        title: str(e.title, "Board"),
        kind: typeof e.kind === "string" ? e.kind : null,
        html: e.html,
        picture: { title: str(pic.title), summary: str(pic.summary), highlights },
      };
    }
    case "meeting.board.clear":
      return typeof e.meetingId === "string" && typeof e.screen === "number" ? { type: e.type, meetingId: e.meetingId, screen: e.screen } : null;
    case "approval.resolved":
      return {
        type: "approval.resolved",
        approvalId: str(e.approvalId, str(e.id)),
        decision: str(e.decision),
        // Voice mode: answered by voice, and the option's label.
        ...(typeof e.by === "string" ? { by: e.by, label: str(e.label) } : {}),
      };
    default:
      return null;
  }
}
