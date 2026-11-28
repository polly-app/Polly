// Blending that never changes the canvas's alpha. The CEO wall screen is live HTML shown through
// a transparent cut-out in the canvas; a glow or a snowflake that wrote alpha over it would turn
// that part of the screen black. Colour blends as usual; the destination alpha is kept.

import { AddEquation, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, type Material, SrcAlphaFactor, ZeroFactor } from "three";

export function keepCanvasAlpha<M extends Material>(m: M, additive: boolean): M {
  m.blending = CustomBlending;
  m.blendEquation = AddEquation;
  m.blendSrc = additive ? OneFactor : SrcAlphaFactor;
  m.blendDst = additive ? OneFactor : OneMinusSrcAlphaFactor;
  m.blendEquationAlpha = AddEquation;
  m.blendSrcAlpha = ZeroFactor;
  m.blendDstAlpha = OneFactor;
  return m;
}
