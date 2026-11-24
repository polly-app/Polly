// Meetings (spec meetings): the tablet's Meetings section, the HUD's cards and panel, and the
// director in the canvas. The room's messages are wired when meetingApi.ts loads; the host's agent
// (spec meeting-agent) through agentBridge.ts.

import { registerHubSlot } from "../hub/slots";
import { startAgentBridge } from "./agentBridge";
import { startCaptions } from "./captions";
import { startAgentFloor } from "./agentFloor";
import { debugAgentVoice, startAgentVoiceHost } from "./agentVoiceHost";
import "./meetingApi";
import { MeetingsSection } from "./MeetingsSection";
import { registerBoardView } from "./ScreenHud";
import { FullBoard } from "./screens/FullBoard";

registerHubSlot("meetings", MeetingsSection);
registerBoardView((p) => <FullBoard boardId={p.boardId} title={p.title} />);
// meeting-agent: on the host's page, the bridge between the office room and the host's backend.
startAgentBridge();
// meeting-agent-voice: hold T to talk to the agent; on the host's page, its voice.
startAgentFloor();
startAgentVoiceHost();
// meeting-notes: on the host's page, captions from each person's mic while the transcript is on.
startCaptions();

export { MeetingDirector } from "./MeetingDirector";
export { MeetingHud } from "./MeetingHud";

// Dev only: lets a test driver (headless Chrome over CDP) start, join and inspect meetings, as
// `__explore` and `__interior` do for walking and floors. Dropped from production builds.
if (import.meta.env.DEV && typeof window !== "undefined") {
  void Promise.all([import("./meetingStore"), import("./meetingApi"), import("./joinMeeting"), import("../multiplayer/session"), import("../voice/lkSession"), import("../voice/voiceRoomStore"), import("../characters/store"), import("../explore/Explorer"), import("./DiscStress"), import("./captions"), import("./notesStore")]).then(
    ([store, api, join, session, lk, room, characters, explorer, stress, captions, notes]) => {
      (window as unknown as { __meeting?: unknown }).__meeting = {
        store: store.meetingStore,
        api: api.meetingApi,
        join: join.joinMeeting,
        takeSeat: join.takeSeat,
        presence: session.presence,
        createOffice: (name: string) => session.createOffice(name, { avatar: characters.characterStore.get().user.avatar }),
        joinOffice: (code: string, name: string) => session.join(code, name, { avatar: characters.characterStore.get().user.avatar }),
        voice: { room: room.voiceRoom, toggleCamera: lk.toggleCamera, toggleMute: lk.toggleMute, debug: lk.debugVoice, media: room.media },
        characters: characters.characterStore,
        peers: session.peers,
        motion: explorer.playerMotion,
        control: explorer.playerControl,
        stress: stress.stressDiscs,
        agentVoice: debugAgentVoice,
        captions: { stats: captions.captionStats, setHearer: captions.setHearer, wanted: captions.wanted },
        notes: notes.notesStore,
      };
    },
  );
}
