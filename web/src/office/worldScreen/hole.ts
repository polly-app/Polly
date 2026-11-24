// The material of a live screen's hole: drawn opaque (no blending), it writes clear pixels and so
// leaves a see-through hole in the canvas where the screen's HTML shows. One for the session, so
// the interior prewarm can compile its program before the first live screen opens.

import { ShaderMaterial } from "three";

export const SCREEN_HOLE = new ShaderMaterial({ fragmentShader: "void main() { gl_FragColor = vec4(0.0); }" });
