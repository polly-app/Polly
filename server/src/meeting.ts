// The office's one meeting (spec meetings), kept by the office room.
//
// - Anyone joined may start one when none runs; the starter is the host. The host invites more
//   people, lets in someone who asked, hands the role on, or ends it.
// - Who is present is worked out from presence: an invited person whose last state puts them
//   inside the Meeting floor's hall. Each gets the next free seat, spread round the table (`SEAT_ORDER`, never the agent's) while they
//   stay; with all 11 taken they stand.
// - Once the last person leaves the hall the meeting waits 60 s, then ends. That is checked on the office's
//   existing 5 s ghost alarm and on the next connect: no timer of its own.
// - The host leaving the office hands the role to the person present longest, else to the invited
//   person connected longest; with nobody left to take it, the meeting ends.
// - The meeting lives in storage under "meeting" (one put per change). What it keeps between
//   messages (the asks to join, the chat lines, the pacing) is under "meeting:mem". Ending it
//   deletes both.
// - Screens (spec meeting-screens): the view's four `screens`, one share lock each. A claim
//   (`screen-claim { screen }`, from the room's voice path) is granted to someone present when that
//   screen holds no share and fewer shares run than the limit (one, or two with the host's
//   `twoShares`); a board there waits `under` the share and comes back when it ends. Refused, the
//   sender gets the view back unchanged and reads who is sharing from it. A share ends on release,
//   when its holder is no longer present (left the hall, the meeting or the office), on the host's
//   clear, and with the meeting.
// - The agent (spec meeting-agent): the host's page brings its agent into the agent's seat
//   (`meeting-agent`, name and look only) and sends its state in words, its answers and its boards
//   for it. The room never talks to an agent: it keeps the agent's face in the view, the last 200
//   chat lines (the host's backend keeps the record), and each
//   board under `board:<id>` while it is on a screen or waits under a share. An ask is a chat line
//   for everyone and, if "Who can ask" allows it, an `agent-asked` to the host alone. The agent
//   leaves with its host: when the host role moves on, the agent is out.
// - The agent floor (spec meeting-agent-voice): one person at a time may talk to the agent out
//   loud. A claim from someone present is granted when the agent can talk, "Who can ask" allows
//   it and nobody else holds it; refused as busy, the sender gets the floor back and reads who
//   holds it. The floor is kept with the meeting and let go on release, when the holder is no
//   longer present (left the hall or the office), when the agent leaves, and after 60 s (checked
//   on the same 5 s ghost alarm as the grace period: no timer of its own). The host's page writes
//   what was said into the chat: `agent-heard` (a person's spoken question) and `agent-say` with
//   `voice` (the agent's spoken answer).
// - Captions (spec meeting-notes): the host's page sends a `caption` for each line it heard someone
//   present say. The room passes it on and keeps nothing: to the host as `caption-line`, and to
//   everyone present with the host's live captions on; never for someone who stopped captions
//   (`noCaptions`, in the view so the host's page stops hearing them), at most two a second per
//   speaker. "Transcript on" is the host's `transcript` setting, off whenever the agent is out.
// - Notes: the host ending a meeting its agent is in starts the wait for the notes (`endingAt`, up
//   to 60 s, on the same 5 s ghost alarm). The host's `meeting-notes` go to everyone who was
//   present when it ended and is still in the office, then the meeting ends; `meeting-end { now }`
//   or the wait running out ends it without them.

import {
  type AgentFloor,
  floorNow,
  floorVerdict,
  ASK_EVERY_MS,
  askBody,
  asksAgent,
  BOARD_EVERY_MS,
  type BoardPayload,
  CHAT_EVERY_MS,
  CHAT_KEEP,
  type ChatLine,
  CAPTION_EVERY_MS,
  captionVerdict,
  NOTES_WAIT_MS,
  setNoCaptions,
  shownLine,
  HOST_FRAME_MAX,
  liveBoardIds,
  MAX_MESSAGE_BYTES,
  mayAsk,
  onlyHostLine,
  putBoard,
  takeBoard,
  ASK_JOIN_MS,
  claimVerdict,
  clearScreen,
  dropAbsentShares,
  emptySlots,
  endShare,
  moveScreen,
  putShare,
  sameScreens,
  type ScreenNumber,
  type ScreenSlots,
  shareOf,
  inMeetingHall,
  MAX_PEOPLE,
  MEETING_GRACE_MS,
  type MeetingClientMessage,
  type MeetingServerMessage,
  type MeetingView,
  nextHost,
  nextPresent,
  onMeetingFloor,
  type PeerState,
  samePresent,
} from "@polly/net";
import type { RoomStorage } from "./runtime/room";

const KEY = "meeting";
const BOARD_KEY = "board:";
/** The asks, chat and pacing, kept between messages. */
const MEM_KEY = "meeting:mem";
type Mem = { asks: [string, number][]; chat: ChatLine[]; lastSent: [string, number][] };

/** `under`: per screen, a board waiting under a share (kept here only; viewers see `view.screens`). */
type Stored = { view: MeetingView; emptySince: number | null; under: ScreenSlots["under"]; floor?: AgentFloor | null; endedWith?: string[] };

export type MeetingHost = {
  storage: RoomStorage;
  /** People in the office now: id, name and last state. */
  people(): { id: string; name: string; s: PeerState | null }[];
  sendTo(id: string, msg: MeetingServerMessage): void;
  broadcast(msg: MeetingServerMessage): void;
};

const randomHex = (bytes: number): string => {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  let s = "";
  for (const x of b) s += x.toString(16).padStart(2, "0");
  return s;
};

export class OfficeMeeting {
  private stored: Stored | null = null;
  /** Last ask to join per socket. */
  private asks = new Map<string, number>();
  // meeting-agent --------------------------------------------------------------------------------
  /** The last chat lines, oldest first. */
  private chat: ChatLine[] = [];
  /** The boards on screens or waiting under a share, by id (in storage too, `board:<id>`). */
  private boards = new Map<string, BoardPayload>();
  /** When each person last sent an ask, a chat line, and (the host) a board per screen. */
  private lastSent = new Map<string, number>();

  constructor(private readonly host: MeetingHost) {}

  /** The running meeting, for the room and tests. */
  get view(): MeetingView | null {
    return this.stored?.view ?? null;
  }

  /** Reads the stored meeting after a wake. */
  async load(now: number) {
    const st = (await this.host.storage.get<Stored>(KEY)) ?? null;
    // A meeting stored before the screens existed starts with four empty ones.
    if (st) {
      const blank = emptySlots();
      st.view = { ...st.view, screens: st.view.screens ?? blank.screens, twoShares: st.view.twoShares ?? false };
      st.under ??= blank.under;
    }
    if (st) {
      st.view = { ...st.view, agent: st.view.agent ? { ...st.view.agent, voice: st.view.agent.voice ?? false } : null, askPolicy: st.view.askPolicy ?? "everyone", agenda: st.view.agenda ?? [] };
      // meeting-notes
      st.view = { ...st.view, transcript: st.view.transcript ?? false, liveCaptions: st.view.liveCaptions ?? false, noCaptions: st.view.noCaptions ?? [], endingAt: st.view.endingAt ?? null };
      st.floor ??= null;
      const saved = await this.host.storage.list<BoardPayload>({ prefix: BOARD_KEY });
      this.boards = new Map([...saved.values()].map((b) => [b.boardId, b]));
      const mem = await this.host.storage.get<Mem>(MEM_KEY);
      this.asks = new Map(mem?.asks ?? []);
      this.chat = mem?.chat ?? [];
      this.lastSent = new Map(mem?.lastSent ?? []);
    }
    this.stored = st;
    await this.checkGrace(now);
  }

  /** The frame size a person may send: the host's page carries its agent's boards. */
  frameCap(id: string): number {
    return this.stored?.view.hostId === id ? HOST_FRAME_MAX : MAX_MESSAGE_BYTES;
  }

  /** Ends the meeting once the hall has been empty for the grace period; lets go of a floor held too long. */
  async checkGrace(now: number) {
    const st = this.stored;
    if (st && st.emptySince !== null && now - st.emptySince >= MEETING_GRACE_MS) return this.end();
    // meeting-notes: the notes did not come in time.
    if (st && st.view.endingAt !== null && now - st.view.endingAt >= NOTES_WAIT_MS) return this.end();
    this.settleFloor(now);
  }

  /** Who holds the agent floor now, for the room and tests. */
  get floor(): AgentFloor | null {
    return this.stored?.floor ?? null;
  }

  /** A person joined the office: they learn the meeting. */
  welcome(id: string) {
    if (!this.stored) return;
    this.host.sendTo(id, { t: "meeting", m: this.stored.view });
    // meeting-agent: the chat so far and the boards (also those waiting under a share).
    if (this.chat.length) this.host.sendTo(id, { t: "meeting-chat-log", lines: this.chat });
    for (const b of this.boards.values()) this.host.sendTo(id, { t: "board", ...b });
    // meeting-agent-voice: who is talking to the agent.
    if (this.stored.floor) this.host.sendTo(id, { t: "agent-floor", holder: this.stored.floor.holder });
  }

  dropSocket(connId: string) {
    if (this.asks.delete(connId)) this.saveMem();
  }

  /** Keeps the asks, chat and pacing for the next message. */
  private saveMem() {
    if (!this.stored) return;
    void this.host.storage.put<Mem>(MEM_KEY, { asks: [...this.asks], chat: this.chat, lastSent: [...this.lastSent] });
  }

  /** Someone moved (a state message): the present list may change. */
  moved(now: number) {
    if (this.stored) this.refresh(now);
  }

  /** A person left the office. */
  gone(id: string, now: number) {
    const st = this.stored;
    if (!st) return;
    if (st.view.hostId === id) {
      // meeting-notes: a meeting waiting for its host's notes ends without them.
      if (st.view.endingAt !== null) {
        void this.end();
        return;
      }
      const connected = new Set(this.host.people().map((p) => p.id));
      const next = nextHost(st.view, connected);
      if (!next) {
        void this.end();
        return;
      }
      // The agent works for its host: it leaves with them (meeting-agent).
      st.view = { ...st.view, hostId: next, agent: null };
      this.refresh(now, true);
      return;
    }
    this.refresh(now);
  }

  onMessage(connId: string, from: string, name: string, s: PeerState | null, msg: MeetingClientMessage, now: number) {
    const st = this.stored;
    const resend = () => this.host.sendTo(from, { t: "meeting", m: st?.view ?? null });
    const connected = new Set(this.host.people().map((p) => p.id));

    if (msg.t === "meeting-start") {
      if (st) return resend(); // One meeting per office.
      const invited = [from, ...msg.invited.filter((id) => id !== from && connected.has(id))].slice(0, MAX_PEOPLE);
      const blank = emptySlots();
      this.stored = {
        view: { id: randomHex(8), title: msg.title, hostId: from, invited, present: [], startedAt: now, screens: blank.screens, twoShares: false, agent: null, askPolicy: "everyone", agenda: [], transcript: false, liveCaptions: false, noCaptions: [], endingAt: null },
        emptySince: null,
        floor: null,
        under: blank.under,
      };
      this.chat = [];
      this.boards.clear();
      this.refresh(now, true);
      this.saveMem();
      return;
    }
    if (!st) return resend();
    const v = st.view;

    if (msg.t === "meeting-ask-join") {
      // Only from the Meeting floor, only someone not yet invited, once per 10 s per socket.
      if (v.invited.includes(from) || !onMeetingFloor(s)) return resend();
      const last = this.asks.get(connId);
      if (last !== undefined && now - last < ASK_JOIN_MS) return;
      this.asks.set(connId, now);
      this.saveMem();
      this.host.sendTo(v.hostId, { t: "meeting-asked", id: from, name });
      return;
    }

    // meeting-agent: what anyone present may send.
    const present = v.present.some((p) => p.id === from);
    // meeting-notes: stop (or start again) captions from my mic; the host's page reads it in the view.
    if (msg.t === "caption-stop") {
      if (!present && v.hostId !== from) return;
      const noCaptions = setNoCaptions(v.noCaptions, from, msg.on);
      if (JSON.stringify(noCaptions) === JSON.stringify(v.noCaptions)) return;
      st.view = { ...v, noCaptions };
      this.refresh(now, true);
      return;
    }
    if (msg.t === "meeting-chat" || msg.t === "agent-ask") {
      if (!present && v.hostId !== from) return this.note(from, "Join the meeting in the hall to chat.");
      if (!this.paced(`${msg.t === "agent-ask" ? "ask" : "chat"}:${from}`, msg.t === "agent-ask" ? ASK_EVERY_MS : CHAT_EVERY_MS, now)) return this.note(from, msg.t === "agent-ask" ? "One ask every few seconds, please." : "Slow down a little.");
      const agent = v.agent;
      const ask = msg.t === "agent-ask" && agent !== null && asksAgent(msg.text, agent.name);
      if (msg.t === "agent-ask" && !ask) return this.note(from, agent ? `Start an ask with @${agent.name}.` : "No agent is in this meeting.");
      if (ask && v.endingAt !== null) return this.note(from, "The meeting is ending.");
      if (ask && !mayAsk(v.askPolicy, v.hostId, from)) {
        const hostName = this.host.people().find((p) => p.id === v.hostId)?.name ?? "the host";
        return this.note(from, onlyHostLine(agent!.name, hostName));
      }
      const line = this.say({ from, name, text: msg.text, kind: ask ? "ask" : "say" }, now);
      if (ask) this.host.sendTo(v.hostId, { t: "agent-asked", askId: line.id, from, name, text: askBody(msg.text, agent!.name) || msg.text });
      return;
    }
    // meeting-agent-voice: the agent floor.
    if (msg.t === "agent-floor-claim") {
      this.refresh(now);
      const verdict = floorVerdict(v, st.floor ?? null, from);
      if (verdict.ok) {
        // Claiming it again keeps the time it was first taken (the 60 s cap is per hold).
        if (st.floor?.holder !== from) this.setFloor({ holder: from, since: now });
        return;
      }
      if (verdict.why === "busy") return this.host.sendTo(from, { t: "agent-floor", holder: verdict.holder });
      if (verdict.why === "policy") return this.note(from, onlyHostLine(v.agent!.name, this.host.people().find((p) => p.id === v.hostId)?.name ?? "the host"));
      return this.note(from, verdict.why === "absent" ? "Take a seat in the meeting to talk to the agent." : verdict.why === "no-voice" ? "Agent voice needs a Gemini key in the host's Settings." : "No agent is in this meeting.");
    }
    if (msg.t === "agent-floor-release") {
      if (st.floor?.holder === from) this.setFloor(null);
      return;
    }
    if (msg.t === "suggest-context") {
      if (from === v.hostId || !present) return;
      if (!this.paced(`suggest:${from}`, ASK_EVERY_MS, now)) return;
      this.host.sendTo(v.hostId, { t: "context-suggested", from, name, note: msg.note, at: now });
      return this.note(from, "Sent to the host.");
    }

    // Everything else is the host's.
    if (v.hostId !== from) return resend();
    switch (msg.t) {
      case "meeting-invite": {
        const add = msg.ids.filter((id) => connected.has(id) && !v.invited.includes(id));
        if (!add.length) return resend();
        st.view = { ...v, invited: [...v.invited, ...add].slice(0, MAX_PEOPLE) };
        this.refresh(now, true);
        return;
      }
      case "meeting-let-in": {
        if (!connected.has(msg.id) || v.invited.includes(msg.id) || v.invited.length >= MAX_PEOPLE) return resend();
        st.view = { ...v, invited: [...v.invited, msg.id] };
        this.refresh(now, true);
        return;
      }
      case "meeting-host": {
        if (v.endingAt !== null) return resend();
        if (msg.id === from || !v.present.some((p) => p.id === msg.id) || !connected.has(msg.id)) return resend();
        // The agent leaves with the host who brought it (meeting-agent).
        st.view = { ...v, hostId: msg.id, agent: null };
        this.refresh(now, true);
        return;
      }
      case "meeting-end": {
        // meeting-notes: with an agent in, the meeting waits for the notes (once).
        if (v.agent && !msg.now && v.endingAt === null) {
          st.view = { ...v, endingAt: now };
          st.endedWith = v.present.map((p) => p.id);
          this.refresh(now, true);
          return;
        }
        void this.end();
        return;
      }
      case "screen-clear":
        return this.setSlots(clearScreen(this.slots(), msg.screen), now, resend);
      case "screen-move":
        return this.setSlots(moveScreen(this.slots(), msg.from, msg.to), now, resend);
      case "meeting-settings": {
        const twoShares = msg.twoShares ?? v.twoShares;
        const askPolicy = msg.askPolicy ?? v.askPolicy;
        // meeting-notes: the transcript runs only while the agent is in.
        const transcript = (msg.transcript ?? v.transcript) && v.agent !== null;
        const liveCaptions = msg.liveCaptions ?? v.liveCaptions;
        if (v.twoShares === twoShares && v.askPolicy === askPolicy && v.transcript === transcript && v.liveCaptions === liveCaptions) return resend();
        // Turning two shares off leaves both running; the limit holds for the next claim.
        st.view = { ...v, twoShares, askPolicy, transcript, liveCaptions };
        this.refresh(now, true);
        return;
      }
      // meeting-agent, the host's page for its agent:
      case "meeting-agent": {
        const agent = msg.agent ? { name: msg.agent.name, look: msg.agent.look, words: msg.agent.name === v.agent?.name ? v.agent.words : "", voice: msg.agent.voice === true } : null;
        if (JSON.stringify(agent) === JSON.stringify(v.agent)) return resend();
        st.view = { ...v, agent, transcript: agent ? v.transcript : false };
        this.refresh(now, true);
        return;
      }
      case "agent-state": {
        if (!v.agent || v.agent.words === msg.words) return;
        // Kept in the view for joiners, sent on its own (no view broadcast for a word).
        st.view = { ...v, agent: { ...v.agent, words: msg.words } };
        void this.host.storage.put(KEY, st);
        this.host.broadcast({ t: "agent-state", words: msg.words });
        return;
      }
      case "agent-say": {
        if (!v.agent) return;
        this.say({ from: "agent", name: v.agent.name, text: msg.text, kind: "agent", askId: msg.askId || undefined, ...(msg.voice ? { voice: true as const } : {}) }, now);
        return;
      }
      case "agent-heard": {
        // A spoken question, from someone present (or the host), in their own name.
        if (!v.agent || !(v.present.some((p) => p.id === msg.from) || msg.from === v.hostId)) return;
        const name = this.host.people().find((p) => p.id === msg.from)?.name;
        if (!name) return;
        this.say({ from: msg.from, name, text: msg.text, kind: "ask", voice: true }, now);
        return;
      }
      case "ask-status":
        this.host.broadcast({ t: "ask-status", askId: msg.askId, status: msg.status });
        return;
      case "board-put": {
        if (!this.paced(`board:${msg.screen}`, BOARD_EVERY_MS, now)) return this.note(from, `Screen ${msg.screen} changed a moment ago. Try again.`);
        const { t: _t, ...board } = msg;
        this.boards.set(board.boardId, board);
        void this.host.storage.put(BOARD_KEY + board.boardId, board);
        this.host.broadcast({ t: "board", ...board });
        return this.setSlots(putBoard(this.slots(), msg.screen, { kind: "board", boardId: board.boardId, title: board.title }), now, () => {});
      }
      case "board-clear":
        return this.setSlots(takeBoard(this.slots(), msg.screen), now, () => {});
      // meeting-notes, the host's page:
      case "caption": {
        const verdict = captionVerdict(v, from, msg.speaker, msg.at, now);
        if (!verdict.ok || !this.paced(`caption:${msg.speaker}`, CAPTION_EVERY_MS, now)) return;
        const name = this.host.people().find((p) => p.id === msg.speaker)?.name;
        if (!name) return;
        const line = { t: "caption-line" as const, speaker: msg.speaker, name, text: msg.text, at: verdict.at };
        if (!v.liveCaptions) return this.host.sendTo(v.hostId, line);
        for (const id of new Set([v.hostId, ...v.present.map((p) => p.id)])) this.host.sendTo(id, line);
        return;
      }
      case "meeting-notes": {
        if (v.endingAt === null) return;
        const connected = new Set(this.host.people().map((p) => p.id));
        const agentName = v.agent?.name ?? "";
        for (const id of new Set([v.hostId, ...(st.endedWith ?? []), ...v.present.map((p) => p.id)])) {
          if (connected.has(id)) this.host.sendTo(id, { t: "meeting-notes", title: msg.title, notes: msg.notes, by: agentName });
        }
        void this.end();
        return;
      }
      case "agent-shown": {
        if (!v.agent) return;
        const hostName = this.host.people().find((p) => p.id === from)?.name ?? "The host";
        this.say({ from, name: hostName, text: shownLine(hostName, msg.screen), kind: "note" }, now);
        return;
      }
      case "meeting-brief": {
        if (v.title === msg.title && JSON.stringify(v.agenda) === JSON.stringify(msg.agenda)) return;
        st.view = { ...v, title: msg.title, agenda: msg.agenda };
        this.refresh(now, true);
        return;
      }
    }
  }

  // --- The agent (spec meeting-agent) ----------------------------------------------------------

  /** A chat line to everyone, kept (the last `CHAT_KEEP`). */
  private say(line: Omit<ChatLine, "id" | "at">, now: number): ChatLine {
    const full: ChatLine = { ...line, id: randomHex(5), at: now };
    if (full.askId === undefined) delete full.askId;
    if (full.kind === "ask") full.askId = full.id;
    this.chat.push(full);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
    this.saveMem();
    this.host.broadcast({ t: "meeting-chat-line", line: full });
    return full;
  }

  /** A new floor (or none): kept with the meeting and sent to everyone. */
  private setFloor(next: AgentFloor | null) {
    const st = this.stored;
    if (!st || JSON.stringify(st.floor ?? null) === JSON.stringify(next)) return;
    st.floor = next;
    void this.host.storage.put(KEY, st);
    this.host.broadcast({ t: "agent-floor", holder: next?.holder ?? null });
  }

  /** Lets go of the floor when its holder left, the agent went, or it was held too long. */
  private settleFloor(now: number) {
    const st = this.stored;
    if (st?.floor && floorNow(st.view, st.floor, now) === null) this.setFloor(null);
  }

  private note(to: string, text: string) {
    this.host.sendTo(to, { t: "meeting-note", text });
  }

  /** True (and counted) when `key` last went at least `every` ms ago. */
  private paced(key: string, every: number, now: number): boolean {
    const last = this.lastSent.get(key);
    if (last !== undefined && now - last < every) return false;
    this.lastSent.set(key, now);
    this.saveMem();
    return true;
  }

  /** Boards no screen shows and none waits for leave storage. */
  private dropLooseBoards() {
    const st = this.stored;
    const live = st ? liveBoardIds({ screens: st.view.screens, under: st.under }) : new Set<string>();
    for (const id of [...this.boards.keys()]) {
      if (live.has(id)) continue;
      this.boards.delete(id);
      void this.host.storage.delete(BOARD_KEY + id);
    }
  }

  // --- Screens (spec meeting-screens) ---------------------------------------------------------

  /** True when a claim with no screen named is the meeting's: the sender is present in it. */
  claimsHere(id: string): boolean {
    return !!this.stored?.view.present.some((p) => p.id === id);
  }

  /** `screen-claim`: granted (broadcast) or refused (the view back to the sender). */
  claim(from: string, screen: ScreenNumber | undefined, now: number) {
    const st = this.stored;
    if (!st) return this.host.sendTo(from, { t: "meeting", m: null });
    // Present is worked out from presence: bring it up to date before judging.
    this.refresh(now);
    const verdict = claimVerdict(st.view, from, screen);
    if (!verdict.ok) return this.host.sendTo(from, { t: "meeting", m: st.view });
    this.setSlots(putShare(this.slots(), verdict.screen, from), now, () => {});
  }

  /** `screen-release`: ends the sender's share on that screen (or wherever it is, with no screen). True when it was one. */
  release(from: string, screen: ScreenNumber | undefined): boolean {
    const st = this.stored;
    if (!st) return false;
    const mine = shareOf(st.view.screens, from);
    if (!mine || (screen && screen !== mine)) return false;
    this.setSlots(endShare(this.slots(), mine), Date.now(), () => {});
    return true;
  }

  private slots(): ScreenSlots {
    const st = this.stored!;
    return { screens: st.view.screens, under: st.under };
  }

  /** New screens: saved and broadcast, or `unchanged` when nothing moved. */
  private setSlots(next: ScreenSlots, now: number, unchanged: () => void) {
    const st = this.stored;
    if (!st) return;
    if (sameScreens(next.screens, st.view.screens) && JSON.stringify(next.under) === JSON.stringify(st.under)) return unchanged();
    st.view = { ...st.view, screens: next.screens };
    st.under = next.under;
    this.refresh(now, true);
  }

  /** Works out who is present; saves and broadcasts when anything changed (or `changed` says so). */
  private refresh(now: number, changed = false) {
    const st = this.stored;
    if (!st) return;
    const inHall = new Set(this.host.people().filter((p) => inMeetingHall(p.s)).map((p) => p.id));
    const was = st.view.present.length;
    const present = nextPresent(st.view, inHall, now);
    if (!samePresent(present, st.view.present)) {
      st.view = { ...st.view, present };
      changed = true;
    }
    // Shares by people no longer present end (meeting-screens).
    const slots = dropAbsentShares({ screens: st.view.screens, under: st.under }, new Set(present.map((p) => p.id)));
    if (!sameScreens(slots.screens, st.view.screens)) {
      st.view = { ...st.view, screens: slots.screens };
      st.under = slots.under;
      changed = true;
    }
    // The wait starts when the last person leaves the hall (not before anyone has come in).
    const emptySince = present.length > 0 ? null : was > 0 ? now : st.emptySince;
    if (emptySince !== st.emptySince) {
      st.emptySince = emptySince;
      changed = true;
    }
    // No agent, no transcript (meeting-notes).
    if (!st.view.agent && st.view.transcript) {
      st.view = { ...st.view, transcript: false };
      changed = true;
    }
    // The floor goes with its holder and with the agent (meeting-agent-voice).
    if (st.floor && floorNow(st.view, st.floor, now) === null) {
      st.floor = null;
      if (!changed) void this.host.storage.put(KEY, st);
      this.host.broadcast({ t: "agent-floor", holder: null });
    }
    if (!changed) return;
    void this.host.storage.put(KEY, st);
    this.host.broadcast({ t: "meeting", m: st.view });
    this.dropLooseBoards();
  }

  private async end() {
    if (!this.stored) return;
    this.stored = null;
    this.asks.clear();
    this.chat = [];
    this.lastSent.clear();
    const boards = [...this.boards.keys()].map((id) => BOARD_KEY + id);
    this.boards.clear();
    await this.host.storage.delete([KEY, MEM_KEY, ...boards]);
    this.host.broadcast({ t: "meeting", m: null });
  }
}
