// The lesson kit's 3D pane: a lit three.js scene on paper, orbit and zoom, and the helpers the brain
// draws with (materials in the palette, labels, arrows, lines, tubes, flows, grid, axes, highlight,
// focus). Every helper takes a `step`: the part appears then (it pops in) and stays.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { colour, PALETTE } from "./palette";
import { post, stepOf, type Core } from "./core";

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
  private floor: THREE.Mesh | null = null;
  /** The user turned or zoomed the view: a resize no longer refits it. */
  private moved = false;

  constructor(readonly core: Core, readonly pane: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    pane.append(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 2000);
    this.camera.position.set(6, 4.5, 8);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d3ff, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(5, 9, 6);
    this.scene.add(sun);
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
      post({ type: "interact" });
    });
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
    const opacity = typeof o.opacity === "number" ? o.opacity : 1;
    const m = new THREE.MeshStandardMaterial({
      color: colour(c),
      roughness: typeof o.roughness === "number" ? o.roughness : 0.48,
      metalness: typeof o.metalness === "number" ? o.metalness : 0.05,
      transparent: opacity < 1,
      opacity,
      wireframe: o.wireframe === true,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
      depthWrite: opacity >= 1,
    });
    if (o.emissive) {
      m.emissive = new THREE.Color(colour(o.emissive));
      m.emissiveIntensity = 0.4;
    }
    return m;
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

  private addFloor(s: THREE.Sphere): void {
    if (this.floor) return;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(91,75,255,0.16)");
    grad.addColorStop(1, "rgba(91,75,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(s.radius * 1.3, 48), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2;
    const box = new THREE.Box3();
    for (const o of this.fitted) box.expandByObject(o);
    floor.position.set(s.center.x, (box.isEmpty() ? s.center.y - s.radius : box.min.y) - s.radius * 0.02, s.center.z);
    floor.renderOrder = -1;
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

export { THREE };
