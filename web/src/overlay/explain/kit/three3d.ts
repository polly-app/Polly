// The lesson kit's 3D pane: a lit three.js scene on paper, orbit and zoom, and the helpers the brain
// draws with (materials in the palette, labels, arrows, lines, tubes, flows, grid, axes, highlight,
// focus). Every helper takes a `step`: the part appears then (it pops in) and stays.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ParametricGeometry } from "three/examples/jsm/geometries/ParametricGeometry.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { colour, PALETTE } from "./palette";
import { stepOf, type Core } from "./core";

type Vec = [number, number, number];
type Target = THREE.Object3D | THREE.Vector3 | Vec | number[];
type Opts = { step?: unknown; color?: unknown; [k: string]: unknown };

const vec = (v: Target | unknown, fallback: Vec = [0, 0, 0]): THREE.Vector3 => {
  if (v instanceof THREE.Object3D) return v.getWorldPosition(new THREE.Vector3());
  if (v instanceof THREE.Vector3) return v.clone();
  if (Array.isArray(v) && v.length >= 2) return new THREE.Vector3(Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2] ?? 0) || 0);
  return new THREE.Vector3(...fallback);
};

const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

export class Stage3D {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly controls: OrbitControls;
  private lines: LineMaterial[] = [];
  private home: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private glide: { from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; start: number; ms: number } | null = null;
  private highlights: { mat: THREE.MeshStandardMaterial; step: number; base: THREE.Color; baseI: number; color: THREE.Color }[] = [];
  private focuses: { step: number; target: Target | Target[] | "all"; distance?: number }[] = [];
  private flows: { mesh: THREE.InstancedMesh; curve: THREE.CatmullRomCurve3; count: number; speed: number }[] = [];
  /** Objects that count when the camera fits the scene (not grids, not floors). */
  readonly fitted: THREE.Object3D[] = [];
  private floor: THREE.Group | null = null;
  private sun: THREE.DirectionalLight;
  /** The user turned or zoomed the view: a resize no longer refits it. */
  private moved = false;

  constructor(readonly core: Core, readonly pane: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    // Soft shadows ground the model; cutaways clip with planes local to a part's materials.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;
    pane.append(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 2000);
    this.camera.position.set(6, 4.5, 8);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3ff, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(5, 9, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    const fill = new THREE.DirectionalLight(0xe8e4ff, 0.5);
    fill.position.set(-6, 3, -4);
    this.scene.add(fill);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("start", () => {
      this.glide = null;
      this.moved = true;
    });
    // A trackpad pinch in Safari's engine (the Mac app) comes as gesture events, not ctrl+wheel.
    pinch(this.renderer.domElement, () => this.camera.position.distanceTo(this.controls.target), (d) => this.dollyTo(d));
    new ResizeObserver(() => this.resize()).observe(pane);
    this.resize();
    core.addRenderer((t) => this.render(t));
    core.onStep((n) => this.stepChanged(n));
  }

  resize(): void {
    const { width, height } = this.pane.getBoundingClientRect();
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = `${width}px`;
    this.renderer.domElement.style.height = `${height}px`;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    for (const m of this.lines) m.resolution.set(width, height);
    // A new shape (full screen, a resized window): fit again unless the user has moved the view.
    if (this.home && !this.moved) this.fit();
  }

  /** A world point on the whole stage (labels are laid out over both panes). */
  project(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const pane = this.pane.getBoundingClientRect();
    const stage = this.core.root.getBoundingClientRect();
    return { x: pane.left - stage.left + ((v.x + 1) / 2) * pane.width, y: pane.top - stage.top + ((1 - v.y) / 2) * pane.height };
  }

  private render(t: number): void {
    if (this.glide) {
      const k = Math.min(1, (performance.now() - this.glide.start) / this.glide.ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(this.glide.from, this.glide.to, e);
      this.controls.target.lerpVectors(this.glide.fromT, this.glide.toT, e);
      if (k >= 1) this.glide = null;
    }
    for (const h of this.highlights) {
      const on = this.core.step === h.step;
      h.mat.emissive.copy(on ? h.color : h.base);
      h.mat.emissiveIntensity = on ? 0.35 + 0.25 * Math.sin(t * 4) : h.baseI;
    }
    const m = new THREE.Matrix4();
    for (const f of this.flows) {
      if (!f.mesh.visible) continue;
      for (let i = 0; i < f.count; i++) {
        const u = (((i / f.count + t * 0.12 * f.speed) % 1) + 1) % 1;
        m.makeTranslation(f.curve.getPointAt(u));
        f.mesh.setMatrixAt(i, m);
      }
      f.mesh.instanceMatrix.needsUpdate = true;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  // --- Building ------------------------------------------------------------------------------

  /** Adds an object at its step; meshes get a soft ink outline unless `outline: false`. */
  add<T extends THREE.Object3D>(obj: T, opts: Opts = {}, fit = true): T {
    if (!(obj instanceof THREE.Object3D)) throw new TypeError("kit.add takes a three.js object (a Mesh, a Group…).");
    if (opts.outline !== false) {
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.geometry?.attributes?.position && o.geometry.attributes.position.count < 60000 && !o.userData.noOutline) {
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 28), new THREE.LineBasicMaterial({ color: PALETTE.ink, transparent: true, opacity: 0.28 }));
          edges.userData.noOutline = true;
          edges.raycast = () => {};
          o.add(edges);
        }
      });
    }
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh && !o.userData.noShadow) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.scene.add(obj);
    if (fit) this.fitted.push(obj);
    const step = stepOf(opts);
    const base = obj.scale.clone();
    this.core.reveal({
      step,
      show: (on, animate) => {
        obj.visible = on;
        if (on && animate) {
          const start = performance.now();
          this.core.hold(420);
          const grow = () => {
            const k = Math.min(1, (performance.now() - start) / 420);
            obj.scale.copy(base).multiplyScalar(Math.max(0.001, 0.55 + 0.45 * easeOutBack(k)));
            if (k < 1) requestAnimationFrame(grow);
            else obj.scale.copy(base);
          };
          grow();
        }
      },
    });
    return obj;
  }

  mat(c?: unknown, o: Opts = {}): THREE.MeshStandardMaterial {
    const finish = typeof o.finish === "string" ? FINISHES[o.finish] : undefined;
    if (o.finish === "glass") {
      // Clear glass or a see-through casing: what is inside shows through.
      const g = new THREE.MeshPhysicalMaterial({
        color: colour(c ?? "white"), roughness: 0.08, metalness: 0, transmission: 0.92, thickness: 0.4, ior: 1.45,
        transparent: true, opacity: typeof o.opacity === "number" ? o.opacity : 1, side: THREE.DoubleSide,
      });
      return g as unknown as THREE.MeshStandardMaterial;
    }
    const opacity = typeof o.opacity === "number" ? o.opacity : 1;
    const Make = finish?.clearcoat ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const m = new Make({
      color: colour(c),
      roughness: typeof o.roughness === "number" ? o.roughness : finish?.roughness ?? 0.48,
      metalness: typeof o.metalness === "number" ? o.metalness : finish?.metalness ?? 0.05,
      ...(finish?.clearcoat ? { clearcoat: finish.clearcoat, clearcoatRoughness: 0.25 } : {}),
      transparent: opacity < 1,
      opacity,
      wireframe: o.wireframe === true,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: opacity >= 1,
    });
    if (o.emissive || o.finish === "glow") {
      m.emissive = new THREE.Color(colour(o.emissive ?? c));
      m.emissiveIntensity = o.finish === "glow" ? 1.1 : 0.4;
    }
    return m;
  }

  // --- Building blocks for detailed models ----------------------------------------------------

  /** A box with rounded edges (casings, blocks, keys). */
  roundedBox(w = 1, h = 1, d = 1, r = 0.06, segments = 4): THREE.BufferGeometry {
    return new RoundedBoxGeometry(w, h, d, segments, Math.min(r, Math.min(w, h, d) / 2 - 1e-4));
  }

  /** A solid of revolution from a profile of [radius, height] points (pistons, bottles, nozzles, lenses). */
  lathe(profile: number[][], segments = 64): THREE.BufferGeometry {
    return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments);
  }

  /** A flat outline of [x, y] points pushed into depth, with a soft bevel (gears, brackets, wings),
   *  centred on its depth. Holes: arrays of points. */
  extrude(outline: number[][], depth = 0.5, o: Opts = {}): THREE.BufferGeometry {
    const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
    if (Array.isArray(o.holes)) for (const h of o.holes as number[][][]) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    const bevel = typeof o.bevel === "number" ? o.bevel : Math.min(0.04, depth * 0.1);
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 24 });
    g.translate(0, 0, -depth / 2);
    return g;
  }

  /** A surface z = f(x, y), or any (u, v) -> [x, y, z] (fields, membranes, potentials). */
  surface(f: (u: number, v: number) => number[], segments = 64): THREE.BufferGeometry {
    return new ParametricGeometry((u, v, target) => {
      const p = f(u, v);
      target.set(Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0);
    }, segments, segments);
  }

  /** `count` copies of `obj` around a circle (bolts, blades, fins, teeth, cylinders of an engine
   *  seen end-on): a Group, not added yet. Axis "y" by default; copies face outwards. */
  around(obj: THREE.Object3D, count: number, o: Opts = {}): THREE.Group {
    const g = new THREE.Group();
    const n = Math.max(1, Math.min(400, Math.round(count)));
    const r = typeof o.radius === "number" ? o.radius : 1;
    const axis = o.axis === "x" || o.axis === "z" ? o.axis : "y";
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (typeof o.start === "number" ? o.start : 0);
      const c = obj.clone();
      const ring = new THREE.Group();
      c.position.x += r;
      ring.add(c);
      ring.rotation[axis] = a;
      g.add(ring);
    }
    return g;
  }

  /** `count` copies of `obj`, each `offset` further on (cells, layers, rungs, a row of cylinders). */
  row(obj: THREE.Object3D, count: number, offset: number[] = [1, 0, 0]): THREE.Group {
    const g = new THREE.Group();
    const n = Math.max(1, Math.min(400, Math.round(count)));
    for (let i = 0; i < n; i++) {
      const c = obj.clone();
      c.position.add(new THREE.Vector3(Number(offset[0]) || 0, Number(offset[1]) || 0, Number(offset[2]) || 0).multiplyScalar(i));
      g.add(c);
    }
    return g;
  }

  /** Cuts `obj` open along a plane so its inside shows (an engine block, a heart, a cell): keeps the
   *  side below `at` on `axis` ("x", "y" or "z"; `keep: "above"` for the other side). The cut faces
   *  show their inside colour. From `step` on (before it the part is whole). */
  cutaway(obj: THREE.Object3D, o: Opts = {}): void {
    const axis = o.axis === "y" || o.axis === "z" ? o.axis : "x";
    const at = typeof o.at === "number" ? o.at : 0;
    const normal = new THREE.Vector3(axis === "x" ? -1 : 0, axis === "y" ? -1 : 0, axis === "z" ? -1 : 0);
    if (o.keep === "above") normal.negate();
    const plane = new THREE.Plane(normal, o.keep === "above" ? -at : at);
    const step = stepOf(o);
    const mats: THREE.Material[] = [];
    obj.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        m.material = list.map((x) => {
          const c = x.clone();
          c.side = THREE.DoubleSide;
          mats.push(c);
          return c;
        });
        if (!Array.isArray(m.material) || m.material.length === 1) m.material = (m.material as THREE.Material[])[0];
      }
    });
    this.core.maxStep = Math.max(this.core.maxStep, step);
    const apply = (n: number) => mats.forEach((m) => {
      m.clippingPlanes = n >= step ? [plane] : [];
      m.needsUpdate = true;
    });
    apply(this.core.step);
    this.core.onStep(apply);
  }

  label(target: Target, text: string, opts: Opts = {}) {
    if (!(target instanceof THREE.Object3D) && !(target instanceof THREE.Vector3) && !Array.isArray(target)) throw new TypeError("kit.label takes an object or [x, y, z].");
    const world = () => (target instanceof THREE.Object3D ? labelPoint(target) : vec(target));
    const visible = () => !(target instanceof THREE.Object3D) || isShown(target);
    return this.core.label(text, () => (visible() ? this.project(world()) : null), opts);
  }

  arrow(from: Target, to: Target, opts: Opts = {}): THREE.Group {
    const a = vec(from);
    const b = vec(to);
    const dir = b.clone().sub(a);
    const len = Math.max(0.001, dir.length());
    const width = typeof opts.width === "number" ? opts.width : Math.max(0.025, Math.min(0.09, len * 0.035));
    const head = Math.min(len * 0.35, width * 5);
    const m = this.mat(opts.color ?? "ink");
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(width, width, len - head, 20), m);
    shaft.position.y = (len - head) / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(width * 2.6, head, 28), m);
    tip.position.y = len - head / 2;
    g.add(shaft, tip);
    g.position.copy(a);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.add(g, { ...opts, outline: false });
    if (typeof opts.label === "string" && opts.label) this.label(a.clone().lerp(b, 0.6), opts.label, { step: opts.step, color: opts.color ?? "ink" });
    return g;
  }

  line(points: Target[], opts: Opts = {}): Line2 {
    const pts = points.map((p) => vec(p));
    const geo = new LineGeometry();
    geo.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]));
    const mat = new LineMaterial({ color: new THREE.Color(colour(opts.color ?? "ink")).getHex(), linewidth: typeof opts.width === "number" ? opts.width : 2.5, dashed: opts.dashed === true, dashSize: 0.18, gapSize: 0.12, worldUnits: false });
    const { width, height } = this.pane.getBoundingClientRect();
    mat.resolution.set(width || 800, height || 600);
    this.lines.push(mat);
    const line = new Line2(geo, mat);
    if (opts.dashed === true) line.computeLineDistances();
    this.add(line, { ...opts, outline: false });
    return line;
  }

  tube(points: Target[], opts: Opts = {}): THREE.Mesh {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => vec(p)));
    const r = typeof opts.radius === "number" ? opts.radius : 0.05;
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, points.length * 12), r, 14, false), this.mat(opts.color ?? "blue", opts));
    return this.add(mesh, { ...opts, outline: false });
  }

  flow(points: Target[], opts: Opts = {}): THREE.InstancedMesh {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => vec(p)));
    const count = Math.max(2, Math.min(400, Number(opts.count) || 24));
    const size = typeof opts.size === "number" ? opts.size : 0.06;
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 12, 8), this.mat(opts.color ?? "sky", { emissive: opts.color ?? "sky" }), count);
    this.flows.push({ mesh, curve, count, speed: typeof opts.speed === "number" ? opts.speed : 1 });
    return this.add(mesh, { ...opts, outline: false });
  }

  grid(opts: Opts = {}): THREE.GridHelper {
    const size = typeof opts.size === "number" ? opts.size : 10;
    const g = new THREE.GridHelper(size, Math.round(size * 2), 0xc9c2f0, 0xe6e2fb);
    if (typeof opts.y === "number") g.position.y = opts.y;
    return this.add(g, { ...opts, outline: false }, false);
  }

  axes(opts: Opts = {}): THREE.Group {
    const len = typeof opts.length === "number" ? opts.length : 3;
    const names = Array.isArray(opts.labels) ? opts.labels.map(String) : ["x", "y", "z"];
    const g = new THREE.Group();
    const tips: Vec[] = [[len, 0, 0], [0, len, 0], [0, 0, len]];
    const colours = ["red", "green", "blue"];
    tips.forEach((tip, i) => this.arrow([0, 0, 0], tip, { step: opts.step, color: colours[i], width: 0.025 }));
    tips.forEach((tip, i) => names[i] && this.label([tip[0] * 1.06, tip[1] * 1.06, tip[2] * 1.06], names[i], { step: opts.step, color: colours[i] }));
    return g;
  }

  highlight(obj: THREE.Object3D, opts: Opts = {}): void {
    const step = stepOf(opts);
    const color = new THREE.Color(colour(opts.color ?? "yellow"));
    obj.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
        // Its own material, so the glow does not spread to parts that share it.
        o.material = o.material.clone();
        const mat = o.material as THREE.MeshStandardMaterial;
        this.highlights.push({ mat, step, base: mat.emissive.clone(), baseI: mat.emissiveIntensity, color });
      }
    });
    this.core.maxStep = Math.max(this.core.maxStep, step);
  }

  /** At `step` the camera glides to frame `target`; "all" glides back to the whole scene. */
  focus(target: Target | Target[] | "all", opts: Opts = {}): void {
    const step = stepOf(opts);
    this.focuses.push({ step, target, distance: typeof opts.distance === "number" ? opts.distance : undefined });
    this.core.maxStep = Math.max(this.core.maxStep, step);
  }

  // --- The view ------------------------------------------------------------------------------

  private bounds(objs: (Target)[]): (THREE.Sphere & { box: THREE.Box3 }) | null {
    const box = new THREE.Box3();
    for (const o of objs) {
      if (o instanceof THREE.Object3D) box.expandByObject(o);
      else if (o instanceof THREE.Vector3) box.expandByPoint(o);
      else box.expandByPoint(vec(o));
    }
    if (box.isEmpty()) return null;
    const s = box.getBoundingSphere(new THREE.Sphere());
    s.radius = Math.max(s.radius, 0.2);
    return Object.assign(s, { box });
  }

  /** Where the camera stands to show a box, from the usual three-quarter angle: the nearest
   *  distance at which all its corners are inside the view with a margin (room for labels). */
  private viewOf(s: THREE.Sphere & { box: THREE.Box3 }, distance?: number): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const dir = this.home && this.moved ? this.camera.position.clone().sub(this.controls.target).normalize() : new THREE.Vector3(0.62, 0.48, 0.95).normalize();
    const target = s.box.getCenter(new THREE.Vector3());
    if (distance !== undefined) return { pos: target.clone().add(dir.clone().multiplyScalar(distance)), target };
    const { min, max } = s.box;
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
    const cam = this.camera.clone();
    const fits = (d: number) => {
      cam.position.copy(target).add(dir.clone().multiplyScalar(d));
      cam.lookAt(target);
      cam.updateMatrixWorld();
      return corners.every((c) => {
        const p = c.clone().project(cam);
        return p.z < 1 && Math.abs(p.x) < 0.8 && Math.abs(p.y) < 0.78;
      });
    };
    let lo = s.radius * 0.3;
    let hi = s.radius * 8;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return { pos: target.clone().add(dir.multiplyScalar(hi)), target };
  }

  /** Fits the camera to everything the lesson adds (all steps, so the view does not jump). */
  fit(): void {
    // Everything counts, hidden or not: show all for the measure.
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    const s = this.bounds(this.fitted);
    hidden.forEach((o) => (o.visible = false));
    if (!s) return;
    this.camera.near = Math.max(0.01, s.radius / 200);
    this.camera.far = s.radius * 200;
    this.camera.updateProjectionMatrix();
    const v = this.viewOf(s);
    this.camera.position.copy(v.pos);
    this.controls.target.copy(v.target);
    this.controls.minDistance = s.radius * 0.15;
    this.controls.maxDistance = s.radius * 12;
    this.home = { pos: v.pos.clone(), target: v.target.clone() };
    this.addFloor(s);
    this.controls.update();
  }

  /** A soft glow and a shadow catcher under the model; the sun's shadow fitted to it. */
  private addFloor(s: THREE.Sphere): void {
    const box = new THREE.Box3();
    for (const o of this.fitted) box.expandByObject(o);
    const y = (box.isEmpty() ? s.center.y - s.radius : box.min.y) - s.radius * 0.02;
    const shadowCam = this.sun.shadow.camera;
    shadowCam.left = shadowCam.bottom = -s.radius * 1.4;
    shadowCam.right = shadowCam.top = s.radius * 1.4;
    shadowCam.near = 0.01;
    shadowCam.far = s.radius * 8;
    shadowCam.updateProjectionMatrix();
    this.sun.position.copy(s.center).add(new THREE.Vector3(0.45, 1, 0.55).normalize().multiplyScalar(s.radius * 3.5));
    this.sun.target.position.copy(s.center);
    if (this.floor) {
      this.floor.position.y = y;
      return;
    }
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(91,75,255,0.14)");
    grad.addColorStop(1, "rgba(91,75,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(s.radius * 1.3, 48), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    const catcher = new THREE.Mesh(new THREE.CircleGeometry(s.radius * 1.6, 48), new THREE.ShadowMaterial({ opacity: 0.16 }));
    catcher.receiveShadow = true;
    catcher.position.z = 0.001; // just above the glow (the group lies flat: its z is up)
    const floor = new THREE.Group();
    floor.add(glow, catcher);
    floor.rotation.x = -Math.PI / 2;
    floor.children.forEach((m) => (m.renderOrder = -1));
    floor.position.set(s.center.x, y, s.center.z);
    this.floor = floor;
    this.scene.add(floor);
  }

  private glideTo(v: { pos: THREE.Vector3; target: THREE.Vector3 }, ms = 900): void {
    this.glide = { from: this.camera.position.clone(), to: v.pos, fromT: this.controls.target.clone(), toT: v.target, start: performance.now(), ms };
    this.core.hold(ms);
  }

  /** The whole scene, now, with no glide (the brain's picture of the lesson). */
  homeNow(): void {
    this.glide = null;
    this.resize();
    this.fit();
  }

  private stepChanged(n: number): void {
    const f = [...this.focuses].reverse().find((x) => x.step <= n);
    if (!f || f.target === "all") {
      if (this.home && !this.moved && this.focuses.length) this.glideTo({ pos: this.home.pos.clone(), target: this.home.target.clone() });
      return;
    }
    const s = this.bounds(Array.isArray(f.target) && typeof f.target[0] !== "number" ? (f.target as Target[]) : [f.target as Target]);
    if (s) this.glideTo(this.viewOf(s, f.distance));
  }

  /** Stands the camera `d` from what it orbits, within the zoom limits. */
  dollyTo(d: number): void {
    this.glide = null;
    this.moved = true;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, d));
    this.camera.position.copy(this.controls.target).add(offset.setLength(len));
  }

  /** Zooms by a factor of the distance (above 1 is farther). */
  dollyBy(factor: number): void {
    this.dollyTo(this.camera.position.distanceTo(this.controls.target) * factor);
  }

  zoom(dir: number): void {
    this.moved = dir !== 0;
    if (dir === 0) {
      if (this.home) this.glideTo({ pos: this.home.pos.clone(), target: this.home.target.clone() }, 600);
      return;
    }
    const offset = this.camera.position.clone().sub(this.controls.target);
    const len = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length() * (dir > 0 ? 0.8 : 1.25)));
    this.glideTo({ pos: this.controls.target.clone().add(offset.setLength(len)), target: this.controls.target.clone() }, 260);
  }

  /** True when nothing was added. */
  get empty(): boolean {
    return this.fitted.length === 0;
  }
}

/** Material finishes for `kit.mat(colour, {finish})`. */
const FINISHES: Record<string, { roughness: number; metalness: number; clearcoat?: number }> = {
  metal: { roughness: 0.28, metalness: 0.9 },
  brushed: { roughness: 0.45, metalness: 0.8 },
  plastic: { roughness: 0.38, metalness: 0, clearcoat: 0.35 },
  rubber: { roughness: 0.92, metalness: 0 },
  matte: { roughness: 0.8, metalness: 0 },
  ceramic: { roughness: 0.25, metalness: 0, clearcoat: 0.6 },
  glow: { roughness: 0.5, metalness: 0 },
};

/** The top of an object's box: where its label points. */
function labelPoint(o: THREE.Object3D): THREE.Vector3 {
  const box = new THREE.Box3().setFromObject(o);
  if (box.isEmpty()) return o.getWorldPosition(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  return new THREE.Vector3(c.x, box.max.y - (box.max.y - box.min.y) * 0.15, c.z);
}

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Pinch to zoom from Safari's gesture events: `distance` now, set the new one. */
export function pinch(el: HTMLElement | SVGElement, distance: () => number, set: (d: number) => void): void {
  let start = 0;
  const on = (type: string, fn: (scale: number) => void) =>
    el.addEventListener(type, (e: Event) => {
      e.preventDefault();
      fn(Number((e as Event & { scale?: number }).scale) || 1);
    });
  on("gesturestart", () => (start = distance()));
  on("gesturechange", (scale) => start > 0 && set(start / Math.max(0.05, scale)));
  on("gestureend", () => (start = 0));
}

export { THREE };
