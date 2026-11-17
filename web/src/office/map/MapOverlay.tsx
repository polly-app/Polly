// The map feature's part outside the tablet, over the world and over the tablet alike: the
// "going there" line while a floor gets ready, short messages in plain words, and the prompt that
// shows what an agent is waiting for when the G key has taken the player to it.
//
// It draws nothing, and runs nothing, unless one of those is on screen.

import { useEffect } from "react";
import { playerPose } from "../explore/Explorer";
import { useAgentAvatars } from "../hub/avatars";
import { Face } from "../hub/Face";
import { hubStore, useHub } from "../hub/hubStore";
import { useHubUi } from "../hub/hubUi";
import { interiorSession } from "../interior/interiorStore";
import { useTheme } from "../interior/themeStore";
import { type ArrivalPrompt, mapUi, useMapUi } from "./mapUi";
import { openNeed } from "./nextNeedAction";
import "../ui/puffy.css";
import "./map.css";

/** Walking this far from where the player landed puts the prompt away, metres. */
const PROMPT_REACH = 9;

function Arrival({ prompt, raised }: { prompt: ArrivalPrompt; raised: boolean }) {
  const { data } = useHub();
  const avatarOf = useAgentAvatars();
  const need = data.approvals.find((a) => a.id === prompt.approvalId);
  const agent = data.agents.find((a) => a.id === prompt.agentId);

  // Answered (here, in the tablet or by anyone else): the prompt goes.
  useEffect(() => {
    if (!need) mapUi.setPrompt(null);
  }, [need]);
  // Walked away, or changed floor: the prompt goes. Checked twice a second, only while it shows.
  useEffect(() => {
    // The placement lands on the next frame: "away" only counts once the player has been here.
    let here = false;
    const timer = setInterval(() => {
      const level = interiorSession.active ? interiorSession.level : null;
      const near = Math.hypot(playerPose.x - prompt.x, playerPose.z - prompt.z) <= PROMPT_REACH;
      if (near) here = true;
      if (level !== prompt.level || (here && !near)) mapUi.setPrompt(null);
    }, 500);
    return () => clearInterval(timer);
  }, [prompt]);

  if (!need) return null;
  const firstAllow = need.options.findIndex((o) => o.kind === "allow");
  const firstDeny = need.options.findIndex((o) => o.kind === "deny");
  return (
    <section className="map-prompt" data-raised={raised || undefined} role="dialog" aria-label={`${agent?.name ?? "An agent"} is waiting for you`}>
      <header>
        {agent && <Face avatar={avatarOf(agent)} size="md" />}
        <span className="map-prompt-who">
          <b>{agent?.name ?? "An agent"}</b> {need.kind === "question" ? "asks" : "wants your approval"}
        </span>
        <button type="button" className="map-prompt-close" tabIndex={-1} onClick={() => mapUi.setPrompt(null)} aria-label="Put this away">
          ×
        </button>
      </header>
      <h3>{need.title}</h3>
      {need.detail && <p>{need.detail}</p>}
      <div className="map-prompt-actions">
        {need.kind === "question" ? (
          <button type="button" className="pf-btn" tabIndex={-1} onClick={() => openNeed(need.id)}>
            Answer <kbd className="hub-kbd">↵</kbd>
          </button>
        ) : (
          <>
            {need.options.map((o, k) => (
              <button key={o.id} type="button" tabIndex={-1} className={o.kind === "allow" ? "pf-btn" : "pf-btn-soft"} onClick={() => void hubStore.resolve(need.id, o.id)}>
                {o.label}
                {k === firstAllow && <kbd className="hub-kbd">Y</kbd>}
                {k === firstDeny && <kbd className="hub-kbd">N</kbd>}
              </button>
            ))}
            <button type="button" className="map-prompt-open" tabIndex={-1} onClick={() => openNeed(need.id)}>
              Open in tablet <kbd className="hub-kbd">↵</kbd>
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function MapOverlay() {
  const { going, notice, prompt } = useMapUi();
  const { open, nearDesk } = useHubUi();
  const theme = useTheme();
  const arrival = prompt && !open ? prompt : null;
  if (!going && !notice && !arrival) return null;
  return (
    <div className="map-overlay pf" data-theme={theme}>
      {(going || notice) && (
        <div className="map-toasts" aria-live="polite">
          {going && (
            <div className="map-toast map-toast-going">
              <span className="map-spinner" aria-hidden />
              Going to {going}…
            </div>
          )}
          {notice && (
            <div className="map-toast" key={notice.id}>
              {notice.text}
            </div>
          )}
        </div>
      )}
      {arrival && <Arrival prompt={arrival} raised={nearDesk} />}
    </div>
  );
}
