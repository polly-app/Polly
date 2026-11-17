// One agent's computer, full screen on the tablet: its state, the live view, who is driving,
// Take over and Hand back, the agent's last actions, and Stop and Delete. Every state has its
// own screen with one clear next step (`controlState.paneModel` decides which).

import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAgentAvatars } from "../hub/avatars";
import type { Agent } from "../hub/contract";
import { Face } from "../hub/Face";
import { useHub } from "../hub/hubStore";
import { hubUi } from "../hub/hubUi";
import { computerStore, useComputers } from "./computerStore";
import { computerUi } from "./computerUi";
import { ago, BUTTON_LABEL, clock, minutes, driverLabel, idleCountdown, latestActions, networkLine, type PaneButton, paneModel, stateWord } from "./controlState";
import { ComputerGlyph } from "./ComputerGlyph";
import { LiveView, type LiveViewHandle } from "./LiveView";
import type { Computer } from "./types";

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

  const [confirming, setConfirming] = useState(false);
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

  const press = (button: PaneButton) => {
    if (button === "settings") {
      computerUi.close();
      hubUi.setTab("settings");
    } else if (button === "delete") setConfirming(true);
    else void computerStore.press(agentId, button);
  };

  // Enter presses the main button; while driving it puts the keyboard on the computer instead.
  // Esc backs out of the delete question, then out of the pane. Shift+Esc hands back.
  const keys = useRef({ enter: () => {}, escape: (_e: KeyboardEvent) => {} });
  keys.current = {
    enter: () => {
      if (confirming || busy) return;
      if (model.driving) view.current?.focus();
      else if (model.screen === "loading" && failed) void computerStore.refresh(agentId);
      else if (model.primary) press(model.primary);
    },
    escape: (e) => {
      if (e.shiftKey && model.driving) press("handback");
      else if (confirming) setConfirming(false);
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
  // Beside a state card, the actions list shows only once there is something in it.
  const hasActions = !!computer && computer.state !== "none" && computer.lastActions.length > 0;
  // An error about the key is fixed in Settings, so that is offered next to Try again.
  const keyProblem = model.screen === "error" && /\bkey\b/i.test(computer?.lastError ?? "") && model.primary !== "settings";

  return (
    <section className="cmp-layer" ref={root} tabIndex={-1} aria-label={`${name}'s computer`} data-screen={model.screen}>
      <header className="hub-chat-head cmp-head">
        <button type="button" className="hub-close hub-back" tabIndex={-1} onClick={() => computerUi.close()}>
          ← Chat <kbd className="hub-kbd">Esc</kbd>
        </button>
        {agent && <Face avatar={avatarOf(agent)} />}
        <span className="hub-chat-who">
          <span className="hub-card-name">{name}'s computer</span>
          <span className="hub-chat-doing">{headline(model.screen, computer, agent)}</span>
        </span>
        {link === "backend" && !store.online && <span className="hub-chip is-warn">Reconnecting</span>}
        {computer?.pretend && (
          <span className="hub-chip" title="POLLY_SANDBOX_FAKE is on: this is a stand-in, not a real Daytona sandbox.">
            Pretend computer
          </span>
        )}
        <span className="cmp-state-pill" data-state={computer?.state ?? "none"} data-control={computer?.control ?? "agent"}>
          {stateWord(computer)}
        </span>
      </header>

      {model.live && computer && streamUrl ? (
        <div className="cmp-main">
          <div className="cmp-stage">
            <div className="cmp-driver" data-control={computer.control}>
              {model.driving ? <span className="cmp-you" aria-hidden /> : agent && <Face avatar={avatarOf(agent)} size="sm" />}
              <span className="cmp-driver-text">
                <strong>{driverLabel(computer.control, name)}</strong>
                <span>
                  {model.driving ? (
                    count?.show ? (
                      <>
                        Hands back in <span className="pf-num cmp-count">{clock(count.left)}</span> without input
                      </>
                    ) : ask ? (
                      `Log in to ${ask.site}, then hand back.`
                    ) : (
                      "Your mouse and keyboard go to this computer."
                    )
                  ) : ask ? (
                    `Waiting for you to log in to ${ask.site}.`
                  ) : (
                    "You are watching. Take over to use the mouse and keyboard."
                  )}
                </span>
              </span>
              {count?.show && (
                <button
                  type="button"
                  className="hub-option"
                  tabIndex={-1}
                  onClick={() => {
                    lastInput.current = Date.now();
                    setNow(Date.now());
                    view.current?.stay();
                    view.current?.focus();
                  }}
                >
                  Keep control
                </button>
              )}
              {model.driving ? (
                <button type="button" className="hub-option is-allow" tabIndex={-1} disabled={!!busy} onClick={() => press("handback")}>
                  Hand back <kbd className="hub-kbd">⇧Esc</kbd>
                </button>
              ) : (
                <button type="button" className="hub-option is-allow" tabIndex={-1} disabled={!!busy || !store.online} onClick={() => press("takeover")}>
                  {busy === "takeover" ? "Taking over…" : "Take over"} <kbd className="hub-kbd">↵</kbd>
                </button>
              )}
            </div>
            {failed && <Failure text={failed} onDismiss={() => computerStore.dismissFailure(agentId)} />}
            <div className="cmp-frame">
              <LiveView
                ref={view}
                streamUrl={streamUrl}
                driving={model.driving}
                label={`${name}'s screen`}
                onInput={() => {
                  lastInput.current = Date.now();
                }}
                onHandBack={() => press("handback")}
              />
            </div>
          </div>
          <Actions computer={computer} name={name} now={now} />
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
          {hasActions && <Actions computer={computer} name={name} now={now} />}
        </div>
      )}
      {computer && computer.state !== "none" && link === "backend" && (
        <Foot
          computer={computer}
          busy={busy}
          confirming={confirming}
          online={store.online}
          onPress={press}
          onConfirm={setConfirming}
          onDelete={() => {
            setConfirming(false);
            void computerStore.press(agentId, "delete");
          }}
        />
      )}
    </section>
  );
}

function headline(screen: string, computer: Computer | undefined, agent: Agent | undefined): string {
  if (screen === "running" && agent?.state === "working" && agent.currentTask) return `Working on: ${agent.currentTask}`;
  if (screen === "running") return computer?.control === "user" ? "You have the mouse and keyboard" : "A private computer only this agent uses";
  if (screen === "stopped") return "Not running right now";
  if (screen === "starting") return "Starting…";
  return "";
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
      body: `It gets one the first time it needs it. You can also start one now. It stops by itself after ${minutes(computer?.autoStopMinutes ?? 15)} without use.`,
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

function Actions({ computer, name, now }: { computer: Computer; name: string; now: number }) {
  const actions = latestActions(computer.lastActions);
  return (
    <aside className="cmp-card cmp-side">
      <h3>Last actions</h3>
      {actions.length === 0 ? (
        <p className="cmp-quiet">Nothing yet. What {name} does on this computer shows up here.</p>
      ) : (
        <ol className="cmp-actions">
          {actions.map((a) => (
            <li key={a.id} data-status={a.status} data-by={a.by}>
              <span className="cmp-mark" aria-hidden />
              <span className="cmp-action-text">
                {a.text}
                {a.status === "failed" && <em> (did not work)</em>}
                {a.status === "waiting" && <em> (waiting for you)</em>}
              </span>
              <time>{a.status === "running" ? "now" : ago(a.ts, now)}</time>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

/** The strip at the bottom, between the thumbs: what the computer costs, and Stop and Delete. */
function Foot({
  computer,
  busy,
  confirming,
  online,
  onPress,
  onDelete,
  onConfirm,
}: {
  computer: Computer;
  busy: PaneButton | undefined;
  confirming: boolean;
  online: boolean;
  onPress(button: PaneButton): void;
  onDelete(): void;
  onConfirm(on: boolean): void;
}) {
  const running = computer.state === "running";
  if (confirming)
    return (
      <footer className="cmp-foot is-asking" role="alertdialog" aria-label="Delete this computer?">
        <p>
          <strong>Delete this computer?</strong> Its files and sign-ins go with it. This cannot be undone.
        </p>
        <button type="button" className="hub-option is-deny" tabIndex={-1} disabled={!!busy} onClick={onDelete}>
          Delete it
        </button>
        <button type="button" className="hub-option" tabIndex={-1} onClick={() => onConfirm(false)}>
          Keep it <kbd className="hub-kbd">Esc</kbd>
        </button>
      </footer>
    );
  return (
    <footer className="cmp-foot">
      <p>
        {running ? `Stops by itself after ${minutes(computer.autoStopMinutes)} without use. ` : ""}
        {networkLine(computer)}
      </p>
      {running && (
        <button type="button" className="hub-option" tabIndex={-1} disabled={!!busy || !online} onClick={() => onPress("stop")}>
          {busy === "stop" ? "Stopping…" : "Stop"}
        </button>
      )}
      <button type="button" className="hub-option is-deny" tabIndex={-1} disabled={!!busy || !online || computer.state === "starting"} onClick={() => onPress("delete")}>
        {busy === "delete" ? "Deleting…" : "Delete"}
      </button>
    </footer>
  );
}
