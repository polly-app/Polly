---
inclusion: fileMatch
fileMatchPattern: ["web/src/**/*.tsx", "web/src/**/*.css", "web/src/office/ui/**", "web/src/shared/**", "apps/macos/Polly/**/*.swift", "design-lab/**"]
---

# Polly: UI design system

Polly is a serious work app that happens to be a 3D world. The 2D UI (tablet, panels, HUD, Mac app chrome) uses a **professional** look: neutral surfaces, hairline edges, system type, one accent used sparingly. The owner asked for it on 2026-11-19, replacing the earlier Sticker + Puffy style (`design-lab/DIRECTION.md`), which read as a children's app. The `--pf-*` token names and `.pf-*` classes were kept, so every screen follows the tokens.

Screen-by-screen guidance: `#design-tablet` (tablet, chat, teams, map, settings, marketplace), `#design-world-hud` (HUD, title screen, Game Room, keys), `#spaces`, `#meetings`, `#agent-voice-and-calls`, `#companion` (its own look). 3D art direction: `#3d-art-direction`.

## Palette

| Token | Value | Use |
| --- | --- | --- |
| accent | `#5b4bff` (brand purple) | the one filled button per surface, selection, focus rings, counts |
| ink | `#17151f` | text |
| muted | `#6c6979` | secondary text, icons |
| card | `#ffffff` | cards, inputs, the selected tab |
| card-2 | `#f4f4f6` | wells, hover fills, the tablet sidebar |
| page | `#f7f7f9` | the tablet's page (`--pf-sky`) |
| line | ink at 9% | hairline edges and dividers |

The brand colours, kept in sync in three files (tech hard rule 2). The TypeScript copy:

#[[file:web/src/shared/brand.ts]]

- The UI uses purple as the accent and the other brand colours only in illustrations (the map) and the 3D world.
- Status colours: good `#16a34a`, warn `#d97706`, bad `#dc2626` (in `puffy.css`).
- **No pink**, anywhere.

## Type

- UI and headlines: the system font (SF Pro on the Mac), via `--pf-font` and `--pf-display`. Weights 400 to 700; 600 for labels and titles, 700 only for page titles.
- Sizes: page title 26 px, section titles 15 to 18 px, body 13 to 14 px, small labels 11 to 12 px.
- Anton and Urbanist stay bundled for in-world signs (3D textures), the space kit and the numbers on an agent's share pass. Not for the tablet's own UI. Never load fonts from the internet.
- No serif or italic type.

## Shapes and parts

- Radii: 8 px (buttons, inputs, tabs), 12 px (cards), 14 to 16 px (floating panels). Pills only for counts and keycaps.
- Cards: white with a soft, short shadow (`--pf-card-shadow`). No glossy highlights, no inner shading, no tilt.
- Buttons: one solid accent button for the main action (`.pf-btn`); everything else is a white button with a hairline edge (`.pf-btn-soft`) or a quiet text button. No bounce or scale on hover: a fill change only.
- **No status dots or pulsing dots**, anywhere (the owner dislikes them). State is a word in a tinted badge (`.hub-state`) or plain text. `.pf-dot` renders nothing.
- **Status only when something is wrong.** No "Online" pills. The Mac toolbar's `StatusChip` is empty while the backend runs.
- Harnesses show with their own official logos (`agents/HarnessLogo.tsx`, files in `public/logos/harness/` from Lobe Icons 1.104.0), and only where a harness is chosen: the setup panel, Settings › Agent harness and the office setup. An agent's face, card, name tag and chat header never say which harness it runs on.
- People and agents show as **sticker portraits** (`hub/Face.tsx`): a head-and-shoulders cut-out of their Rocketbox avatar (`public/models/characters/portraits/*.webp`, made by `scripts/characters/portraits.mjs`) with a white sticker edge and a soft shadow on a soft round tile. Polly the companion shows as its pixel visor, not a portrait.

## Mac app chrome

- The toolbar is see-through over the office: the wordmark on the left, no section tabs (other sections are in the Go menu, ⌘1 to ⌘5), and on the right only a status button when the backend is starting, offline or failing.
- The office's native loading screen is dark with a small spinner, so it fades straight into the title screen.
- The menu bar holds Polly's icon as a template image with a small menu: "Polly is on" or "Polly is off", Turn Polly on or off, Companion settings.

## Themes

- One theme: the light default. No `data-theme` variants and no dark styles. Seasonal decor changes only the CEO office's 3D room, never the 2D UI (`interior/seasons/`).

## How to explore new looks

- Try bigger new styles on a stand-alone page in `design-lab/` with several variants side by side before changing the app, unless the owner asks for the change directly.
- The owner shares numbered inspiration images and expects variants built from them.
- No "AI slop": no gradients on text, sparkles, decorative glows or toy-like shapes.

## Before and after

- Status: ~~a green dot and "Online"~~ → nothing while fine; "Offline" in a warn-tinted badge when not.
- A panel's actions: ~~three purple buttons~~ → one accent "Approve team", the rest `.pf-btn-soft` or text buttons.
- Colour in code: ~~`color: #5b4bff`~~ → `var(--polly-purple)` in CSS, `brand.purple` in TS, `Brand.purple` in Swift.
