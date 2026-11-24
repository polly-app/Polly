// CopilotKit in the chat, headless: its core keeps one AG-UI agent per Polly agent and its
// renderer registry draws each step and card by its tool name (render/registry.tsx). Polly's own
// components and styles draw everything; no CopilotKit UI or stylesheet is loaded.
//
// There is no Copilot Runtime. The agents are Polly's backend agents (ACP harnesses), reached
// through the hub's socket and routes, and registered with the core directly. The core then has
// no runtime URL, so it makes no network calls of its own.

import { AbstractAgent, type BaseEvent, EventType, type Message, type RunAgentInput } from "@ag-ui/client";
import { useAgent, UseAgentUpdate } from "@copilotkit/react-core/v2/headless";
import { CopilotKitContext, type CopilotKitContextValue, CopilotKitCoreReact, EMPTY_SET } from "@copilotkit/react-core/v2/context";
import { type ReactNode, useLayoutEffect, useMemo, useState } from "react";
import { Observable } from "rxjs";
import { hubStore } from "../hubStore";
import { RENDERERS } from "./render/registry";

/**
 * One Polly agent as an AG-UI agent. Its messages mirror the conversation the agents store keeps
 * (`sync`), so turns the user did not start here (a schedule, the Chief, a teammate, voice) show
 * the same way. A run started through CopilotKit sends the newest user message to the agent.
 */
export class PollyAgent extends AbstractAgent {
  constructor(readonly pollyId: string) {
    super({ agentId: pollyId, description: "An agent in the Polly office" });
  }

  /** The conversation as AG-UI messages (agui.ts). Subscribers (CopilotKit's hooks) redraw. */
  sync(messages: Message[]): void {
    this.setMessages(messages);
  }

  run(input: RunAgentInput): Observable<BaseEvent> {
    return new Observable<BaseEvent>((out) => {
      const last = [...input.messages].reverse().find((m) => m.role === "user");
      const text = typeof last?.content === "string" ? last.content.trim() : "";
      out.next({ type: EventType.RUN_STARTED, threadId: input.threadId, runId: input.runId } as BaseEvent);
      const finish = () => {
        out.next({ type: EventType.RUN_FINISHED, threadId: input.threadId, runId: input.runId } as BaseEvent);
        out.complete();
      };
      if (!text) finish();
      else hubStore.send(this.pollyId, text).then(finish, (e: unknown) => out.error(e));
    });
  }

  clone(): PollyAgent {
    const copy = new PollyAgent(this.pollyId);
    copy.setMessages(this.messages);
    return copy;
  }
}

let core: CopilotKitCoreReact | null = null;

/** The one CopilotKit core of the page, with Polly's renderers. */
export function copilotCore(): CopilotKitCoreReact {
  core ??= new CopilotKitCoreReact({ renderToolCalls: RENDERERS });
  return core;
}

/** CopilotKit for the chat: the core, without its runtime connection or its indicators. */
export function ChatKit({ children }: { children: ReactNode }) {
  const value = useMemo<CopilotKitContextValue>(() => ({ copilotkit: copilotCore(), executingToolCallIds: EMPTY_SET, showIntelligenceIndicator: false }), []);
  return <CopilotKitContext.Provider value={value}>{children}</CopilotKitContext.Provider>;
}

/** Registers the Polly agent with the core once (before paint); true when it is there. */
export function usePollyAgentReady(agentId: string): boolean {
  const ck = copilotCore();
  const [ready, setReady] = useState(() => !!ck.getAgent(agentId));
  useLayoutEffect(() => {
    if (!ck.getAgent(agentId)) ck.addAgent__unsafe_dev_only({ id: agentId, agent: new PollyAgent(agentId) });
    setReady(true);
  }, [ck, agentId]);
  return ready && !!ck.getAgent(agentId);
}

/**
 * The agent's messages as CopilotKit holds them, kept in step with `messages` (the conversation
 * read as AG-UI). They are pushed during render so the first frame already has them; CopilotKit
 * then redraws whatever else reads the same agent.
 */
export function useAgentMessages(agentId: string, messages: Message[]): readonly Message[] {
  const { agent } = useAgent({ agentId, updates: [UseAgentUpdate.OnMessagesChanged] });
  useMemo(() => {
    if (agent instanceof PollyAgent) agent.sync(messages);
    else agent.setMessages(messages);
  }, [agent, messages]);
  return agent.messages;
}
