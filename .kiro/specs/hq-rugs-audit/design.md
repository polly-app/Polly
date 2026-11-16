# Design Document

Find rugs in `interior/furniture.ts`, `FurnitureKit.tsx`, `DressingLayer.tsx`. Typical fix: small Y lift plus `polygonOffset`, `depthWrite` off for thin decals, and consistent `renderOrder`. Check interplay with the baked lightmap and the contact-shadow stamps from cf98241.
