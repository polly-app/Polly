// The shared multiplayer module: imported by the web office and by the server in `server/`.
// Keep everything in this folder pure (no DOM, Three.js or Node APIs).
export * from "./protocol";
export * from "./validate";
export * from "./codes";
export * from "./voice";
export * from "./meeting"; // meetings: the one meeting an office holds
export * from "./meetingAgent"; // meeting-agent: the host's agent in the meeting
export * from "./meetingNotes"; // meeting-notes: captions, notes, show the agent a screen
export * from "./gameRoom"; // game-room-server: the Game Room messages (rules in ./games)
export * from "./frames"; // aws-move: frame-ref and closing
