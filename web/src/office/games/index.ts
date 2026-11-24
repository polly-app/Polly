// The Game Room (spec game-room-play): the director in the canvas, the layer with the level 26
// interior, and the HUD. The room's messages are wired when this module loads.

import { wireGames } from "./gameStore";

wireGames();

export { GameDirector } from "./GameDirector";
export { GameHud } from "./GameHud";
export { GameLayer } from "./GameLayer";
export { installGameKeys } from "./gameKeys";

// Dev only: lets a test driver (headless Chrome over CDP) look at and drive the games, as
// `__meeting` does for meetings. Dropped from production builds.
if (import.meta.env.DEV && typeof window !== "undefined") {
  void Promise.all([import("./gameStore"), import("./seatPlayer"), import("./gameCamera"), import("./stations")]).then(([store, seat, camera, stations]) => {
    (window as unknown as { __games?: unknown }).__games = {
      store: store.gameStore,
      send: store.sendGame,
      me: store.me,
      myStation: store.myStation,
      seat: { state: seat.seatState },
      camera: { shot: camera.gameShot },
      room: stations.room,
    };
  });
}
