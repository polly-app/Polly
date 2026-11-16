# Requirements Document

## Introduction

Floors and planter/vase surfaces use a clay, woody texture the user dislikes (image 5). Interiors should look modern: IKEA-style white or light tones, or dark wood with a good modern texture. The CEO office also has furniture that looks stuck or crammed in a small space.

## Requirements

1. Remove the clay wood texture from floors, planters and vases.
2. Pick a modern finish set: white and light neutrals with light oak, or dark walnut with matte detail. Present 2 options to the user from a quick render before locking one.
3. Finish choices live in one place (`interior/palette.ts`, `interior/shellFinish.ts`) and cover both themes.
4. Audit the CEO office: no furniture overlaps, none stuck behind the player spawn or camera, nothing pressed into walls or crammed in a corner. Each item has clear walk space.
5. Add a layout test: no two footprints overlap, and a walkable path exists from the door to the desk.
6. Re-bake lighting after the finish change (`interior/bake`).
