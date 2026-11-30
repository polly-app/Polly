// React Three Fiber wrapper for web3d-hook.js. Put it inside <Canvas>, in development only:
//
//   {import.meta.env.DEV && <Web3dHook ready={worldLoaded} />}
//
// `ready` (default true) tells the tools when your world has finished loading.

import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { installWeb3dHook } from "./web3d-hook.js";

type Hook = { setReady(v: boolean): void };

export function Web3dHook({ ready = true }: { ready?: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const get = useThree((s) => s.get);
  useEffect(() => installWeb3dHook({ renderer: gl, scene, getCamera: () => get().camera }), [gl, scene, get]);
  useEffect(() => {
    (window as unknown as { __web3d?: Hook }).__web3d?.setReady(ready);
  }, [ready]);
  return null;
}
