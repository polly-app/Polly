// Your character follows the profile the backend keeps: the saved one is put on when the profile
// first arrives (a new browser or cleared storage keeps it), and a change made anywhere later (the
// HUD's picker, Settings, the setup) is saved back to the profile.

import { agentStore } from "../agents/agentStore";
import { INSTALLED_AVATARS } from "../characters/catalog";
import { characterStore } from "../characters/store";

const installed = new Set(INSTALLED_AVATARS.map((a) => a.id));

export function syncAvatar(): () => void {
  let applied = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offAgents = agentStore.subscribe(() => {
    const profile = agentStore.get().profile;
    if (applied || !profile) return;
    applied = true;
    if (installed.has(profile.avatar) && profile.avatar !== characterStore.get().user.avatar) characterStore.updateUser({ avatar: profile.avatar });
  });
  const offCharacter = characterStore.subscribe(() => {
    const { profile, connection } = agentStore.get();
    const avatar = characterStore.get().user.avatar;
    if (!applied || !profile || connection !== "connected" || profile.avatar === avatar) return;
    clearTimeout(timer);
    // A few clicks through the picker save once.
    timer = setTimeout(() => void agentStore.saveProfile({ avatar }).catch(() => undefined), 600);
  });
  return () => {
    clearTimeout(timer);
    offAgents();
    offCharacter();
  };
}
