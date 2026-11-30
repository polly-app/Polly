---
name: "look-and-perf-checks"
description: "Let the agent see and measure a running three.js or React Three Fiber page: install the dev-only web3d hook, then use the web3d MCP tools for screenshots from fixed cameras, contact sheets, baselines and screenshot diffs, frame time, draw calls and triangles over every pass, and who draws the most. Use when verifying a 3D change, chasing a perf problem, or setting up visual regression checks."
license: "MIT"
metadata:
  author: "AdithyaVardhanReddyM"
  version: "1.0.0"
---

# Look and perf checks

## Overview

The agent cannot judge a 3D change from code. With a small hook in your page and the web3d
MCP tools it can open the page in headless Chrome on this machine's GPU, hold the camera
anywhere, take pictures, and read exact counts. Then it fixes what it finds in the same turn.

## Prerequisites Checklist

- [ ] Google Chrome or Chromium installed (or `W3D_CHROME` set)
- [ ] Your dev server runs on localhost (the tools only open localhost and file URLs)
- [ ] The hook is installed in development builds (below)

## 1. Install the hook (dev only)

Copy `hook/web3d-hook.js` (and for R3F `hook/Web3dHook.tsx`) from this power into your app.

React Three Fiber:

```tsx
import { Web3dHook } from "./dev/Web3dHook";

<Canvas>
  {import.meta.env.DEV && <Web3dHook ready={worldLoaded} />}
  ...
</Canvas>
```

Plain three.js:

```js
import { installWeb3dHook } from "./dev/web3d-hook.js";
if (import.meta.env.DEV) installWeb3dHook({ renderer, scene, camera });
```

It adds `window.__web3d` and changes nothing else, except `renderer.info.autoReset = false`
so counts cover every pass of a frame. A held camera is applied in `scene.onBeforeRender`, after
your controls and `useFrame`, so it always wins.

## 2. Tools

| Tool | Does |
| --- | --- |
| `page_open url=http://localhost:5173` | Headless Chrome, waits for the hook; returns GPU (Metal, or SwiftShader = software) |
| `page_info` | Canvas, pixel ratio, camera, programs, geometries, texture memory |
| `page_screenshot view={pos,target}` | One PNG from a held camera |
| `page_contact_sheet views=[...]` | Several views tiled with labels |
| `page_perf target=laptop seconds=5` | P50/P95/max frame, long frames, calls, triangles, new programs, texture MB vs budget; saves a report |
| `perf_compare a b` | Two reports side by side |
| `page_perf_top by=object\|geometry\|material` | Who draws the frame, with shadow share |
| `page_find name=` | Objects by name: position, triangles, material |
| `baseline_save` / `screenshot_diff` | Visual regression from a fixed view |
| `page_close` | Done |

Views are world units: `{ "pos": [x, y, z], "target": [x, y, z], "fov": 50, "label": "plaza" }`.

## 3. Loops

### Look
1. `page_open`, then `page_contact_sheet` with 3 to 6 views around what changed (near, mid, far, play camera).
2. Read the PNG. Judge against `world-quality-bar`.
3. Fix, wait for hot reload, repeat from 1.
4. Something odd on screen: `page_find` it by name, or `page_perf_top` to see what it is.

### Perf
1. `page_perf name=before` from a fixed view.
2. Over budget: `page_perf_top` (by object, then geometry and material).
3. Change, reload, `page_perf name=after` from the same view, `perf_compare`.
4. Anything worse or over budget needs an answer before it ships.

### Visual regression
1. `baseline_save view=... path=<repo>/baselines/plaza.png` once, commit it.
2. After changes: `screenshot_diff path=<repo>/baselines/plaza.png` (pass at <= 0.5% changed).
3. Moving things (water, sway, particles, clocks) change on their own: pause them in a dev flag, or raise the threshold.

## Honest numbers

| Number | Trust |
| --- | --- |
| Draw calls, triangles, programs, texture estimates | Exact |
| Frame times on a real GPU (Metal, D3D, GL) | A guide; not a real display or ProMotion |
| Anything on SwiftShader | Counts only; timings mean nothing |

## Troubleshooting

### "The page has no window.__web3d"
The hook is not installed, or only in production. Install it in dev builds and reload.

### Chrome's page crashes at start
Some CI boxes and sandboxes cannot run Chrome's renderer sandbox. The tools retry without it
automatically; set `W3D_CHROME_NO_SANDBOX=1` to skip the first try.

### Screenshots show the app's own camera
The hook holds the camera in `scene.onBeforeRender`. If your app renders with a different
scene object, or sets the camera inside its own `onBeforeRender`, the hold loses. Install the
hook with the scene you pass to `renderer.render`, and move camera writes before the render call.
