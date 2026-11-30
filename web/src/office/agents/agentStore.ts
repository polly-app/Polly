// The agent store: the one place the office reads agents, conversations and approvals from, and
// the actions that change them (hire, fire, send, stop, decide). It follows the shared contract
// in the Stage 1 design; other stages read it instead of calling the backend themselves.
//
// State changes only through `/ws` events (see agentEvents.ts), so every surface sees the same
// thing. The actions just call the backend; the result comes back as events.

import { useMemo, useSyncExternalStore } from "react";
import { applyEvent, applyTranscript, EMPTY_CONVERSATION, INITIAL_STATE } from "./agentEvents";
import { api, type BackendInfo, discoverBackend, openSocket, type Socket } from "./backend";
import { registerDevArea } from "../dev/areas";
import type {
  AgentOptions,
  AgentPatch,
  AgentRecord,
  AgentStoreState,
  AnswerStyle,
  Approval,
  Conversation,
  Decision,
  FolderSettings,
  HarnessAccount,
  HarnessCheck,
  HarnessSetup,
  HarnessSetupPatch,
  HarnessStatus,
  NewAgent,
  Profile,
  Transcript,
} from "./types";

export function createAgentStore() {
  let state: AgentStoreState = INITIAL_STATE;
  let info: BackendInfo | null = null;
  let socket: Socket | null = null;
  const listeners = new Set<() => void>();
  const loading = new Set<string>();

  const set = (next: AgentStoreState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((l) => l());
  };

  const need = (): BackendInfo => {
    if (!info) throw new Error("Polly's backend is not connected.");
    return info;
  };

  const loadHarnesses = () => {
    if (!info) return;
    api<HarnessStatus[]>(info, "GET", "/harnesses")
      .then((harnesses) => set({ ...state, harnesses }))
      .catch(() => {});
  };

  const loadSetup = async (): Promise<HarnessSetup | null> => {
    if (!info) return null;
    try {
      const setup = await api<HarnessSetup>(info, "GET", "/settings/harness");
      set({ ...state, setup });
      return setup;
    } catch {
      return null;
    }
  };

  const loadAnswers = async (): Promise<AnswerStyle | null> => {
    if (!info) return null;
    try {
      const answers = await api<AnswerStyle>(info, "GET", "/settings/answers");
      set({ ...state, answers });
      return answers;
    } catch {
      return null;
    }
  };

  const loadProfile = async (): Promise<Profile | null> => {
    if (!info) return null;
    try {
      const profile = await api<Profile>(info, "GET", "/settings/profile");
      set({ ...state, profile });
      return profile;
    } catch {
      return null;
    }
  };

  const loadFolders = async (): Promise<FolderSettings | null> => {
    if (!info) return null;
    try {
      const folders = await api<FolderSettings>(info, "GET", "/settings/folders");
      set({ ...state, folders });
      return folders;
    } catch {
      return null;
    }
  };

  const loadConversation = (agentId: string, force = false) => {
    if (!info || loading.has(agentId)) return;
    if (!force && state.conversations[agentId]?.loaded) return;
    loading.add(agentId);
    api<Transcript>(info, "GET", `/agents/${agentId}/transcript`)
      .then((t) => set(applyTranscript(state, agentId, t)))
      .catch(() => {})
      .finally(() => loading.delete(agentId));
  };

  const connectTo = (next: BackendInfo) => {
    if (info && info.url === next.url && info.token === next.token) return;
    socket?.close();
    info = next;
    set({ ...state, connection: "connecting" });
    socket = openSocket(next, {
      onEvent: (e) => set(applyEvent(state, e)),
      onOpen: () => {
        loadHarnesses();
        void loadFolders();
        void loadSetup();
        void loadAnswers();
        void loadProfile();
        // Conversations already on screen may have missed events while the socket was down.
        for (const [id, c] of Object.entries(state.conversations)) if (c.loaded) loadConversation(id, true);
      },
      onClose: () => set({ ...state, connection: "connecting" }),
    });
  };

  return {
    get: (): AgentStoreState => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Finds the backend and follows it. Safe to call with no backend: nothing happens. */
    connect(): () => void {
      const off = discoverBackend(connectTo);
      return () => {
        off();
        socket?.close();
        socket = null;
        info = null;
      };
    },
    loadConversation,
    refreshHarnesses: loadHarnesses,

    hire: async (body: NewAgent): Promise<AgentRecord> => {
      const made = await api<AgentRecord>(need(), "POST", "/agents", body);
      if (made.folder) void loadFolders();
      return made;
    },
    update: async (id: string, patch: AgentPatch): Promise<AgentRecord> => {
      const changed = await api<AgentRecord>(need(), "PATCH", `/agents/${id}`, patch);
      if (patch.folder) void loadFolders();
      return changed;
    },
    /** Where new agents work and the folders chosen lately (for quick picks). */
    loadFolders,
    /** The office's harness: every agent runs on it. */
    loadSetup,
    saveSetup: async (patch: HarnessSetupPatch): Promise<HarnessSetup> => {
      const setup = await api<HarnessSetup>(need(), "PUT", "/settings/harness", patch);
      set({ ...state, setup });
      return setup;
    },
    /** Starts the harness once to see that it runs and signs in, and to read its models. */
    checkSetup: async (): Promise<HarnessCheck> => {
      const checked = await api<HarnessCheck>(need(), "POST", "/settings/harness/check");
      set({ ...state, setup: checked.setup });
      return checked;
    },
    /** How agents answer, for every agent. */
    loadAnswers,
    saveAnswers: async (patch: Partial<AnswerStyle>): Promise<AnswerStyle> => {
      // Shown at once; the backend's answer replaces it.
      if (state.answers) set({ ...state, answers: { ...state.answers, ...patch } });
      const answers = await api<AnswerStyle>(need(), "PUT", "/settings/answers", patch);
      set({ ...state, answers });
      return answers;
    },
    /** The owner's profile, told to every agent. */
    loadProfile,
    saveProfile: async (patch: Partial<Profile>): Promise<Profile> => {
      if (state.profile) set({ ...state, profile: { ...state.profile, ...patch } });
      const profile = await api<Profile>(need(), "PUT", "/settings/profile", patch);
      set({ ...state, profile });
      return profile;
    },
    /** Any other call to the backend, for screens that need one (the office setup's hires). */
    request: <T>(method: string, path: string, body?: unknown): Promise<T> => api<T>(need(), method, path, body),
    loadAccount: () => api<HarnessAccount>(need(), "GET", "/settings/harness/account"),
    setDefaultFolder: async (folder: string): Promise<FolderSettings> => {
      const folders = await api<FolderSettings>(need(), "PUT", "/settings/folders", { defaultFolder: folder });
      set({ ...state, folders });
      return folders;
    },
    fire: (id: string) => api<null>(need(), "DELETE", `/agents/${id}`),
    /**
     * The agent's harness settings. Starts its session when it is not running (a few seconds);
     * with `start` false, only what is already known (nothing changes when nothing is).
     */
    loadOptions: async (id: string, start = true): Promise<AgentOptions> => {
      const answer = await api<AgentOptions>(need(), "GET", `/agents/${id}/options${start ? "" : "?start=false"}`);
      if (answer.options) set({ ...state, options: { ...state.options, [id]: answer.options } });
      return answer;
    },
    setOption: async (id: string, optionId: string, value: string | boolean): Promise<AgentOptions> => {
      const answer = await api<AgentOptions>(need(), "PUT", `/agents/${id}/options/${encodeURIComponent(optionId)}`, { value });
      if (answer.options) set({ ...state, options: { ...state.options, [id]: answer.options } });
      return answer;
    },
    send: (id: string, text: string) => api<{ messageId: string }>(need(), "POST", `/agents/${id}/messages`, { text }),
    cancel: (id: string) => api<unknown>(need(), "POST", `/agents/${id}/cancel`),
    decide: (approvalId: string, decision: Decision, optionId?: string) =>
      api<unknown>(need(), "POST", `/approvals/${approvalId}`, { decision, ...(optionId ? { optionId } : {}) }),
  };
}

export const agentStore = createAgentStore();

export const useAgentStore = (): AgentStoreState => useSyncExternalStore(agentStore.subscribe, agentStore.get);
export const useAgents = (): AgentRecord[] => useAgentStore().agents;
export const useFolders = (): FolderSettings | null => useAgentStore().folders ?? null;
export const useAgent = (id: string | null): AgentRecord | null => {
  const agents = useAgents();
  return useMemo(() => agents.find((a) => a.id === id) ?? null, [agents, id]);
};
export const useConversation = (id: string | null): Conversation => {
  const { conversations } = useAgentStore();
  return (id && conversations[id]) || EMPTY_CONVERSATION;
};
/** Pending approvals: all of them, or one agent's. */
export const useApprovals = (agentId?: string | null): Approval[] => {
  const { approvals } = useAgentStore();
  return useMemo(() => (agentId ? approvals.filter((a) => a.agentId === agentId) : approvals), [approvals, agentId]);
};

// The dev hook's `agents` area (spec dev-mcp): the staff as the office shows them.
registerDevArea("agents", () => {
  const s = agentStore.get();
  return {
    connection: s.connection,
    everConnected: s.everConnected,
    agents: s.agents.map((a) => ({ id: a.id, name: a.name, state: a.state, task: a.currentTask, role: a.role, teamId: a.teamId, departmentId: a.departmentId ?? null })),
    approvals: s.approvals.map((a) => ({ id: a.id, agentId: a.agentId })),
  };
});
