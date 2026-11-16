# Requirements Document

## Introduction

The game room (image 13) has low-quality 3D models (ping pong, slot or arcade machines) that look bad.

## Requirements

1. Remove the current low-quality models (4 `arcadeCabinet` items on the east wall and any table).
2. Replace them with good furniture: a proper table tennis table, lounge sofas, a bean-bag area, a bar or a shelf of board games. User picks the mix.
3. Use good GLB models (user supplied or from a free library with a licence file) or well-built kit pieces.
4. Test layout so nothing overlaps and paths stay clear.
5. Update the `need(count("arcadeCabinet") >= 4 ...)` rule in `specialLayout.ts`.
