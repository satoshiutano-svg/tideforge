---
name: tideforge-materials
description: Tideforge realistic PBR materials: complete copy-paste palette blocks for wooden props, furniture, vehicles, buildings and lanterns, plus texture-every-surface defaults, roughness, metallic, alpha and emissive rules. Load when choosing or fixing colors and materials.
---

# Materials & complete palettes

Palette entries live in `defineAsset({ palette: { key: { ... } } })`; `part(name, geometry, "key")` picks one. Spec: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }` (defaults roughness 0.78, metallic 0, alpha 1; color `#rrggbb`).
**Pick the closest block, copy it whole, adjust hex to the reference, use 4–8 keys and every key.**

## Wooden prop (crate, chest, barrel, cart)
```ts
palette: {
  oak: { color: "#8a5a32", roughness: 0.80, metallic: 0.02, texture: "wood" },
  iron: { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
  brass: { color: "#c39445", roughness: 0.30, metallic: 0.92, texture: "metal" },
},
```

## Outdoor furniture (bench, table, chair)
```ts
palette: {
  teak: { color: "#9a6e42", roughness: 0.76, metallic: 0.02, texture: "wood" },
  steel: { color: "#8a9199", roughness: 0.32, metallic: 0.90, texture: "metal" },
  canvas: { color: "#c9b58a", roughness: 0.92, metallic: 0.0, texture: "fabric" },
  iron: { color: "#2a2e31", roughness: 0.48, metallic: 0.86, texture: "metal" },
},
```

## Vehicle (car, cart, boat hull + trim)
```ts
palette: {
  paint: { color: "#b23a32", roughness: 0.38, metallic: 0.08, texture: "paint" },
  glass: { color: "#22303a", roughness: 0.10, metallic: 0.10 },
  rubber: { color: "#1d1f22", roughness: 0.92, metallic: 0.0 },
  trim: { color: "#2a2e33", roughness: 0.55, metallic: 0.25, texture: "paint" },
  chrome: { color: "#b8bcc2", roughness: 0.28, metallic: 0.88, texture: "metal" },
  leather: { color: "#3a2a22", roughness: 0.78, metallic: 0.0, texture: "leather" },
  lamp: { color: "#ffe2a8", roughness: 0.30, metallic: 0.0, emissive: "#ffb347", emissiveStrength: 0.8 },
},
```

## Building (hut, house, shed)

```ts
palette: {
  siding: { color: "#8a6a48", roughness: 0.82, metallic: 0.02, texture: "wood" },
  trim: { color: "#5a4430", roughness: 0.78, metallic: 0.02, texture: "wood" },
  door: { color: "#6b3a28", roughness: 0.80, metallic: 0.02, texture: "wood" },
  roof: { color: "#3c4248", roughness: 0.85, metallic: 0.02, texture: "stone" },
  masonry: { color: "#9c5a44", roughness: 0.88, metallic: 0.0, texture: "brick" },
  slab: { color: "#8c8982", roughness: 0.88, metallic: 0.0, texture: "concrete" },
  glass: { color: "#a8c8d8", roughness: 0.08, metallic: 0.0, alpha: 0.4, doubleSided: true },
},
```

## Lantern / lamp / emissive prop

```ts
palette: {
  iron: { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
  brass: { color: "#c39445", roughness: 0.30, metallic: 0.92, texture: "metal" },
  glass: { color: "#a8c8d8", roughness: 0.08, metallic: 0.0, alpha: 0.35, doubleSided: true },
  flame: { color: "#ffd58a", roughness: 0.30, metallic: 0.0, emissive: "#ff9d2e", emissiveStrength: 1.0 },
},
```

## Rules

- **Texture every major surface by default:** `wood | metal | fabric | stone | brick | concrete | rust | leather | paint | skin | nylon | ripstop | denim | rubber | camo`. Flat only for glass, emissive, tiny parts. Match: painted metal `paint`; weathered steel `rust`; masonry `brick`; slabs `concrete`; rock/roof `stone`; cloth `fabric`/`nylon`/`ripstop`/`denim`; straps `leather`; bodies `skin`; gear `camo`; tyres `rubber`. `materialPreset("steel"|"camo"|...)` returns full PBR materials. Reuse kinds to keep GLB small (`TF021`).
- **Metallic:** metals 0.85–0.95; dielectrics (wood, stone, cloth, leather, rubber, plastic, ceramic, glass) 0–0.05 (dark glass 0.1); painted metal 0–0.2.
- **Roughness:** polished metal/glass/ceramic 0.05–0.3; brushed metal 0.3–0.5; paint/plastic 0.35–0.5; wood 0.65–0.85; stone/brick/concrete 0.8–0.92; fabric/leather/rubber 0.7–0.95.
- **Colors** from reference: 3–5 muted hex values + one accent, no neon. Split panels/trim into keys for tonal variation.
- **Textures** are tileable, embedded in GLB on authored UVs (1 unit = 1 m), drawn in previews. Geometry gets UVs automatically (`TF045` = missing UVs). Add `maps:{albedo?,normal?,orm?,normalScale?}` for PBR maps.
- **Alpha** (`alpha < 1`) = BLEND; use only for glass/water/fx with `doubleSided: true`. **Emissive:** lamps/windows/flames → `emissive: "#ff9d2e", emissiveStrength: 0.5–1.5`.
- Unused palette keys warn (`TF042`); keys lowercase/camelCase, unique.
