// The Asset_Loader: one GLTF loading setup for Optimized_Assets (KTX2 textures through the BasisU
// transcoder, EXT_meshopt_compression geometry, MSFT_lod levels), with a fallback to the
// Source_Asset when the decoders are missing or the optimized file fails to load.
//
// - `configureLoaders(gl)` must run once a renderer exists (it is idempotent); loads wait for it.
// - `AssetGLTFLoader` is the loader class for R3F's `useLoader`; `extendGltf` configures any other
//   GLTFLoader (for example the one drei's `useGLTF` creates) the same way.
// - The BasisU transcoder is served from `./basis/` (copied there by `pnpm assets`), so it resolves
//   to polly://app/basis/ in the app. The meshopt decoder is an ES module with its WebAssembly
//   inlined, bundled into the build by Vite.
// - With no ASTC, BC7, ETC2 or S3TC support, KTX2Loader transcodes to RGBA32 and the scene renders.

import { type CompressedTexture, type Object3D, type Texture, type WebGLRenderer } from "three";
import { GLTFLoader, type GLTF, type GLTFLoaderPlugin, type GLTFParser } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { registerTexture } from "../perf/renderStats";

const BASE = import.meta.env.BASE_URL;
/** Loads give up waiting for `configureLoaders` after this long and use the Source_Assets. */
const CONFIGURE_TIMEOUT_MS = 4000;

/**
 * The optimized files that exist, from `models-opt/index.json` (written by the pipeline), fetched
 * once. Null when there is no index (the pipeline did not run, e.g. toktx was missing at build
 * time): then every model loads from its source with no failed request.
 */
let index: Promise<Set<string> | null> | null = null;
function optimizedIndex(): Promise<Set<string> | null> {
  index ??= fetch(`${BASE}models-opt/index.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { files?: unknown } | null) => (j && Array.isArray(j.files) ? new Set(j.files.filter((f): f is string => typeof f === "string")) : null))
    .catch(() => null);
  return index;
}
const optimizedPath = (url: string) => url.slice(url.lastIndexOf("models-opt/") + "models-opt/".length);

/** `…/models/x.glb` → `…/models-opt/x.glb`. */
export const optimizedUrl = (url: string) => url.replace(/(^|\/)models\//, "$1models-opt/");
/** `…/models-opt/x.glb` → `…/models/x.glb`. */
export const sourceUrl = (url: string) => url.replace(/(^|\/)models-opt\//, "$1models/");

const ktx2 = new KTX2Loader().setTranscoderPath(`${BASE}basis/`);
let configured = false;
let resolveRenderer: (ok: boolean) => void = () => {};
const rendererReady = new Promise<boolean>((resolve) => {
  resolveRenderer = resolve;
});

let warned = false;
function warnOnce(message: string, error?: unknown) {
  if (warned) return;
  warned = true;
  console.warn(`[assets] ${message}; loading the source models instead.`, error ?? "");
}

let decoders: Promise<boolean> | null = null;
/**
 * True once both decoders are loaded and work here; false if either cannot be used, or if no
 * renderer was configured within CONFIGURE_TIMEOUT_MS of the first optimized load.
 */
function decodersReady(): Promise<boolean> {
  decoders ??= Promise.race([rendererReady, new Promise<boolean>((r) => setTimeout(() => r(false), CONFIGURE_TIMEOUT_MS))]).then(async (ok) => {
    if (!ok) {
      warnOnce("configureLoaders() was not called in time");
      return false;
    }
    try {
      await MeshoptDecoder.ready;
      if (!MeshoptDecoder.supported) throw new Error("meshopt decoder unsupported (no WebAssembly)");
      await ktx2.init();
      return true;
    } catch (e) {
      warnOnce("the BasisU transcoder or meshopt decoder failed to load", e);
      return false;
    }
  });
  return decoders;
}

/** Sets up KTX2 support for this renderer. Idempotent; call it before or while models load. */
export function configureLoaders(gl: WebGLRenderer): void {
  if (configured) return;
  configured = true;
  ktx2.detectSupport(gl);
  resolveRenderer(true);
}

/** Whether Optimized_Assets are used (decoders loaded and working). */
export const optimizedAssetsAvailable = () => decodersReady();

/**
 * Loads a standalone KTX2 texture with the shared transcoder (its Web Workers do the transcoding).
 * Rejects when the decoders are unusable here, so the caller can fall back to the source image.
 */
export async function loadKtx2(url: string): Promise<CompressedTexture> {
  if (!(await decodersReady())) throw new Error("KTX2 transcoder unavailable");
  return ktx2.loadAsync(url);
}

/**
 * MSFT_lod: three.js loads only the scene's own nodes, so the lower levels (detached nodes) would
 * be dropped. This loads them and puts them on the owning object as `userData.lods`, highest
 * detail first: `[lod1]` for props, `[lod1, impostor]` for vegetation and city detail. The
 * impostor's `userData.impostor` holds its bounds and view count (from the pipeline).
 */
class MsftLodPlugin implements GLTFLoaderPlugin {
  readonly name = "MSFT_lod";
  constructor(private readonly parser: GLTFParser) {}
  async afterRoot(): Promise<void> {
    const nodes: { extensions?: { MSFT_lod?: { ids: number[] } } }[] = this.parser.json.nodes ?? [];
    await Promise.all(
      nodes.map(async (def, index) => {
        const ids = def.extensions?.MSFT_lod?.ids;
        if (!ids?.length) return;
        const owner: Object3D = await this.parser.getDependency("node", index);
        owner.userData.lods = await Promise.all(ids.map((id) => this.parser.getDependency("node", id)));
      }),
    );
  }
}

/** Configures a GLTFLoader for Optimized_Assets (KTX2, meshopt, MSFT_lod). */
export function extendGltf(loader: GLTFLoader): void {
  loader.setKTX2Loader(ktx2);
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => new MsftLodPlugin(parser));
}

/** Every texture used by the materials under `root`, each once. */
export function collectTextures(root: Object3D, out = new Set<Texture>()): Set<Texture> {
  root.traverse((o) => {
    const material = (o as { material?: unknown }).material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material])
      for (const value of Object.values(m as object)) if ((value as Texture | null)?.isTexture) out.add(value as Texture);
  });
  return out;
}

type OnLoad = (gltf: GLTF) => void;
type OnProgress = (event: ProgressEvent) => void;
type OnError = (error: unknown) => void;

/** One parse per URL for the page's life, whatever key R3F's `useLoader` caches it under. */
const parsed = new Map<string, Promise<GLTF>>();

/**
 * GLTFLoader for R3F's `useLoader` (`useLoader(AssetGLTFLoader, url)`). An optimized URL waits for
 * the decoders and the index; when the decoders are unusable or the file is not in the index it
 * loads the Source_Asset directly, and when a listed file fails to load it falls back once and
 * logs once. Pass `models-opt/` URLs (see `optimizedUrl`); the choice is made per file.
 *
 * Results are cached per URL: R3F caches by the whole input array, so a preload of many URLs and
 * a Character's single-URL load would otherwise parse the same file twice, with two sets of
 * textures on the GPU.
 */
export class AssetGLTFLoader extends GLTFLoader {
  constructor() {
    super();
    extendGltf(this);
  }

  override load(url: string, onLoad: OnLoad, onProgress?: OnProgress, onError?: OnError): void {
    let p = parsed.get(url);
    if (!p) {
      p = new Promise<GLTF>((resolve, reject) => this.loadWithFallback(url, resolve, onProgress, reject));
      parsed.set(url, p);
      p.catch(() => parsed.delete(url));
    }
    p.then(onLoad, onError);
  }

  private loadWithFallback(url: string, onLoad: OnLoad, onProgress?: OnProgress, onError?: OnError): void {
    const optimized = url !== sourceUrl(url);
    const done: OnLoad = (gltf) => {
      // Counted in the Texture_Memory_Estimate whether or not a material shows them yet.
      for (const t of collectTextures(gltf.scene)) registerTexture(t);
      onLoad(gltf);
    };
    if (!optimized) return super.load(url, done, onProgress, onError);
    void Promise.all([decodersReady(), optimizedIndex()]).then(([ok, files]) => {
      if (!ok || !files?.has(optimizedPath(url))) return super.load(sourceUrl(url), done, onProgress, onError);
      super.load(url, done, onProgress, (error) => {
        warnOnce(`could not load ${url}`, error);
        super.load(sourceUrl(url), done, onProgress, onError);
      });
    });
  }
}
