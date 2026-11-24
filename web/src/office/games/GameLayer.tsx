// The Game Room's moving parts (spec game-room-play, part B), mounted with the level 26 interior:
// both chess tables, darts, bowling, the drawing corner and the game screens. Each game's layer is
// cheap with no game on (static, no per-frame work).

import { Suspense } from "react";
import { STATIONS, kindOf } from "../../shared/net";
import { me, useGames } from "./gameStore";
import { GameScreens } from "./GameScreens";
import { GAMES } from "./registry";

export function GameLayer({ floor }: { floor: number }) {
  const s = useGames();
  const id = me();
  return (
    <group>
      <GameScreens floor={floor} />
      {STATIONS.map((st) => {
        const { Layer } = GAMES[kindOf(st)];
        return (
          <Suspense key={st} fallback={null}>
            <Layer st={st} view={s.views[st] ?? null} me={id} floor={floor} />
          </Suspense>
        );
      })}
    </group>
  );
}
