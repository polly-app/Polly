// Meeting messages over the presence socket: what the room says goes into the meeting store, and
// the tablet's and HUD's buttons send through here. Wired once, when this module loads.

import { type AskPolicy, type AskStatus, type BoardPayload, type MeetingClientMessage, parseMeetingServerMessage, type ScreenNumber } from "../../shared/net";
import { extraHandlers, presence, savedName, sendExtra } from "../multiplayer/session";
import { addBoard, addLine, agentRoom, forMeeting, setLog, setStatus } from "./agentStore";
import { applyAsk, applyView, meetingStore } from "./meetingStore";
import { addCaption, notesStore } from "./notesStore";

/** Listeners for caption lines the room passed back (the host's bridge writes them to the record). */
export const captionListeners = new Set<(line: { speaker: string; name: string; text: string; at: number }) => void>();

/** Listeners for asks to my agent (the host's bridge, agentBridge.ts). */
export const askListeners = new Set<(ask: { askId: string; from: string; name: string; text: string }) => void>();

let wired = false;

/** Listens to the room. Safe to call more than once. */
export function wireMeeting(): void {
  if (wired) return;
  wired = true;
  extraHandlers.add((raw) => {
    const msg = parseMeetingServerMessage(raw);
    if (!msg) return;
    const s = meetingStore.get();
    const a = agentRoom.get();
    switch (msg.t) {
      case "meeting": {
        // meeting-notes: present when the host ended it, I wait for the notes.
        const me = presence.get().selfId;
        const n = notesStore.get();
        if (msg.m?.endingAt != null && msg.m.agent && me && (msg.m.present.some((p) => p.id === me) || msg.m.hostId === me) && n.waitingFor?.meetingId !== msg.m.id) {
          const nameOf = (id: string) => (id === me ? savedName() || "You" : (presence.get().people.find((p) => p.id === id)?.name ?? "Someone"));
          const people = msg.m.present.map((p) => nameOf(p.id));
          notesStore.set({ waitingFor: { meetingId: msg.m.id, title: msg.m.title, agent: msg.m.agent.name, since: Date.now(), people, startedAt: msg.m.startedAt }, notes: null, folded: false });
        }
        meetingStore.set(applyView(s, msg.m));
        agentRoom.set(forMeeting(a, msg.m?.id ?? null));
        return;
      }
      case "meeting-asked":
        meetingStore.set(applyAsk(s, { id: msg.id, name: msg.name, at: Date.now() }));
        return;
      // meeting-agent
      case "meeting-chat-line":
        agentRoom.set(addLine(a, msg.line, msg.line.from === presence.get().selfId));
        return;
      case "meeting-chat-log":
        agentRoom.set(setLog(a, msg.lines));
        return;
      case "agent-state":
        if (s.view?.agent) meetingStore.set({ view: { ...s.view, agent: { ...s.view.agent, words: msg.words } } });
        return;
      case "ask-status":
        agentRoom.set(setStatus(a, msg.askId, msg.status));
        return;
      case "board": {
        const { t: _t, ...board } = msg;
        agentRoom.set(addBoard(a, board));
        return;
      }
      case "meeting-note":
        agentRoom.set({ note: msg.text });
        return;
      case "context-suggested":
        agentRoom.set({ suggestions: [...a.suggestions.filter((x) => x.from !== msg.from), { from: msg.from, name: msg.name, note: msg.note, at: msg.at }].slice(-12) });
        return;
      case "agent-asked":
        askListeners.forEach((l) => l({ askId: msg.askId, from: msg.from, name: msg.name, text: msg.text }));
        return;
      // meeting-notes
      case "caption-line": {
        const id = s.view?.id;
        if (!id) return;
        const { t: _t, ...line } = msg;
        notesStore.set(addCaption(notesStore.get(), id, line));
        captionListeners.forEach((l) => l(line));
        return;
      }
      case "meeting-notes": {
        const n = notesStore.get();
        const meetingId = n.waitingFor?.meetingId ?? s.view?.id ?? "";
        notesStore.set({ notes: { meetingId, title: msg.title, markdown: msg.notes, by: msg.by, at: Date.now(), people: n.waitingFor?.people ?? [], startedAt: n.waitingFor?.startedAt ?? 0 }, waitingFor: null, folded: false });
        return;
      }
      // meeting-agent-voice
      case "agent-floor":
        if (msg.holder !== a.floor) agentRoom.set({ floor: msg.holder, floorAt: Date.now() });
        return;
    }
  });
  // Every welcome (a first join or a reconnect) starts from no meeting: the room sends the running
  // one right after, so one that ended while the socket was down does not linger.
  let was = presence.get().status;
  presence.subscribe(() => {
    const now = presence.get().status;
    if (now !== was && (now === "live" || now === "idle" || now === "refused")) {
      meetingStore.set(applyView(meetingStore.get(), null));
      agentRoom.set(forMeeting(agentRoom.get(), null));
    }
    was = now;
  });
}

const send = (msg: MeetingClientMessage): boolean => sendExtra(msg);

export const meetingApi = {
  start: (title: string, invited: string[]) => send({ t: "meeting-start", title, invited }),
  invite: (ids: string[]) => ids.length > 0 && send({ t: "meeting-invite", ids }),
  askJoin: () => {
    if (!send({ t: "meeting-ask-join" })) return false;
    meetingStore.set({ askedAt: Date.now() });
    return true;
  },
  letIn: (id: string) => {
    meetingStore.set({ asks: meetingStore.get().asks.filter((a) => a.id !== id) });
    return send({ t: "meeting-let-in", id });
  },
  /** The host waves an ask off; nothing goes to the room (the person may ask again later). */
  notNow: (id: string) => meetingStore.set({ asks: meetingStore.get().asks.filter((a) => a.id !== id) }),
  handTo: (id: string) => send({ t: "meeting-host", id }),
  end: () => send({ t: "meeting-end" }),
  // meeting-screens, the host's: end a share or remove a board, swap two screens, allow two shares.
  clearScreen: (screen: ScreenNumber) => send({ t: "screen-clear", screen }),
  moveScreen: (from: ScreenNumber, to: ScreenNumber) => from !== to && send({ t: "screen-move", from, to }),
  setTwoShares: (twoShares: boolean) => send({ t: "meeting-settings", twoShares }),
  // meeting-agent: anyone present chats and asks; a guest suggests context to the host.
  chat: (text: string) => send({ t: "meeting-chat", text }),
  ask: (text: string) => send({ t: "agent-ask", text }),
  suggest: (note: string) => send({ t: "suggest-context", note }),
  // ...and the host's page, for its agent (agentBridge.ts and the brief).
  setAskPolicy: (askPolicy: AskPolicy) => send({ t: "meeting-settings", askPolicy }),
  bringAgent: (agent: { name: string; look: string; voice?: boolean } | null) => send({ t: "meeting-agent", agent }),
  agentState: (words: string) => send({ t: "agent-state", words }),
  agentSay: (text: string, askId: string, voice = false) => send(voice ? { t: "agent-say", text, askId, voice: true } : { t: "agent-say", text, askId }),
  askStatus: (askId: string, status: AskStatus) => send({ t: "ask-status", askId, status }),
  putBoard: (board: BoardPayload) => send({ t: "board-put", ...board }),
  clearBoard: (screen: ScreenNumber) => send({ t: "board-clear", screen }),
  brief: (title: string, agenda: string[]) => send({ t: "meeting-brief", title, agenda }),
  // meeting-agent-voice: anyone present takes and lets go of the agent floor; the host's page
  // writes a person's spoken question into the chat.
  claimFloor: () => send({ t: "agent-floor-claim" }),
  releaseFloor: () => send({ t: "agent-floor-release" }),
  heard: (from: string, text: string) => send({ t: "agent-heard", from, text }),
  // meeting-notes: anyone present stops (or resumes) captions from their mic; the host's page
  // sends what it heard, its settings, the notes at the end and the line for a still.
  stopCaptions: (on: boolean) => send({ t: "caption-stop", on }),
  caption: (speaker: string, text: string, at: number) => send({ t: "caption", speaker, text, at }),
  setTranscript: (transcript: boolean) => send({ t: "meeting-settings", transcript }),
  setLiveCaptions: (liveCaptions: boolean) => send({ t: "meeting-settings", liveCaptions }),
  notes: (title: string, notes: string) => send({ t: "meeting-notes", title, notes }),
  endNow: () => send({ t: "meeting-end", now: true }),
  shown: (screen: ScreenNumber) => send({ t: "agent-shown", screen }),
  dismissSuggestion: (from: string) => agentRoom.set({ suggestions: agentRoom.get().suggestions.filter((x) => x.from !== from) }),
};

wireMeeting();
