// Worker for large collider BVH builds: the same `build` as the main thread (bvhBuild.ts), on a
// transferred triangle buffer; the result's buffers are transferred back.
import { build } from "./bvhBuild";

type Scope = {
  onmessage: ((ev: MessageEvent<{ id: number; tris: Float32Array }>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};
const scope = self as unknown as Scope;

scope.onmessage = (ev) => {
  const bvh = build(ev.data.tris);
  scope.postMessage({ id: ev.data.id, bvh }, [bvh.tris.buffer, bvh.bounds.buffer, bvh.nodes.buffer]);
};
