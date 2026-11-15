# Asset pipeline

`pnpm assets` (from `web/`) converts every GLB listed in `manifest.json` from `public/models/` into
`public/models-opt/`: LOD1 with `MSFT_lod`, KTX2 textures, meshopt geometry. See the header of
`optimize.mjs` for the steps and options, and `encoders.mjs` for the texture settings per role.

## Generated at build time, not committed

`public/models-opt/` is git-ignored. `pnpm build` (and so `make web-build` and `make build`) runs
the pipeline before `vite build` with `--if-available`:

- with toktx available, it encodes what changed since the last run and Vite copies the result
  into `dist/` (the app bundle). `.cache.json` in the output folder holds one key per asset (source
  hash, manifest entry, encoder version, pipeline code), so a run with nothing to do takes seconds.
  The first full run takes about 20 minutes on an M-series Mac; `--force` redoes everything.
- without toktx, it prints one warning and the build continues with the source models.

At run time `characters/loaders.ts` reads `models-opt/index.json` once and loads, per file, the
optimized model when it is listed and the source model otherwise, so a partial or missing output
folder still works. The source models stay in the bundle as that fallback.

## toktx (KTX-Software >= 4.3)

The KTX2 encoder is `toktx`. The pipeline uses `$TOKTX` if it is set, else `toktx` on `PATH`.

- With Homebrew: `brew install ktx-software`.
- Without it (the formula is missing on some setups), use the official release, unpacked, not
  installed. Nothing is written outside the folder you pick, and no sudo is needed:
  1. Download `KTX-Software-<version>-Darwin-arm64.pkg` from
     https://github.com/KhronosGroup/KTX-Software/releases (4.4.2 was used for the committed
     assets; its SHA-256 is `500bd8f9d63358c3f3a0d83b724c8574436a72c37dc0e4bad90ec1ca38032c3c`,
     the digest GitHub shows for the asset). Check it with `shasum -a 256` and
     `pkgutil --check-signature` (Developer ID Installer: The Khronos Group, Inc.).
  2. `pkgutil --expand-full KTX-Software-<version>-Darwin-arm64.pkg <dir>`
  3. Put `toktx` and the `libktx*.dylib` files side by side as `<tools>/bin/toktx` and
     `<tools>/lib/` (toktx finds libktx through `@executable_path/../lib`; the notarized binary
     ignores `DYLD_LIBRARY_PATH`).
  4. `TOKTX=<tools>/bin/toktx pnpm assets` (or `TOKTX=… make web-build`)

Never commit the binary or the library.

## Debug

`--only <substring>` limits the run; `--skip-textures --out <dir>` writes geometry-only files for
checking quantization and LODs (never into `public/models-opt/`).
