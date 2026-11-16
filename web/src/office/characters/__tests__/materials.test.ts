import { describe, expect, it } from "vitest";
import { Color, MeshStandardMaterial, ShaderLib, Texture, UniformsUtils, type WebGLProgramParametersWithUniforms } from "three";
import { CHARACTER_LIGHT, farMaterial, prepareMaterial, updateCharacterLight } from "../materials";

/** Runs a material's onBeforeCompile on the stock standard shader, as the renderer would. */
function compiled(m: MeshStandardMaterial) {
  const shader = {
    vertexShader: ShaderLib.standard.vertexShader,
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: UniformsUtils.clone(ShaderLib.standard.uniforms),
  } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, null as never);
  return shader;
}

function avatarMaterial(name: string) {
  const m = new MeshStandardMaterial({ map: new Texture(), roughnessMap: new Texture() });
  m.name = name;
  return m;
}

describe("character materials", () => {
  it("patches skin with wrapped diffuse, the rim light and one shared program", () => {
    const head = prepareMaterial(avatarMaterial("m005_head")) as MeshStandardMaterial;
    const body = prepareMaterial(avatarMaterial("m005_body")) as MeshStandardMaterial;
    const fs = compiled(head).fragmentShader;
    expect(fs).toContain("pollyIrradiance");
    expect(fs).toContain("pollySpecTint");
    expect(fs).toContain("pollyRimLight");
    expect(fs).toContain("RE_Direct( pollyKey");
    expect(fs).not.toContain("#include <lights_physical_pars_fragment>");
    expect(head.customProgramCacheKey()).toBe(body.customProgramCacheKey());
    expect(head.roughness).toBeLessThan(1);
  });

  it("gives the far variant the same shading plus the mip bias, in a program of its own", () => {
    const near = prepareMaterial(avatarMaterial("f001_body")) as MeshStandardMaterial;
    const far = farMaterial(near) as MeshStandardMaterial;
    const fs = compiled(far).fragmentShader;
    expect(fs).toContain("pollyIrradiance");
    expect(fs).toContain("texture2D( map, vMapUv, 1.5 )");
    expect(far.customProgramCacheKey()).not.toBe(near.customProgramCacheKey());
  });

  it("draws hair with alpha-to-coverage and a hair-tinted highlight; keeps it on the near material", () => {
    const hair = prepareMaterial(avatarMaterial("m005_opacity")) as MeshStandardMaterial;
    expect(hair.alphaToCoverage).toBe(true);
    expect(hair.alphaTest).toBeGreaterThan(0);
    expect(hair.envMap).toBeNull();
    expect(farMaterial(hair)).toBe(hair);
    expect(compiled(hair).fragmentShader).toContain("diffuseColor.rgb / max(");
  });

  it("eases the shared key and rim lights between outdoors and the interior, once per frame", () => {
    const head = prepareMaterial(avatarMaterial("m005_head")) as MeshStandardMaterial;
    const { uniforms } = compiled(head);
    const key = uniforms.pollyKeyLight.value as Color;
    const rim = uniforms.pollyRimLight.value as Color;
    const expected = (place: keyof typeof CHARACTER_LIGHT) => {
      const l = CHARACTER_LIGHT[place];
      return { key: new Color(l.key).multiplyScalar(l.keyStrength), rim: new Color(l.rim).multiplyScalar(l.rimStrength) };
    };
    for (let f = 0; f < 200; f++) updateCharacterLight(1000 + f, 0.1, false, "default");
    expect(key.r).toBeCloseTo(expected("outdoor").key.r, 3);
    expect(rim.b).toBeCloseTo(expected("outdoor").rim.b, 3);
    updateCharacterLight(2000, 0.1, true, "halloween");
    const step = key.r;
    updateCharacterLight(2000, 0.1, true, "halloween"); // same frame: no second step
    expect(key.r).toBe(step);
    for (let f = 1; f < 200; f++) updateCharacterLight(2000 + f, 0.1, true, "halloween");
    expect(key.g).toBeCloseTo(expected("halloween").key.g, 3);
    expect(rim.r).toBeCloseTo(expected("halloween").rim.r, 3);
  });
});
