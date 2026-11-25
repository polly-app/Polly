// One agent's computer, full screen on the tablet: a browser window with its address bar and the
// live screen, the agent's cursor while it works, the hand-off when it needs the user (Take over,
// then Done, Couldn't do it or Hand back with a note), a typing box with a Password switch, and
// the agent's steps beside it. Every state without a screen has its own card with one next step
// (`controlState.paneModel` decides which).

import { appsUi } from "../apps/appsUi";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { TONES } from "../agents/banner/pattern";
import { useAgentAvatars } from "../hub/avatars";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { ComputerGlyph } from "./ComputerGlyph";
import { computerStore, useComputers } from "./computerStore";
import { computerUi } from "./computerUi";
import {
  agentCursor,
  ago,
  BUTTON_LABEL,
  clock,
  COULDNT_REASONS,
  idleCountdown,
  latestActions,
  minutes,
  networkLine,
  type PaneButton,
  paneModel,
  shortUrl,
  statusLine,
  type StepKind,
  stepKind,
} from "./controlState";
import { LiveView, type LiveViewHandle } from "./LiveView";
import type { Computer, HandbackOutcome } from "./types";

type Popover = null | "menu" | "delete" | "couldnt" | "handback" | "takeover";

export function ComputerPane({ agentId }: { agentId: string }) {
  const hub = useHub();
  const store = useComputers();
  const avatarOf = useAgentAvatars();
  const agent = hub.data.agents.find((a) => a.id === agentId);
  const computer = store.computers[agentId];
  // The tablet on its built-in demo data has no backend, so no computers either.
  const link = hub.status.source === "fake" ? "demo" : store.link;
  const model = paneModel(computer, link);
  const busy = store.busy[agentId];
  const failed = store.failed[agentId];
  const name = agent?.name ?? "This agent";

  const [popover, setPopover] = useState<Popover>(null);
  const [full, setFull] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const lastInput = useRef(Date.now());
  const view = useRef<LiveViewHandle>(null);
  const root = useRef<HTMLElement>(null);

  // The focus moves into the pane, so a key never lands on a button of the chat underneath.
  useEffect(() => root.current?.focus({ preventScroll: true }), []);

  // The real state, read fresh when the pane opens and when the backend comes back: the
  // computer may have gone to sleep on its own.
  useEffect(() => {
    if (link === "backend" && store.online) void computerStore.refresh(agentId);
  }, [agentId, link, store.online]);

  // One clock for the countdown and the "2 min ago" times. Every second only while the user
  // drives; it stops when the pane closes.
  useEffect(() => {
    if (model.driving) lastInput.current = Date.now();
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), model.driving ? 1000 : 15000);
    return () => window.clearInterval(timer);
  }, [model.driving]);

  // A hand-off popover belongs to the user's turn: it closes when control changes.
  useEffect(() => setPopover((p) => (p === "menu" || p === "delete" ? p : null)), [model.driving]);

  const press = (button: PaneButton) => {
    setPopover(null);
    if (button === "settings") {
      computerUi.close();
      hubUi.setTab("settings");
      appsUi.openPanel("computers");
    } else if (button === "delete") setPopover("delete");
    else void computerStore.press(agentId, button);
  };
  const handBack = (outcome: HandbackOutcome, note = "") => {
    setPopover(null);
    void computerStore.press(agentId, "handback", { outcome, note });
  };

  // Enter presses the main button; while driving it puts the keyboard on the computer instead.
  // Esc closes a popover, then full screen, then the pane. Shift+Esc hands back.
  const keys = useRef({ enter: () => {}, escape: (_e: KeyboardEvent) => {} });
  keys.current = {
    enter: () => {
      if (popover || busy) return;
      if (model.driving) view.current?.focus();
      else if (model.screen === "loading" && failed) void computerStore.refresh(agentId);
      else if (model.primary) press(model.primary);
    },
    escape: (e) => {
      if (e.shiftKey && model.driving) handBack("handed_back");
      else if (popover) setPopover(null);
      else if (full) setFull(false);
      else computerUi.close();
    },
  };
  useEffect(() => {
    computerUi.setPaneKeys({
      enter: () => keys.current.enter(),
      escape: (e) => keys.current.escape(e),
    });
    return () => computerUi.setPaneKeys(null);
  }, []);

  const count = model.driving && computer ? idleCountdown(now, lastInput.current, computer.idleSeconds) : null;
  const streamUrl = model.live ? computerStore.api()?.streamUrl(agentId) : undefined;
  const ask = computer?.loginAsk ?? null;
  const task = ask ? ask.task || `Sign in to ${ask.site}` : "";
  const hasActions = !!computer && computer.state !== "none" && computer.lastActions.length > 0;
  // An error about the key is fixed in Settings, so that is offered next to Try again.
  const keyProblem = model.screen === "error" && /\bkey\b/i.test(computer?.lastError ?? "") && model.primary !== "settings";
  const color = TONES[agent?.banner?.color ?? "purple"][0];
  const line = statusLine(computer, name);

  return (
    <section
      className="cmp-layer"
      ref={root}
      tabIndex={-1}
      aria-label={`${name}'s computer`}
      data-screen={model.screen}
      data-full={full || undefined}
      style={{ ["--cmp-agent" as string]: color }}
    >
      <header className="hub-chat-head cmp-head">
        <button type="button" className="hub-close hub-back" tabIndex={-1} onClick={() => computerUi.close()}>
          ← Chat <kbd className="hub-kbd">Esc</kbd>
        </button>
        {agent && <Face avatar={avatarOf(agent)} />}
        <span className="hub-chat-who">
          <span className="hub-card-name">{name}'s computer</span>
          <span className="hub-chat-doing">{line || headline(model.screen)}</span>
        </span>
        {link === "backend" && !store.online && <span className="hub-chip is-warn">Reconnecting</span>}
        {computer?.pretend && (
          <span className="hub-chip" title="POLLY_SANDBOX_FAKE is on: this is a stand-in, not a real Daytona sandbox.">
            Pretend computer
          </span>
        )}
        {model.live && (
          <button type="button" className="hub-option cmp-icon-btn" tabIndex={-1} aria-label={full ? "Leave full screen" : "Full screen"} onClick={() => setFull(!full)}>
            <Icon name={full ? "shrink" : "expand"} />
          </button>
        )}
        {computer && computer.state !== "none" && link === "backend" && (
          <div className="cmp-menu-wrap">
            <button type="button" className="hub-option cmp-icon-btn" tabIndex={-1} aria-label="More" aria-expanded={popover === "menu"} onClick={() => setPopover(popover === "menu" ? null : "menu")}>
              <Icon name="more" />
            </button>
            {(popover === "menu" || popover === "delete") && (
              <Menu
                computer={computer}
                busy={busy}
                online={store.online}
                asking={popover === "delete"}
                onPress={press}
                onDelete={() => {
                  setPopover(null);
                  void computerStore.press(agentId, "delete");
                }}
                onCancel={() => setPopover(null)}
              />
            )}
          </div>
        )}
      </header>

      {model.live && computer && streamUrl ? (
        <div className="cmp-main">
          <div className="cmp-stage">
            {ask && !model.driving && (
              <div className="cmp-ask" role="status">
                {agent && <Face avatar={avatarOf(agent)} size="sm" />}
                <span className="cmp-ask-text">
                  <strong>
                    {name} needs you · {task}
                  </strong>
                  <span>{ask.why || `Take over, do it yourself, then press Done. ${name} never sees what you type.`}</span>
                </span>
                <button type="button" className="hub-option is-allow" tabIndex={-1} disabled={!!busy || !store.online} onClick={() => press("takeover")}>
                  {busy === "takeover" ? "Taking over…" : "Take over"} <kbd className="hub-kbd">↵</kbd>
                </button>
              </div>
            )}
            {failed && <Failure text={failed} onDismiss={() => computerStore.dismissFailure(agentId)} />}
            <div className="cmp-window" data-driving={model.driving || undefined}>
              <AddressBar
                computer={computer}
                driving={model.driving}
                onNav={(to) => view.current?.nav(to)}
                onOpen={(url) => view.current?.open(url)}
                right={
                  model.driving ? (
                    <span className="cmp-you-chip">You're in control</span>
                  ) : (
                    !ask && (
                      <button type="button" className="hub-option is-allow cmp-bar-btn" tabIndex={-1} disabled={!!busy || !store.online} onClick={() => press("takeover")}>
                        {busy === "takeover" ? "Taking over…" : "Take over"}
                      </button>
                    )
                  )
                }
              />
              <div className="cmp-frame">
                <LiveView
                  ref={view}
                  streamUrl={streamUrl}
                  driving={model.driving}
                  label={`${name}'s screen`}
                  cursor={agentCursor(computer)}
                  cursorName={name}
                  cursorColor={color}
                  onInput={() => {
                    lastInput.current = Date.now();
                  }}
                  onHandBack={() => handBack("handed_back")}
                  onRequestControl={() => store.online && !busy && setPopover("takeover")}
                />
                {popover === "takeover" && !model.driving && (
                  <div className="cmp-pop cmp-pop-center" role="dialog" aria-label="Take control?">
                    <strong>Take control?</strong>
                    <p>{name} pauses until you hand back.</p>
                    <div className="hub-options">
                      <button type="button" className="hub-option is-allow" tabIndex={-1} onClick={() => press("takeover")}>
                        Take over
                      </button>
                      <button type="button" className="hub-option" tabIndex={-1} onClick={() => setPopover(null)}>
                        Keep watching
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            {model.driving ? (
              <Dock
                name={name}
                asked={!!ask}
                busy={!!busy}
                countdown={count?.show ? count.left : null}
                popover={popover}
                setPopover={setPopover}
                onType={(text, then) => view.current?.typeText(text, then)}
                onStay={() => {
                  lastInput.current = Date.now();
                  setNow(Date.now());
                  view.current?.stay();
                  view.current?.focus();
                }}
                onEnd={handBack}
              />
            ) : (
              !ask && <p className="cmp-watch-note">You're watching. Click the screen or press Take over to use it; {name} pauses while you do.</p>
            )}
          </div>
          <Steps computer={computer} name={name} now={now} />
        </div>
      ) : (
        <div className={hasActions ? "cmp-main" : "cmp-main is-single"}>
          <div className="cmp-stage is-centered">
            <StateCard
              screen={model.screen}
              name={name}
              computer={computer}
              failed={failed}
              primary={
                model.screen === "loading" && failed ? (
                  <button type="button" className="hub-option is-allow" tabIndex={-1} onClick={() => void computerStore.refresh(agentId)}>
                    Try again <kbd className="hub-kbd">↵</kbd>
                  </button>
                ) : (
                  model.primary && (
                    <>
                      <button
                        type="button"
                        className="hub-option is-allow"
                        tabIndex={-1}
                        disabled={!!busy || (!store.online && model.primary !== "settings")}
                        onClick={() => press(model.primary!)}
                      >
                        {busy === model.primary ? "Starting…" : model.screen === "stopped" && model.primary === "start" ? "Wake computer" : BUTTON_LABEL[model.primary]}{" "}
                        <kbd className="hub-kbd">↵</kbd>
                      </button>
                      {keyProblem && (
                        <button type="button" className="hub-option" tabIndex={-1} onClick={() => press("settings")}>
                          {BUTTON_LABEL.settings}
                        </button>
                      )}
                    </>
                  )
                )
              }
            />
          </div>
          {hasActions && <Steps computer={computer} name={name} now={now} />}
        </div>
      )}
    </section>
  );
}

function headline(screen: string): string {
  if (screen === "stopped") return "Asleep · wakes when it is needed";
  if (screen === "starting") return "Starting…";
  if (screen === "none") return "A private computer in the cloud, with a browser";
  return "";
}

// --- The browser bar ---------------------------------------------------------------------------

function AddressBar({
  computer,
  driving,
  onNav,
  onOpen,
  right,
}: {
  computer: Computer;
  driving: boolean;
  onNav(to: "back" | "forward" | "reload"): void;
  onOpen(url: string): void;
  right: ReactNode;
}) {
  const page = computer.page;
  const shown = page?.url ? shortUrl(page.url) : "";
  const [draft, setDraft] = useState<string | null>(null);
  // A new page while the user is not editing replaces what the field shows.
  useEffect(() => setDraft(null), [page?.url]);
  const secure = page?.url.startsWith("https://");
  return (
    <div className="cmp-bar">
      <div className="cmp-nav">
        <button type="button" tabIndex={-1} aria-label="Back" disabled={!driving || page?.canGoBack === false} onClick={() => onNav("back")}>
          <Icon name="back" />
        </button>
        <button type="button" tabIndex={-1} aria-label="Forward" disabled={!driving} onClick={() => onNav("forward")}>
          <Icon name="forward" />
        </button>
        <button type="button" tabIndex={-1} aria-label="Reload" disabled={!driving || !page?.url} onClick={() => onNav("reload")}>
          <Icon name="reload" />
        </button>
      </div>
      <form
        className="cmp-address"
        data-editable={driving || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (draft?.trim()) onOpen(draft);
          setDraft(null);
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        {page?.url && <Icon name={secure ? "lock" : "globe"} />}
        <input
          tabIndex={-1}
          aria-label="Address"
          readOnly={!driving}
          value={draft ?? shown}
          placeholder={driving ? "Type an address" : "No page open"}
          spellCheck={false}
          autoComplete="off"
          onFocus={(e) => driving && e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // The address bar keeps its own keys (the tablet would take Esc and Enter).
            e.stopPropagation();
            if (e.key === "Escape") {
              setDraft(null);
              e.currentTarget.blur();
            }
          }}
        />
        {page?.title && draft === null && <span className="cmp-title">{page.title}</span>}
      </form>
      {right}
    </div>
  );
}

// --- The user's turn: typing box and how it ends -------------------------------------------------

function Dock({
  name,
  asked,
  busy,
  countdown,
  popover,
  setPopover,
  onType,
  onStay,
  onEnd,
}: {
  name: string;
  asked: boolean;
  busy: boolean;
  countdown: number | null;
  popover: Popover;
  setPopover(p: Popover): void;
  onType(text: string, then?: string): void;
  onStay(): void;
  onEnd(outcome: HandbackOutcome, note?: string): void;
}) {
  const [text, setText] = useState("");
  const [secret, setSecret] = useState(false);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<string>(COULDNT_REASONS[0]);
  const send = (then?: string) => {
    onType(text, then);
    setText("");
  };
  return (
    <div className="cmp-dock">
      <form
        className="cmp-type"
        onSubmit={(e) => {
          e.preventDefault();
          send("enter");
        }}
      >
        <input
          tabIndex={-1}
          type={secret ? "password" : "text"}
          // A real field, so the Mac's password manager can fill it.
          autoComplete={secret ? "current-password" : "off"}
          aria-label={secret ? "Password to type on the computer" : "Text to type on the computer"}
          placeholder={secret ? "Password (hidden, sent straight to the field you clicked)" : "Type here and press Return to send it to the computer"}
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
        />
        <label className="cmp-secret">
          <input type="checkbox" tabIndex={-1} checked={secret} onChange={(e) => setSecret(e.target.checked)} />
          Password
        </label>
        <button type="button" className="hub-option" tabIndex={-1} disabled={!text} onClick={() => send()}>
          Type
        </button>
      </form>
      <div className="cmp-end">
        <span className="cmp-end-note">
          {countdown !== null ? (
            <>
              Hands back in <span className="pf-num cmp-count">{clock(countdown)}</span> without input.{" "}
              <button type="button" className="cmp-link" tabIndex={-1} onClick={onStay}>
                Keep control
              </button>
            </>
          ) : asked ? (
            `${name} waits. Press Done when it's finished.`
          ) : (
            `${name} waits until you hand back.`
          )}
        </span>
        <div className="cmp-end-buttons">
          <div className="cmp-menu-wrap">
            <button
              type="button"
              className={asked ? "hub-option" : "hub-option is-allow"}
              tabIndex={-1}
              disabled={busy}
              onClick={() => setPopover(popover === "handback" ? null : "handback")}
            >
              Hand back <kbd className="hub-kbd">⇧Esc</kbd>
            </button>
            {popover === "handback" && (
              <div className="cmp-pop cmp-pop-up" role="dialog" aria-label="Hand back">
                <strong>Hand back to {name}</strong>
                <textarea tabIndex={-1} rows={2} placeholder={`A note for ${name} (optional)`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                <div className="hub-options">
                  <button type="button" className="hub-option is-allow" tabIndex={-1} onClick={() => onEnd("handed_back", note)}>
                    Hand back
                  </button>
                </div>
              </div>
            )}
          </div>
          {asked && (
            <div className="cmp-menu-wrap">
              <button type="button" className="hub-option" tabIndex={-1} disabled={busy} onClick={() => setPopover(popover === "couldnt" ? null : "couldnt")}>
                Couldn't do it
              </button>
              {popover === "couldnt" && (
                <div className="cmp-pop cmp-pop-up" role="dialog" aria-label="Couldn't do it">
                  <strong>What stopped you?</strong>
                  <div className="cmp-reasons" role="radiogroup">
                    {[...COULDNT_REASONS, "Something else"].map((r) => (
                      <label key={r}>
                        <input type="radio" tabIndex={-1} name="cmp-reason" checked={reason === r} onChange={() => setReason(r)} />
                        {r}
                      </label>
                    ))}
                  </div>
                  <textarea tabIndex={-1} rows={2} placeholder="Anything to add (optional)" value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                  <div className="hub-options">
                    <button
                      type="button"
                      className="hub-option is-allow"
                      tabIndex={-1}
                      onClick={() => onEnd("couldnt", [reason === "Something else" ? "" : reason, note.trim()].filter(Boolean).join(". "))}
                    >
                      Hand back
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {asked && (
            <button type="button" className="hub-option is-allow" tabIndex={-1} disabled={busy} onClick={() => onEnd("done")}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// --- Steps ---------------------------------------------------------------------------------------

function Steps({ computer, name, now }: { computer: Computer; name: string; now: number }) {
  const actions = latestActions(computer.lastActions, 20);
  return (
    <aside className="cmp-card cmp-side">
      <h3>Steps</h3>
      {actions.length === 0 ? (
        <p className="cmp-quiet">Nothing yet. What {name} does on this computer shows up here.</p>
      ) : (
        <ol className="cmp-actions">
          {actions.map((a) => (
            <li key={a.id} data-status={a.status} data-by={a.by}>
              <span className="cmp-step-icon" data-kind={stepKind(a)} aria-hidden>
                {a.status === "running" ? <span className="cmp-spin is-small" /> : <Icon name={STEP_ICON[stepKind(a)]} />}
              </span>
              <span className="cmp-action-text">
                {a.text}
                {a.status === "failed" && <em>{stepKind(a) === "ask" ? "Not done" : "Did not work"}</em>}
                {a.status === "waiting" && <em className="is-wait">Waiting for you</em>}
              </span>
              <time>{a.status === "running" ? "now" : ago(a.ts, now)}</time>
            </li>
          ))}
        </ol>
      )}
      <p className="cmp-side-foot">
        {computer.state === "running" ? `Sleeps after ${minutes(computer.autoStopMinutes)} without use. ` : ""}
        {networkLine(computer)}
      </p>
    </aside>
  );
}

const STEP_ICON: Record<StepKind, IconName> = {
  open: "globe",
  click: "pointer",
  type: "keyboard",
  key: "keyboard",
  vault: "key",
  shell: "terminal",
  file: "file",
  look: "eye",
  ask: "hand",
  you: "person",
  screen: "eye",
};

// --- Menu, failures, state cards -----------------------------------------------------------------

function Menu({
  computer,
  busy,
  online,
  asking,
  onPress,
  onDelete,
  onCancel,
}: {
  computer: Computer;
  busy: PaneButton | undefined;
  online: boolean;
  asking: boolean;
  onPress(button: PaneButton): void;
  onDelete(): void;
  onCancel(): void;
}) {
  if (asking)
    return (
      <div className="cmp-pop cmp-pop-menu" role="alertdialog" aria-label="Delete this computer?">
        <strong>Delete this computer?</strong>
        <p>Its files and sign-ins go with it. This cannot be undone.</p>
        <div className="hub-options">
          <button type="button" className="hub-option is-deny" tabIndex={-1} disabled={!!busy} onClick={onDelete}>
            Delete it
          </button>
          <button type="button" className="hub-option" tabIndex={-1} onClick={onCancel}>
            Keep it
          </button>
        </div>
      </div>
    );
  const running = computer.state === "running";
  return (
    <div className="cmp-pop cmp-pop-menu" role="menu">
      {running && (
        <button type="button" role="menuitem" tabIndex={-1} disabled={!!busy || !online} onClick={() => onPress("stop")}>
          <Icon name="pause" />
          {busy === "stop" ? "Putting it to sleep…" : "Put to sleep"}
          <span>Files and sign-ins are kept</span>
        </button>
      )}
      <button type="button" role="menuitem" className="is-deny" tabIndex={-1} disabled={!!busy || !online || computer.state === "starting"} onClick={() => onPress("delete")}>
        <Icon name="trash" />
        Delete computer
        <span>Removes its files and sign-ins</span>
      </button>
    </div>
  );
}

function Failure({ text, onDismiss }: { text: string; onDismiss(): void }) {
  return (
    <p className="hub-error cmp-failure" role="alert">
      <span>{text}</span>
      <button type="button" className="cmp-link" tabIndex={-1} onClick={onDismiss}>
        Dismiss
      </button>
    </p>
  );
}

/** The screens with no live view: one title, one or two plain sentences, one button. */
function StateCard({ screen, name, computer, failed, primary }: { screen: string; name: string; computer: Computer | undefined; failed: string | undefined; primary: ReactNode }) {
  const copy: Record<string, { title: string; body: string }> = {
    offline: {
      title: "No computers here",
      body: "This is the built-in demo, so there is no backend to run a computer. Open Polly with its backend running to give agents a computer.",
    },
    loading: {
      title: `Looking for ${name}'s computer`,
      body: failed ?? "One moment.",
    },
    no_key: {
      title: "Add your Daytona key",
      body: `Each agent gets its own computer from Daytona, with a browser you can watch and take over. Add your key in Settings and ${name} can have one.`,
    },
    none: {
      title: `${name} has no computer yet`,
      body: `It gets one the first time it needs it. You can also start one now. It sleeps by itself after ${minutes(computer?.autoStopMinutes ?? 15)} without use.`,
    },
    starting: {
      title: `Starting ${name}'s computer`,
      body: "This usually takes a few seconds. The screen appears here as soon as it is up.",
    },
    stopped: {
      title: `${name}'s computer is asleep`,
      body:
        computer?.available === false
          ? "Its files and sign-ins are kept. Add your Daytona key in Settings to wake it."
          : "Its files and sign-ins are kept. It wakes when it is next used, or you can wake it now.",
    },
    error: {
      title: "The computer has a problem",
      body: computer?.lastError || "Something went wrong. Try again.",
    },
  };
  const { title, body } = copy[screen] ?? copy.loading;
  const waiting = screen === "starting" || (screen === "loading" && !failed);
  return (
    <div className="cmp-card cmp-state" role="status" aria-live="polite">
      <span className="cmp-state-art" data-screen={screen} aria-hidden>
        {waiting ? <span className="cmp-spin" /> : <ComputerGlyph size={30} />}
      </span>
      <h2>{title}</h2>
      <p>{body}</p>
      {screen !== "loading" && screen !== "error" && failed && <p className="hub-error">{failed}</p>}
      {primary && <div className="hub-options">{primary}</div>}
    </div>
  );
}

// --- Icons (stroke, 16 px, currentColor) ---------------------------------------------------------

type IconName =
  | "back"
  | "forward"
  | "reload"
  | "lock"
  | "globe"
  | "expand"
  | "shrink"
  | "more"
  | "pointer"
  | "keyboard"
  | "key"
  | "terminal"
  | "file"
  | "eye"
  | "hand"
  | "person"
  | "pause"
  | "trash";

const PATHS: Record<IconName, string> = {
  back: "M10 3 5 8l5 5",
  forward: "m6 3 5 5-5 5",
  reload: "M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5",
  lock: "M4.5 7.5h7v5.5h-7zM6 7.5V5.5a2 2 0 0 1 4 0v2",
  globe: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Zm-6 6h12M8 2c1.7 1.7 2.5 3.7 2.5 6S9.7 12.3 8 14C6.3 12.3 5.5 10.3 5.5 8S6.3 3.7 8 2Z",
  expand: "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10",
  shrink: "M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  pointer: "M4 2.5v10l2.8-2.6 1.8 4 1.6-.7-1.8-4h3.8z",
  keyboard: "M2 4.5h12v7H2zM4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01M5 9.5h6",
  key: "M10 2.5a3.5 3.5 0 1 1-3.2 4.9L2.5 11.7V13.5h2v-1.5H6V10.5h1.4l.9-.9A3.5 3.5 0 0 1 10 2.5ZM11 5.5h.01",
  terminal: "M2 3h12v10H2zM4.5 6l2 2-2 2M8 10.5h3.5",
  file: "M4 1.5h5l3 3v10H4zM9 1.5v3h3",
  eye: "M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  hand: "M5.5 8V3.5a1 1 0 0 1 2 0V7m0-4.5a1 1 0 0 1 2 0V7m0-3a1 1 0 0 1 2 0v4.5c0 3-1.8 5-4.5 5-2 0-3-1-4.2-3L2 8.7a1 1 0 0 1 1.6-1.2L5.5 9.5",
  person: "M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 14c.6-2.6 2.6-4 5-4s4.4 1.4 5 4",
  pause: "M5.5 3.5v9M10.5 3.5v9",
  trash: "M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9",
};

function Icon({ name }: { name: IconName }) {
  return (
    <svg className="cmp-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 2.6 : 1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

