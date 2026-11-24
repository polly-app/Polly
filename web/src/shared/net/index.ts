// The shared multiplayer module: imported by the web office and by the Worker in `server/`.
// Keep everything in this folder pure (no DOM, Three.js or Workers APIs).
export * from "./protocol";
export * from "./validate";
export * from "./codes";
export * from "./voice";
export * from "./table"; // game-floor: table and match messages (the games themselves: ./games)
export * from "./meeting"; // meetings: the one meeting an office holds
export * from "./meetingAgent"; // meeting-agent: the host's agent in the meeting
export * from "./meetingNotes"; // meeting-notes: captions, notes, show the agent a screen
