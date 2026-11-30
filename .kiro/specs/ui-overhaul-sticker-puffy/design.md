# Design

## Foundation (done first, in this order)
- Brand palette changed in the three synced files: `brand.ts`, `base.css`, `Brand.swift`.
  Keys: `purple #5b4bff` (accent), `lilac #cfc6ff`, `blue #5aa2ff`, `lime #d8ff3a`,
  `yellow #ffd23f`, `white`, `ink #1a1446`. `pink` is gone; old uses were swapped
  (alerts to purple, failed states to red, decoration to lime). AccentColor asset is `#5b4bff`.
- Fonts bundled in `web/public/fonts/` (Anton, Urbanist variable, OFL licenses). `base.css`
  declares the `@font-face` rules. They land in the app at `Contents/Resources/web/fonts/`.
- `web/src/office/ui/puffy.css` holds the `--pf-*` tokens and `.pf-*` classes. Since 2026-11-19 they
  carry the professional look. The sky variants `.pf-sky`, `.pf-sky.pf-lilac` and `.pf-sky.pf-lime`
  are kept, and all three are the same neutral page `#f7f7f9`.

## Workstreams (run in parallel, one owner each)
| Stream | Owns | Must not touch |
| --- | --- | --- |
| A. macOS chrome | `apps/macos/**` (fonts registration via `project.yml` / Info.plist) | `web/**` |
| B. Tablet screens | `web/src/office/hub/**` except stream D files; the `.hub-hud` button | `.hub-backdrop`, `.hub-device` rules, `HubCamera.tsx`, `HubScene.tsx`, `hub/device/**` |
| C. In-world panels | `web/src/office/explore/`, `agents/`, `teams/`, `interior/*.css`, `interior/Tablet.tsx`, `perf/`, `web/src/overlay/`, `web/src/canvas/` | `characters/**` (another session), `hub/**`, 3D scenery |
| D. 3D iPad | new `web/src/office/hub/device/**`, `HubCamera.tsx`, `HubScene.tsx`, the device wrapper in `Hub.tsx`, device rules moved out of `hub.css` | screen content inside `.hub-screen` |

Shared files (`base.css`, `puffy.css`, `brand.ts`, `Brand.swift`): add tokens or classes only at
the end, never change existing values. Re-read a file right before editing it (others edit too).

## 3D iPad approach (stream D)
- Keep the screen as DOM for crisp, interactive text. Draw the iPad body and glass in 3D, in a
  second transparent R3F canvas over the DOM screen (`device/DeviceStage.tsx`, `device/IPad.tsx`).
  The screen opening is cut out of that canvas with a depth-only mask, and the DOM screen sits
  exactly in the 3D screen rectangle.
- During the raise/lower motion the DOM screen follows with a matching CSS 3D transform; at rest
  it is flat (no transform) so text is sharp.
- Glass: a sheen shader drawn in the 3D canvas over the DOM screen (it shifts with the tilt and
  the pointer), plus `MeshPhysicalMaterial` (clearcoat, low roughness) and an environment map on the
  body so edges catch light.
- No hands: both simple shaped hands and a posed rigged hand model were tried and looked worse
  than none, so the iPad floats on its own. It holds still once raised (no idle sway) and fills
  the window, 16 px from the edges, its shape following the window between 16:10 and 4:3.
- Camera: replace the FOV-only zoom with a short dolly-free "look down at the tablet" ease
  (lens plus a small pitch offset applied after other camera owners), with a soft background blur
  or dim behind the iPad.
- Must keep: Tab/E/Esc keys, focus into the screen, `prefers-reduced-motion`, 60 fps on an M-series Mac.

## Verification
- `cd web && pnpm typecheck && pnpm test` and `pnpm exec vite build`.
- Stream A: `make build`.
- Screenshots in the browser (`make web-dev`, open `office.html`) for web streams.

## Changed from plan (synced 2026-12-01, from code at c85d54e)
- Look: Sticker + Puffy on the web screens -> the professional look of 2026-11-19 (neutral page, system font, small radii, no dots). `web/src/office/ui/puffy.css`, `.kiro/steering/design.md`.
- Sky variants: blue, lilac and lime gradients -> one neutral page colour `#f7f7f9` for all three. `web/src/office/ui/puffy.css`.
- Mac app: a restyled tab bar (`TabPill`) -> no tabs; sections are in the Go menu. `apps/macos/Polly/App/RootView.swift` (no `TabPill.swift` at HEAD).
- Mac app pages: kept the Sticker + Puffy look and the Anton and Urbanist fonts. `apps/macos/Polly/App/Navigation/PageScaffold.swift`, `apps/macos/Polly/App/BrandFonts.swift`.
- Tablet tab bar as a puffy dock or pill bar -> a sidebar of sections. `web/src/office/hub/hub.css`.
- iPad held in both hands with idle sway -> floats on its own and holds still once raised (`Hands.tsx` was built, then removed). `web/src/office/hub/device/IPad.tsx`, `web/src/office/hub/device/motion.ts`.
- 3D layer: "a layer pinned to the camera, or a second canvas" -> a second transparent canvas with a depth-only mask for the screen opening. `web/src/office/hub/device/DeviceStage.tsx`, `web/src/office/hub/device/IPad.tsx`.
- Glass sheen: a CSS highlight layer -> a shader mesh in the 3D canvas. `web/src/office/hub/device/IPad.tsx`.
