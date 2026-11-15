// Mounts one cull model: builds and registers it in an effect (so StrictMode's mount, unmount,
// mount leaves exactly one registration) and renders its group.

import { useEffect, useState } from "react";
import { type CullModel, type CullModelSpec, registerCullModel } from "./registry";

export type CullModelBuild = () => { spec: CullModelSpec; dispose?: () => void };

/** `build` must be stable (memoised by the parent); a new function rebuilds the model. */
export function CullModelView({ build }: { build: CullModelBuild }) {
  const [model, setModel] = useState<CullModel | null>(null);
  useEffect(() => {
    const { spec, dispose } = build();
    const reg = registerCullModel(spec);
    setModel(reg.model);
    return () => {
      reg.unregister();
      dispose?.();
      setModel(null);
    };
  }, [build]);
  return model ? <primitive object={model.group} /> : null;
}
