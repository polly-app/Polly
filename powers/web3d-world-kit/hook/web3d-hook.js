// web3d-hook: lets the web3d-world-kit tools look at and measure any three.js page.
//
// Copy this file into your app (no dependencies; it only uses the objects you pass in).
// Install it in development only:
//
//   // plain three.js
//   import { installWeb3dHook } from "./web3d-hook.js";
//   if (import.meta.env.DEV) installWeb3dHook({ renderer, scene, camera });
//
//   // React Three Fiber: see Web3dHook.tsx next to this file, or:
//   const { gl, scene, camera } = useThree();
//   useEffect(() => installWeb3dHook({ renderer: gl, scene, camera }), [gl, scene, camera]);
//
// Call `window.__web3d.setReady(false)` while your world is still loading and `setReady(true)`
// when it is done, if loading takes a while. The tools wait for `ready`.
//
// What it does: counts draw calls and triangles over EVERY pass (main, shadows, probes, render
// targets) by reading the renderer's counters with autoReset off; times frames with rAF; counts
// draws per object by wrapping renderBufferDirect for a few frames; holds a camera for
// screenshots. It changes nothing else.

const VERSION = 1;

function round(n, d = 2) {
  return Math.round(n * 10 ** d) / 10 ** d;
}

function nameOf(o) {
  return o.name || `${o.type}#${o.id}`;
}

function pathOf(o) {
  const parts = [];
  for (let p = o; p && parts.length < 6; p = p.parent) parts.push(p.name || p.type);
  return parts.reverse().join("/");
}

function namedParent(o) {
  for (let p = o.parent; p; p = p.parent) if (p.name) return p.name;
  return "";
}

function materialName(m) {
  if (!m) return "";
  if (Array.isArray(m)) return m.map(materialName).join(",");
  return m.name || m.type;
}

// Bytes per texel by three.js format constants for the common compressed formats; plain RGBA is 4.
const COMPRESSED_1B = new Set([36492, 33779, 37808, 37496]); // BPTC, DXT5, ASTC 4x4, ETC2 EAC
const COMPRESSED_HALF = new Set([33776, 36196, 37492]); // DXT1, ETC1, ETC2 RGB

function textureBytes(t) {
  const img = Array.isArray(t.image) ? t.image[0] : t.image;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  const faces = Array.isArray(t.image) ? t.image.length : 1;
  let bpt = 4;
  if (t.isCompressedTexture) bpt = COMPRESSED_HALF.has(t.format) ? 0.5 : COMPRESSED_1B.has(t.format) ? 1 : 1;
  else if (t.type === 1016) bpt = 8; // HalfFloat
  else if (t.type === 1015) bpt = 16; // Float
  const mips = t.generateMipmaps || (t.mipmaps?.length ?? 0) > 1 ? 4 / 3 : 1;
  return w * h * bpt * mips * faces;
}

function sceneTextures(scene) {
  const found = new Map();
  const add = (v) => {
    if (v && v.isTexture) found.set(v.uuid, v);
  };
  scene.traverseVisible((o) => {
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const k in m) add(m[k]);
      if (m.uniforms) for (const k in m.uniforms) add(m.uniforms[k]?.value);
    }
  });
  add(scene.environment);
  add(scene.background);
  let bytes = 0;
  for (const t of found.values()) bytes += textureBytes(t);
  return { count: found.size, mb: round(bytes / 1048576, 1) };
}

function p95(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

export function installWeb3dHook({ renderer, scene, camera, getCamera } = {}) {
  if (!renderer || !scene || (!camera && !getCamera)) throw new Error("installWeb3dHook needs { renderer, scene, camera }");
  const cam = () => (getCamera ? getCamera() : camera);
  const info = renderer.info;
  // Count across every render call of a frame, not just the last one.
  info.autoReset = false;

  let held = null;
  const prevBefore = scene.onBeforeRender;
  // Runs after the app's own per-frame code (R3F useFrame, controls), so a held view wins.
  scene.onBeforeRender = function (...args) {
    if (held) {
      const c = cam();
      c.position.set(...held.pos);
      c.lookAt(...held.target);
      if (held.fov && c.isPerspectiveCamera && c.fov !== held.fov) {
        c.fov = held.fov;
        c.updateProjectionMatrix();
      }
      c.updateMatrixWorld();
    }
    return prevBefore?.apply(this, args);
  };

  const frames = (n) =>
    new Promise((resolve) => {
      let left = n;
      const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });

  const api = {
    version: VERSION,
    ready: true,
    setReady(v) {
      api.ready = !!v;
    },
    info() {
      const c = cam();
      const gl = renderer.getContext();
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        canvas: [renderer.domElement.width, renderer.domElement.height],
        pixelRatio: renderer.getPixelRatio(),
        camera: { pos: c.position.toArray().map((v) => round(v)), fov: c.fov ?? null },
        programs: info.programs?.length ?? 0,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        sceneTextures: sceneTextures(scene),
        objects: (() => {
          let n = 0;
          scene.traverse(() => n++);
          return n;
        })(),
      };
    },
    /** Holds the camera at pos, looking at target, until release(). */
    async view({ pos, target, fov }) {
      held = { pos, target, fov };
      await api.settle();
      return true;
    },
    release() {
      held = null;
      return true;
    },
    /** Waits for a few drawn frames. */
    async settle({ frames: n = 8 } = {}) {
      await frames(n);
      return true;
    },
    /** Frame times and per-frame calls and triangles over `seconds`. */
    async sample(seconds = 5) {
      const times = [];
      const calls = [];
      const tris = [];
      const programs0 = info.programs?.length ?? 0;
      let last = performance.now();
      let c0 = info.render.calls;
      let t0 = info.render.triangles;
      const end = last + seconds * 1000;
      await new Promise((resolve) => {
        const tick = (now) => {
          times.push(now - last);
          calls.push(info.render.calls - c0);
          tris.push(info.render.triangles - t0);
          last = now;
          c0 = info.render.calls;
          t0 = info.render.triangles;
          if (now < end) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      times.shift();
      calls.shift();
      tris.shift();
      const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
      return {
        frames: times.length,
        seconds,
        fps: round(1000 / Math.max(mean(times), 0.001), 1),
        frameP50Ms: round([...times].sort((a, b) => a - b)[Math.floor(times.length / 2)] ?? 0),
        frameP95Ms: round(p95(times)),
        frameMaxMs: round(Math.max(0, ...times)),
        longFrames: times.filter((t) => t > 50).length,
        drawCalls: Math.round(mean(calls)),
        drawCallsMax: Math.max(0, ...calls),
        triangles: Math.round(mean(tris)),
        trianglesMax: Math.max(0, ...tris),
        newPrograms: (info.programs?.length ?? 0) - programs0,
        textureMB: sceneTextures(scene).mb,
      };
    },
    /** Who draws the frame: draws per object over a few frames, by pass. */
    async top(seconds = 2, limit = 300) {
      const orig = renderer.renderBufferDirect;
      const acc = new Map();
      const totals = { main: [0, 0], shadow: [0, 0], other: [0, 0] };
      renderer.renderBufferDirect = function (camera_, scene_, geometry, material, object, group) {
        const c = info.render.calls;
        const t = info.render.triangles;
        const r = orig.call(this, camera_, scene_, geometry, material, object, group);
        const pass = scene_ === null ? "shadow" : renderer.getRenderTarget() === null ? "main" : "other";
        const dc = info.render.calls - c;
        const dt = info.render.triangles - t;
        totals[pass][0] += dc;
        totals[pass][1] += dt;
        let a = acc.get(object);
        if (!a) acc.set(object, (a = { calls: { main: 0, shadow: 0, other: 0 }, tris: { main: 0, shadow: 0, other: 0 }, material: "" }));
        a.calls[pass] += dc;
        a.tris[pass] += dt;
        if (pass !== "shadow" && !a.material) a.material = materialName(material);
        return r;
      };
      let n = 0;
      try {
        const end = performance.now() + seconds * 1000;
        await new Promise((resolve) => {
          const tick = (now) => {
            n++;
            if (now < end) requestAnimationFrame(tick);
            else resolve();
          };
          requestAnimationFrame(tick);
        });
      } finally {
        if (renderer.renderBufferDirect !== orig) renderer.renderBufferDirect = orig;
      }
      const per = (v) => round(v / Math.max(n, 1), 1);
      const rows = [...acc.entries()].map(([o, a]) => {
        const pos = o.getWorldPosition ? o.getWorldPosition(o.position.clone()).toArray().map((v) => round(v)) : null;
        return {
          name: nameOf(o),
          type: o.type,
          path: pathOf(o),
          parent: namedParent(o),
          material: a.material,
          geometry: o.geometry?.uuid?.slice(0, 8) ?? "",
          instances: o.isInstancedMesh ? o.count : 1,
          pos,
          calls: per(a.calls.main + a.calls.shadow + a.calls.other),
          shadowCalls: per(a.calls.shadow),
          triangles: per(a.tris.main + a.tris.shadow + a.tris.other),
          shadowTriangles: per(a.tris.shadow),
        };
      });
      rows.sort((a, b) => b.calls - a.calls || b.triangles - a.triangles);
      return {
        frames: n,
        perFrame: Object.fromEntries(Object.entries(totals).map(([k, [c, t]]) => [k, { calls: per(c), triangles: Math.round(t / Math.max(n, 1)) }])),
        objects: rows.slice(0, limit),
        dropped: Math.max(0, rows.length - limit),
      };
    },
    /** Objects by name (substring), with position, triangles and material. */
    find(name, limit = 30) {
      const out = [];
      scene.traverse((o) => {
        if (out.length >= limit || !nameOf(o).toLowerCase().includes(String(name).toLowerCase())) return;
        const pos = o.position.clone();
        o.getWorldPosition?.(pos);
        const idx = o.geometry?.index?.count ?? o.geometry?.attributes?.position?.count ?? 0;
        out.push({ name: nameOf(o), type: o.type, path: pathOf(o), visible: o.visible, pos: pos.toArray().map((v) => round(v)), triangles: Math.floor(idx / 3) * (o.isInstancedMesh ? o.count : 1), material: materialName(o.material) });
      });
      return out;
    },
    uninstall() {
      held = null;
      scene.onBeforeRender = prevBefore;
      info.autoReset = true;
      delete window.__web3d;
    },
  };
  window.__web3d = api;
  return () => api.uninstall();
}
