// The map feature's part inside the world canvas: the dust of a teleport. It draws nothing and
// runs nothing per frame until a burst starts; each burst unmounts itself when it has played.

import { useThree } from "@react-three/fiber";
import { useEffect, useSyncExternalStore } from "react";
import { Mesh } from "three";
import { useTheme } from "../interior/themeStore";
import { DustEffect, dustMaterial, dustProbeGeometry } from "./DustEffect";
import { mapUi } from "./mapUi";

const bursts = () => mapUi.get().bursts;
const warm = () => mapUi.get().warm;

export function MapScene() {
  const list = useSyncExternalStore(mapUi.subscribe, bursts);
  const wanted = useSyncExternalStore(mapUi.subscribe, warm);
  const theme = useTheme();
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);

  // The first time the map is opened (or G is pressed), compile the dust shader off-screen, so
  // the first teleport does not pay for it. Once per page.
  useEffect(() => {
    if (!wanted) return;
    const material = dustMaterial(theme, "land");
    const probe = new Mesh(dustProbeGeometry(), material);
    probe.frustumCulled = false;
    const done = () => material.dispose();
    const compile = (gl as unknown as { compileAsync?: (o: Mesh, c: typeof camera) => Promise<unknown> }).compileAsync;
    if (compile) compile.call(gl, probe, camera).then(done, done);
    else {
      gl.compile(probe, camera);
      done();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  if (list.length === 0) return null;
  return (
    <>
      {list.map((b) => (
        <DustEffect key={b.id} burst={b} theme={theme} />
      ))}
    </>
  );
}
