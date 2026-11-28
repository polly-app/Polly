// The lesson frame's styles: the paper stage, the panes (side by side for "3d+2d"), the label chips
// and their leader lines, and the sliders. Injected by the kit itself (the frame's policy allows
// inline styles and nothing from the network).

import { brand } from "../../../shared/brand";

export default `
html, body { margin: 0; height: 100%; overflow: hidden; background: #fbfaff; font: 13px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; color: ${brand.ink}; -webkit-font-smoothing: antialiased; }
#stage { position: fixed; inset: 0; display: grid; grid-template-columns: 1fr; background:
  radial-gradient(circle at 1px 1px, rgba(26,20,70,.09) 1px, transparent 1.4px) 0 0 / 18px 18px,
  radial-gradient(120% 90% at 50% 0%, #ffffff 0%, #f6f4ff 60%, #efecfd 100%); }
#stage[data-mode="3d+2d"] { grid-template-columns: 1fr 1fr; }
.pane { position: relative; min-width: 0; min-height: 0; overflow: hidden; }
.pane-2d { background: rgba(255,255,255,.72); }
#stage[data-mode="3d+2d"] .pane-2d { border-left: 1px solid rgba(26,20,70,.08); }
.pane canvas { display: block; outline: none; touch-action: none; }
svg.plot { display: block; cursor: grab; touch-action: none; user-select: none; }
svg.plot:active { cursor: grabbing; }
svg.leaders { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.labels { position: absolute; inset: 0; pointer-events: none; }
.chip { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 6px; padding: 4px 9px 4px 7px;
  border-radius: 8px; background: #fff; box-shadow: 0 0 0 1px rgba(26,20,70,.14), 0 4px 10px -6px rgba(26,20,70,.45);
  font-weight: 600; font-size: 12.5px; white-space: nowrap; opacity: 0; transition: opacity .3s; will-change: transform; }
.chip i { width: 7px; height: 7px; border-radius: 50%; background: var(--c); flex: none; }
.chip[data-on="1"] { opacity: .8; }
.chip[data-now="1"] { opacity: 1; box-shadow: 0 0 0 1.5px var(--c), 0 6px 14px -6px rgba(26,20,70,.5); }
.controls { position: absolute; left: 12px; bottom: 12px; display: flex; flex-wrap: wrap; gap: 8px; max-width: calc(100% - 24px); }
.controls:empty { display: none; }
.ctl { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 10px; background: rgba(255,255,255,.94);
  box-shadow: 0 0 0 1px rgba(26,20,70,.12); font: 600 12px/1 inherit; color: ${brand.ink}; }
.ctl input { width: 140px; accent-color: ${brand.purple}; }
.ctl b { min-width: 34px; font-variant-numeric: tabular-nums; color: ${brand.purple}; }
.ctl-toggle { border: 0; cursor: pointer; }
.ctl-toggle[data-on="1"] { background: ${brand.purple}; color: #fff; }
`;
