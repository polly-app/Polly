# Interior textures

`pnpm textures` (from `web/`) encodes the interior's tiling textures (`public/textures/interior/`)
to KTX2 with Basis Universal, using the `ktx2-encoder` npm package (WebAssembly), so it needs
nothing installed outside `node_modules`. `manifest.mjs` lists each texture, its maps, where it
comes from and the encoder settings per map role; `build.mjs` does the work.

- Colour and normal maps: UASTC (ASTC 4x4 or BC7 on the GPU, 1 byte a texel), Zstandard.
- Roughness maps: ETC1S (ETC2 on Apple GPUs, half a byte a texel).
- Full mip chains; flipped at encode time so they map exactly like the source images did.

Both the KTX2 files and their sources are committed: the sources are the runtime fallback (used
when the transcoder cannot load, or with `?noktx2` in the URL to check it). The run also writes
`src/office/interior/textureIndex.json`, which the app imports to know, without a request, which
KTX2 files exist (with a content hash for cache busting) and each map's mean colour (shown until
the texture arrives). A map is re-encoded only when its source or settings change; the whole set
takes about a minute. `scripts/textures/__tests__` fails when the KTX2 files are stale.

```
pnpm textures                  # encode what changed, generate missing derived sources
pnpm textures --fetch          # also download missing sources (Poly Haven, ambientCG; CC0)
pnpm textures --force --fetch  # re-download, regenerate and re-encode everything
pnpm textures --only leather   # one entry
```

## Adding a texture

1. Add an entry to `manifest.mjs`: either a source already in the folder, or a `fetch` source
   (Poly Haven asset id, or ambientCG id with its file names) and the `size` per map. Keep 1k for
   colour maps seen up close, 512 for normal and roughness maps unless the detail is visible.
2. `pnpm textures --fetch`, then reference the maps from `surfaces.ts` or `floorTextures.ts`.
3. A new surface also goes in `SURFACES` (surfaces.ts), which the prewarm compiles.

Generated textures (`generate`) are drawn in `build.mjs` from other sources, with a fixed seed:
`slats_oak` (oak slats on black felt, a 44 mm pitch) comes from `oak_veneer_01`; `carpet_game` (the
Game Room's slate carpet with a quiet confetti of brand colours) is drawn from nothing.
