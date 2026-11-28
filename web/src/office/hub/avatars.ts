// Which character an agent shows as, in the tablet and at its desk. An agent's `appearance` wins
// when it names an installed character; otherwise the office picks one from the agent id, the same
// way the floors do, so a card shows the person who sits at that desk.

import { assignAgentAvatars, pickAgentAvatar } from "../characters/appearance";
import { avatarById, type Gender, INSTALLED_AVATARS } from "../characters/catalog";
import { characterStore, useCharacterState } from "../characters/store";
import { rosterStore, useRoster } from "../interior/roster";
import type { Agent } from "./contract";

const installed = new Set(INSTALLED_AVATARS.map((a) => a.id));

function resolver(user: { avatar: string }, agentSalt: number, roster: readonly { id: string; name: string }[]): (agent: Pick<Agent, "id" | "name" | "appearance">) => string {
  const onFloors = assignAgentAvatars(roster.map((a) => ({ id: a.id, name: a.name })), user.avatar, agentSalt);
  return (agent) =>
    installed.has(agent.appearance)
      ? agent.appearance
      : (onFloors.get(agent.id) ?? pickAgentAvatar(agent.id, user.avatar, new Set(), agentSalt, agent.name));
}

export function useAgentAvatars(): (agent: Agent) => string {
  const { user, agentSalt } = useCharacterState();
  const roster = useRoster();
  return resolver(user, agentSalt, roster);
}

/** Outside React (the T key, voice calls): the character an agent shows as right now. */
export function agentAvatar(agent: Pick<Agent, "id" | "name" | "appearance">): string {
  const { user, agentSalt } = characterStore.get();
  return resolver(user, agentSalt, rosterStore.get())(agent);
}

/** Whether the agent shows as a woman or a man: its voice in a call matches (voice mode). */
export const agentGender = (agent: Pick<Agent, "id" | "name" | "appearance">): Gender => avatarById(agentAvatar(agent)).gender;
