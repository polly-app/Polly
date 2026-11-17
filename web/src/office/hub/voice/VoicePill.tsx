// The voice conversation, on screen: a pill that says who the user is talking to and what the
// voice layer is doing, and the microphone button used in chats.

import { hubUi } from "../hubUi";
import { useVoice, voiceStore, type VoiceStatus } from "./voiceStore";

const LABEL: Record<VoiceStatus, string> = {
  off: "",
  connecting: "Connecting",
  listening: "Listening",
  thinking: "Passing it on",
  speaking: "Speaking",
  error: "Voice",
};

export function VoicePill() {
  const voice = useVoice();
  if (voice.status === "off") return null;
  const failed = voice.status === "error";
  return (
    <div className="hub-voice" data-status={voice.status} role="status">
      <span className="hub-voice-dot" aria-hidden />
      <span className="hub-voice-text">
        {failed ? voice.error : `${LABEL[voice.status]}${voice.agentName ? ` · ${voice.agentName}` : ""}`}
        {!failed && (voice.said || voice.heard) && <span className="hub-voice-line">{voice.status === "speaking" ? voice.said : voice.heard}</span>}
      </span>
      {failed && voice.errorCode === "no_key" && (
        <button type="button" className="hub-voice-btn" tabIndex={-1} onClick={() => (voiceStore.stop(), hubUi.open("settings"))}>
          Settings
        </button>
      )}
      <button type="button" className="hub-voice-btn" tabIndex={-1} onClick={() => voiceStore.stop()}>
        {failed ? "Dismiss" : "End"} <kbd className="hub-kbd">T</kbd>
      </button>
    </div>
  );
}

export function MicButton({ agentId }: { agentId: string }) {
  const voice = useVoice();
  const live = voice.agentId === agentId && voice.status !== "off" && voice.status !== "error";
  return (
    <button type="button" className={`hub-mic${live ? " is-live" : ""}`} tabIndex={-1} aria-pressed={live} onClick={() => (live ? voiceStore.stop() : void voiceStore.start(agentId))}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
        <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
        <path d="M6 11a6 6 0 0 0 12 0M12 17v4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {live ? "End" : "Talk"} <kbd className="hub-kbd">T</kbd>
    </button>
  );
}
