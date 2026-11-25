// A phone call in the agent's chat, from the brief to the result. Before the call: the brief the
// voice assistant gets (editable), Cancel, Edit and Call now; with calling not set up, the setup
// right in the card. On the call: a timer, the live transcript, Take over and End call. After:
// what came of it (what was agreed, the reference, what is left to do), the summary and the
// transcript. The call itself comes from the calls store; the chat's copy of the card is the
// fallback when it is not loaded.

import { useEffect, useRef, useState } from "react";
import { callsStore, useCalls } from "./callsStore";
import { clock, GLYPH, Glyph, OUTCOME_WORD, PhoneGlyph, sayNumber, statusLine, useElapsed } from "./look";
import { PhoneSetup } from "./PhoneSetup";
import type { Brief, Call, CallCardData, Line } from "./types";
import { ON, OPEN } from "./types";
import "./calls.css";

export function CallCard({ card }: { card: CallCardData }) {
  const { calls } = useCalls();
  useEffect(() => callsStore.start(), []);
  const call = calls[card.callId];
  if (!call) return <CallSnapshot card={card} />;
  return <CallView call={call} />;
}

/** The chat's own copy, while the call is not loaded (or from before a restart). */
function CallSnapshot({ card }: { card: CallCardData }) {
  const status = card.status ?? "waiting";
  const line = statusLine({ status, result: card.outcome ? { outcome: card.outcome, summary: "", agreed: "", reference: "", followUp: "", answers: "" } : null, error: "", endedBy: "" });
  return (
    <section className="cl-card" aria-label={card.title}>
      <Head callee={card.callee ?? card.title} to={card.to ?? ""} word={line.word} tone={line.tone} />
      <p className="cl-goal">{card.note}</p>
      {card.summary && <p className="cl-summary">{card.summary}</p>}
    </section>
  );
}

function Head({ callee, to, word, tone, who, timer }: { callee: string; to: string; word: string; tone: string; who?: string; timer?: string }) {
  return (
    <header className="cl-head">
      <span className="cl-icon" data-tone={tone}>
        <PhoneGlyph size={17} />
      </span>
      <span className="cl-head-text">
        <span className="cl-label">{who ? `Phone call · ${who}` : "Phone call"}</span>
        <b className="cl-callee">{callee}</b>
        {to && <span className="cl-number">{sayNumber(to)}</span>}
      </span>
      <span className="cl-status" data-tone={tone}>
        {word}
        {timer && <span className="cl-timer">{timer}</span>}
      </span>
    </header>
  );
}

export function CallView({ call }: { call: Call }) {
  const { setup } = useCalls();
  const line = statusLine(call);
  const live = call.status === "live" || call.status === "ringing";
  const elapsed = useElapsed(call.answeredAt || call.startedAt, live);
  const timer = call.status === "live" && call.answeredAt ? clock(elapsed) : call.status === "done" && call.duration ? clock(call.duration) : undefined;
  const lang = call.brief.language && setup?.languages[call.brief.language];
  return (
    <section className="cl-card" data-status={call.status} aria-label={`Phone call to ${call.brief.callee}`}>
      <Head callee={call.brief.callee} to={call.brief.to} word={line.word} tone={line.tone} who={call.agentName || undefined} timer={timer} />
      {OPEN.includes(call.status) ? (
        <BriefStage call={call} language={lang || ""} />
      ) : ON.includes(call.status) ? (
        <CallLive call={call} />
      ) : (
        <CallEnded call={call} />
      )}
    </section>
  );
}

// --- Before the call ---------------------------------------------------------------------------

const ROWS: [keyof Brief, string][] = [
  ["details", "Details it can use"],
  ["flexibility", "Can accept"],
  ["neverAgreeTo", "Won't agree to"],
  ["mayShare", "May share about you"],
];

function BriefStage({ call, language }: { call: Call; language: string }) {
  const { setup } = useCalls();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Brief>(call.brief);
  const [busy, setBusy] = useState<"" | "call" | "cancel" | "save">("");
  const [error, setError] = useState("");
  const b = call.brief;
  const needsSetup = call.status === "needs_setup" && !setup?.ready;
  const run = async (kind: typeof busy, work: () => Promise<string>) => {
    setBusy(kind);
    setError("");
    const why = await work();
    setBusy("");
    if (why) setError(why);
    return !why;
  };
  const changed = (Object.keys(draft) as (keyof Brief)[]).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(b[k]));
  const patch = Object.fromEntries(changed.map((k) => [k, draft[k]])) as Partial<Brief>;

  return (
    <>
      {editing ? (
        <BriefEditor draft={draft} onChange={setDraft} languages={setup?.languages ?? {}} />
      ) : (
        <div className="cl-brief">
          <p className="cl-goal">{b.goal}</p>
          <dl className="cl-rows">
            {ROWS.map(([k, label]) =>
              b[k] ? (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>{String(b[k])}</dd>
                </div>
              ) : null,
            )}
            {b.questions.length > 0 && (
              <div>
                <dt>Find out</dt>
                <dd>
                  <ul className="cl-questions">
                    {b.questions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
            {b.opening && (
              <div>
                <dt>Opens with</dt>
                <dd className="cl-quote">“{b.opening}”</dd>
              </div>
            )}
            {(language || b.shareCallback) && (
              <div>
                <dt>Also</dt>
                <dd>{[language && `Speaks ${language}`, b.shareCallback && "May give your number to call back"].filter(Boolean).join(" · ")}</dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {needsSetup ? (
        <div className="cl-setup">
          <p className="cl-setup-lead">
            <b>Calling is not set up yet.</b> Add your ElevenLabs key and a Twilio number once; every call after that only needs your approval.
          </p>
          <PhoneSetup compact />
        </div>
      ) : (
        <p className="cl-promise">
          <Glyph d={GLYPH.lock} />
          It says it is an AI assistant calling for {setup?.callerName || "you"}, and never gives out card numbers, passwords or codes.
        </p>
      )}

      {(error || call.error) && <p className="cl-error">{error || call.error}</p>}

      <footer className="cl-foot">
        <span className="cl-said">{setup?.ready && setup.fromNumber ? `From ${sayNumber(setup.fromNumber)}${setup.voiceName ? ` · ${setup.voiceName}` : ""}` : ""}</span>
        {editing ? (
          <>
            <button
              type="button"
              className="cl-btn"
              data-kind="quiet"
              tabIndex={-1}
              onClick={() => {
                setDraft(call.brief);
                setEditing(false);
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className="cl-btn"
              data-kind="primary"
              tabIndex={-1}
              disabled={busy !== "" || changed.length === 0}
              onClick={() => void run("save", () => callsStore.edit(call.id, patch)).then((ok) => ok && setEditing(false))}
            >
              {busy === "save" ? "Saving…" : "Save brief"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="cl-btn" data-kind="quiet" tabIndex={-1} disabled={busy !== ""} onClick={() => void run("cancel", () => callsStore.cancel(call.id))}>
              {busy === "cancel" ? "Cancelling…" : "Cancel"}
            </button>
            <button
              type="button"
              className="cl-btn"
              tabIndex={-1}
              disabled={busy !== ""}
              onClick={() => {
                setDraft(call.brief);
                setEditing(true);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className="cl-btn"
              data-kind="call"
              tabIndex={-1}
              disabled={busy !== "" || !setup?.ready}
              title={setup?.ready ? undefined : "Set up calling first"}
              onClick={() => void run("call", () => callsStore.approve(call.id))}
            >
              <PhoneGlyph size={14} />
              {busy === "call" ? "Calling…" : "Call now"}
            </button>
          </>
        )}
      </footer>
    </>
  );
}

function BriefEditor({ draft, onChange, languages }: { draft: Brief; onChange(b: Brief): void; languages: Record<string, string> }) {
  const set = (patch: Partial<Brief>) => onChange({ ...draft, ...patch });
  const area = (k: keyof Brief, label: string, rows = 2, hint = "") => (
    <label className="cl-field">
      <span>{label}</span>
      <textarea rows={rows} value={String(draft[k] ?? "")} placeholder={hint} onChange={(e) => set({ [k]: e.target.value } as Partial<Brief>)} />
    </label>
  );
  return (
    <div className="cl-editor">
      <div className="cl-two">
        <label className="cl-field">
          <span>Calling</span>
          <input value={draft.callee} onChange={(e) => set({ callee: e.target.value })} />
        </label>
        <label className="cl-field">
          <span>Number</span>
          <input value={draft.to} spellCheck={false} onChange={(e) => set({ to: e.target.value })} />
        </label>
      </div>
      {area("goal", "Goal", 2)}
      {area("details", "Details it can use", 2, "The name it is under, dates, party size")}
      <div className="cl-two">
        {area("flexibility", "Can accept", 2, "Other times or options that are fine")}
        {area("neverAgreeTo", "Won't agree to", 2, "Prepaying, deposits")}
      </div>
      {area("mayShare", "May share about you", 1, "First name, party size")}
      <label className="cl-field">
        <span>Find out (one per line)</span>
        <textarea
          rows={2}
          value={draft.questions.join("\n")}
          onChange={(e) =>
            set({
              questions: e.target.value
                .split("\n")
                .map((q) => q.trimStart())
                .slice(0, 8),
            })
          }
        />
      </label>
      <div className="cl-two">
        <label className="cl-field">
          <span>Language</span>
          <select value={draft.language} onChange={(e) => set({ language: e.target.value })}>
            <option value="">Your usual</option>
            {Object.entries(languages).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="cl-field">
          <span>Opens with</span>
          <input value={draft.opening} placeholder="Polly's own opening" onChange={(e) => set({ opening: e.target.value })} />
        </label>
      </div>
      <label className="cl-check">
        <input type="checkbox" checked={draft.shareCallback} onChange={(e) => set({ shareCallback: e.target.checked })} />
        It may give your number to call back
      </label>
    </div>
  );
}

// --- On the call -------------------------------------------------------------------------------

/** The call while it is on: the line, the transcript as it comes, and the two ways to step in. */
export function CallLive({ call, compact = false }: { call: Call; compact?: boolean }) {
  const { setup } = useCalls();
  const [busy, setBusy] = useState<"" | "end" | "take">("");
  const [error, setError] = useState("");
  const run = async (kind: typeof busy, work: () => Promise<string>) => {
    setBusy(kind);
    setError("");
    const why = await work();
    setBusy("");
    if (why) setError(why);
  };
  const canStep = (call.status === "live" || call.status === "ringing") && !call.endedBy;
  const canTake = call.status === "live" && !!setup?.myNumber && !!setup.twilioSid && !compact;
  const elapsed = useElapsed(call.answeredAt || call.startedAt, call.status === "live");
  if (compact && !ON.includes(call.status)) {
    const line = statusLine(call);
    return (
      <p className="cl-compact-end">
        Test call: {line.word.toLowerCase()}
        {call.error ? `. ${call.error}` : call.duration ? ` after ${clock(call.duration)}.` : "."}
      </p>
    );
  }
  return (
    <div className="cl-live">
      <div className="cl-line" data-status={call.status}>
        <Wave on={call.status === "live"} />
        <span className="cl-line-text">
          {call.status === "ringing"
            ? `Ringing ${call.brief.callee}…`
            : call.status === "wrapping"
              ? "The call is over. Reading what was agreed…"
              : call.endedBy === "takeover"
                ? "Ringing your phone. Pick up to take the call."
                : call.endedBy === "you"
                  ? "Hanging up…"
                  : compact
                    ? `On the call${call.answeredAt ? ` · ${clock(elapsed)}` : ""}`
                    : `Listening in on the call with ${call.brief.callee.split(",")[0]}`}
        </span>
      </div>
      <Transcript lines={call.transcript} callee={call.brief.callee} follow />
      {error && <p className="cl-error">{error}</p>}
      {canStep && (
        <footer className="cl-foot">
          <span className="cl-said">{compact ? "" : "Listen in here. Take over to talk yourself."}</span>
          {canTake && (
            <button type="button" className="cl-btn" tabIndex={-1} disabled={busy !== ""} onClick={() => void run("take", () => callsStore.takeOver(call.id))}>
              <Glyph d={GLYPH.hand} />
              {busy === "take" ? "Calling you…" : "Take over"}
            </button>
          )}
          <button type="button" className="cl-btn" data-kind="danger" tabIndex={-1} disabled={busy !== ""} onClick={() => void run("end", () => callsStore.end(call.id))}>
            {busy === "end" ? "Ending…" : "End call"}
          </button>
        </footer>
      )}
    </div>
  );
}

function Wave({ on }: { on: boolean }) {
  return (
    <span className="cl-wave" data-on={on || undefined} aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />
      ))}
    </span>
  );
}

function Transcript({ lines, callee, follow = false }: { lines: Line[]; callee: string; follow?: boolean }) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines.length, follow]);
  if (lines.length === 0) return null;
  const them = callee.split(",")[0].trim() || "Them";
  return (
    <ol className="cl-transcript" ref={box}>
      {lines.map((l, i) => (
        <li key={i} data-role={l.role}>
          <span className="cl-who">{l.role === "agent" ? "Assistant" : them}</span>
          <span className="cl-said-line">{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

// --- After the call ----------------------------------------------------------------------------

function CallEnded({ call }: { call: Call }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const r = call.result;
  if (call.status === "cancelled") {
    return <p className="cl-quiet">Cancelled. No call was made.</p>;
  }
  const again = async () => {
    setBusy(true);
    setError("");
    const why = await callsStore.retry(call.id);
    setBusy(false);
    if (why) setError(why);
  };
  const outcome = r?.outcome ?? "unknown";
  return (
    <>
      <p className="cl-goal">{call.brief.goal}</p>
      {call.status === "failed" ? (
        <div className="cl-result" data-outcome="failed">
          <span className="cl-result-mark">
            <Glyph d={GLYPH.cross} />
          </span>
          <span>
            <b>Did not go through</b>
            <small>{call.error || "The call did not connect."}</small>
          </span>
        </div>
      ) : (
        <div className="cl-result" data-outcome={outcome}>
          <span className="cl-result-mark">
            <Glyph d={outcome === "done" ? GLYPH.check : outcome === "partly" ? GLYPH.half : outcome === "not_done" ? GLYPH.cross : GLYPH.half} />
          </span>
          <span>
            <b>{call.endedBy === "takeover" ? "You took the call over" : OUTCOME_WORD[outcome]}</b>
            {r?.summary && <small>{r.summary}</small>}
          </span>
        </div>
      )}
      {r && (r.agreed || r.reference || r.followUp || r.answers) && (
        <dl className="cl-rows">
          {r.agreed && (
            <div>
              <dt>Agreed</dt>
              <dd>{r.agreed}</dd>
            </div>
          )}
          {r.reference && (
            <div>
              <dt>Reference</dt>
              <dd>
                <button
                  type="button"
                  className="cl-ref"
                  tabIndex={-1}
                  title="Copy"
                  onClick={() => {
                    void navigator.clipboard?.writeText(r.reference).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1400);
                    });
                  }}
                >
                  {r.reference}
                  <Glyph d={copied ? GLYPH.check : GLYPH.copy} size={12} />
                </button>
              </dd>
            </div>
          )}
          {r.followUp && (
            <div>
              <dt>Still to do</dt>
              <dd>{r.followUp}</dd>
            </div>
          )}
          {r.answers && (
            <div>
              <dt>Found out</dt>
              <dd className="cl-pre">{r.answers}</dd>
            </div>
          )}
        </dl>
      )}
      {open && <Transcript lines={call.transcript} callee={call.brief.callee} />}
      {error && <p className="cl-error">{error}</p>}
      <footer className="cl-foot">
        <span className="cl-said">
          {[call.duration ? clock(call.duration) : "", call.fromNumber ? `from ${sayNumber(call.fromNumber)}` : ""].filter(Boolean).join(" · ")}
        </span>
        {call.transcript.length > 0 && (
          <button type="button" className="cl-btn" data-kind="quiet" tabIndex={-1} onClick={() => setOpen(!open)}>
            {open ? "Hide transcript" : "Transcript"}
          </button>
        )}
        {(call.status === "failed" || outcome === "not_done") && (
          <button type="button" className="cl-btn" tabIndex={-1} disabled={busy} onClick={() => void again()}>
            <Glyph d={GLYPH.redo} />
            {busy ? "Calling…" : "Call again"}
          </button>
        )}
      </footer>
    </>
  );
}
