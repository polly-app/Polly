// The voice call on screen (voice mode): the card above a composer (an agent's chat, Home), the
// same card as the office bar (VoiceBar.tsx), and the Talk button. State in words: no dot, glow,
// waveform or pulse.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { hubUi } from "../hubUi";
import { callTime, splitCaption, spokenWords, wordsOf, workText } from "./captionClock";
import { useVoice, type VoiceState, voiceStore } from "./voiceStore";
import "./voice.css";

const live = (v: VoiceState) => v.status !== "off" && v.status !== "error";

/** Re-renders every `ms` while `on`. */
function useTick(ms: number, on: boolean): void {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setN((n) => n + 1), ms);
    return () => window.clearInterval(id);
  }, [ms, on]);
}

/** The card for the call with `agentId`, above its composer. Nothing when there is no such call. */
export function VoiceCard({ agentId }: { agentId: string }) {
  const v = useVoice();
  const mine = v.status !== "off" && v.agentId === agentId;
  // While the card is on screen the office bar steps aside.
  useEffect(() => (mine ? voiceStore.cardShown() : undefined), [mine]);
  if (!mine) return null;
  return <VoiceBody v={v} variant="card" />;
}

/** The card's inside, for the card above a composer and for the bar in the office. */
export function VoiceBody({ v, variant, above }: { v: VoiceState; variant: "card" | "bar"; above?: ReactNode }) {
  const on = live(v);
  useTick(1000, on);
  const failed = v.status === "error";
  const collapsed = v.collapsed && !failed;
  const time = v.startedAt ? callTime(Date.now() - v.startedAt) : "";
  const who = v.status === "connecting" ? `Calling ${v.agentName || "the agent"}` : v.speaker === "you" ? "You" : v.agentName || "Voice";
  return (
    <section className="vc" data-variant={variant} data-collapsed={collapsed || undefined} data-failed={failed || undefined} aria-label={`Voice call with ${v.agentName || "an agent"}`}>
      {above}
      <header className="vc-head">
        {collapsed ? (
          <span className="vc-who">
            On a call with {v.agentName}
            {time && <span className="vc-time"> · {time}</span>}
          </span>
        ) : (
          <span className="vc-who">
            {failed ? "Voice" : who}
            {time && !failed && <span className="vc-time">{time}</span>}
          </span>
        )}
        <span className="vc-gap" />
        {on && <Controls v={v} />}
        {failed && v.errorCode === "no_key" && (
          <button type="button" className="vc-btn" tabIndex={-1} onClick={() => (voiceStore.stop(), hubUi.open("settings"))}>
            Settings
          </button>
        )}
        <button type="button" className="vc-end" tabIndex={-1} onClick={() => voiceStore.stop()} title={failed ? "Dismiss" : "End the call (T)"}>
          {failed ? "Dismiss" : "End"} <kbd className="hub-kbd">T</kbd>
        </button>
      </header>
      {failed ? (
        <p className="vc-work" data-bad="">
          {v.error}
        </p>
      ) : (
        !collapsed && (
          <>
            <Caption v={v} lines={variant === "bar" ? 2 : 0} />
            {(v.work || v.micMuted) && <p className="vc-work">{[workText(v.work), v.micMuted ? "Your mic is off" : ""].filter(Boolean).join(" · ")}</p>}
          </>
        )
      )}
    </section>
  );
}

function Controls({ v }: { v: VoiceState }) {
  return (
    <>
      <button type="button" className="vc-icon" tabIndex={-1} data-off={v.micMuted || undefined} aria-pressed={v.micMuted} onClick={() => voiceStore.muteMic()} title={v.micMuted ? "Mic off: turn it on" : "Turn the mic off"} aria-label={v.micMuted ? "Mic off" : "Mute mic"}>
        <MicGlyph off={v.micMuted} />
      </button>
      <button type="button" className="vc-icon" tabIndex={-1} data-off={v.voiceMuted || undefined} aria-pressed={v.voiceMuted} onClick={() => voiceStore.muteVoice()} title={v.voiceMuted ? "Voice off: turn it on" : "Turn the voice off"} aria-label={v.voiceMuted ? "Voice off" : "Mute voice"}>
        <SpeakerGlyph off={v.voiceMuted} />
      </button>
      <button type="button" className="vc-icon" tabIndex={-1} aria-expanded={!v.collapsed} onClick={() => voiceStore.collapse()} title={v.collapsed ? "Show the call" : "Fold the call"} aria-label={v.collapsed ? "Show the call" : "Collapse"}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
          <path d={v.collapsed ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </>
  );
}

/** The current turn's words: the voice's in step with its audio, words not said yet muted. */
function Caption({ v, lines }: { v: VoiceState; lines: number }) {
  const c = v.caption;
  const speaking = c?.role === "agent" && !c.final;
  // Each frame while the voice speaks, so the words follow the audio.
  const [, setFrame] = useState(0);
  const spoken = useRef(0);
  const text = c?.text ?? "";
  useEffect(() => {
    spoken.current = 0;
  }, [c?.role]);
  const voiceTurn = c?.role === "agent";
  useEffect(() => {
    if (!voiceTurn) return;
    let raf = 0;
    const step = () => {
      setFrame((n) => (n + 1) % 1e6);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [voiceTurn, text]);
  const style = lines ? ({ WebkitLineClamp: lines } as const) : undefined;
  if (!c || !text) {
    const idle = v.status === "connecting" ? "Connecting" : v.status === "speaking" ? "" : "Listening";
    return (
      <p className="vc-caption" data-idle="" style={style}>
        {idle}
      </p>
    );
  }
  if (c.role === "you") {
    return (
      <p className="vc-caption" style={style}>
        {text}
      </p>
    );
  }
  const total = wordsOf(text).length;
  const clock = voiceStore.clock();
  const now = clock ? spokenWords(total, clock.span, clock.now) : total;
  // Never un-say a word when more audio arrives.
  spoken.current = Math.max(spoken.current, c.final && !speaking && !clock?.span ? total : now);
  const { said, ahead } = splitCaption(text, spoken.current);
  return (
    <p className="vc-caption" style={style}>
      {said}
      {ahead && (
        <span className="vc-ahead">
          {said ? " " : ""}
          {ahead}
        </span>
      )}
    </p>
  );
}

function MicGlyph({ off }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      {off && <path d="M4 4l16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}

function SpeakerGlyph({ off }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      {off ? <path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}
    </svg>
  );
}

/** Talk: start a call with this agent, or end the one that is on. */
export function MicButton({ agentId }: { agentId: string }) {
  const v = useVoice();
  const on = v.agentId === agentId && live(v);
  return (
    <button
      type="button"
      className={`hub-mic${on ? " is-live" : ""}`}
      tabIndex={-1}
      aria-pressed={on}
      onClick={() => (on ? voiceStore.stop() : void voiceStore.start(agentId))}
    >
      <MicGlyph />
      {on ? "End" : "Talk"} <kbd className="hub-kbd">T</kbd>
    </button>
  );
}

/**
 * A composer's files during a call with `agentId`: told to the voice as they change, and cleared
 * once the voice sent them with an instruction.
 */
export function useVoiceFiles(agentId: string, att: { ids: string[]; items: { ref: { id: string; name: string } | null }[]; clear(): void }): void {
  const v = useVoice();
  const on = v.agentId === agentId && live(v) && v.status !== "connecting";
  const key = att.ids.join("|");
  const names: string[] = att.items.flatMap((i) => (i.ref && att.ids.includes(i.ref.id) ? [i.ref.name] : []));
  const namesKey = names.join("|");
  useEffect(() => {
    // The ids and names are read through their keys.
    if (on) voiceStore.files(key ? key.split("|") : [], namesKey ? namesKey.split("|") : []);
  }, [on, key, namesKey]);
  const clear = useRef(att.clear);
  clear.current = att.clear;
  const ids = useRef(att.ids);
  ids.current = att.ids;
  useEffect(
    () =>
      voiceStore.onFilesSent((sent) => {
        if (sent.some((id) => ids.current.includes(id))) clear.current();
      }),
    [],
  );
}
