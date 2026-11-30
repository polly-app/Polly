# Requirements Document

> Superseded by game-room-floor. Kept for history; see "Changed from plan" in design.md.

## Introduction

The game room (image 13) has low-quality 3D models (ping pong, slot or arcade machines) that look bad.

## Requirements

1. (Removed: the whole room was replaced by the Game Room floor in `game-room-floor`, which brings arcade cabinets back as downloaded models.) Remove the current low-quality models (4 `arcadeCabinet` items on the east wall and any table).
2. (Removed: the table-tennis table, sofa and lounge chairs built here were replaced by the Game Room floor in `game-room-floor`.) Replace them with good furniture: a proper table tennis table, lounge sofas, a bean-bag area, a bar or a shelf of board games. User picks the mix.
3. Use good GLB models (user supplied or from a free library with a licence file) or well-built kit pieces.
4. Test layout so nothing overlaps and paths stay clear.
5. (Removed: replaced by the Game Room rules in `game-room-floor`, now `need(count("arcade") >= 2, ...)` in `specialLayout.ts`.) Update the `need(count("arcadeCabinet") >= 4 ...)` rule in `specialLayout.ts`.
