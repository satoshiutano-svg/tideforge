---
name: tideforge-materials
description: Realistic PBR materials: copy-paste palette blocks (props, furniture, vehicles, buildings, lanterns), 17 presets, maps/baked maps, roughness/metallic/alpha/emissive rules. Load when choosing or fixing materials.
---

# Materials & complete palettes

Palette: `defineAsset({ palette: { key: {...} } })`; `part(name, geom, "key")` picks one. Spec `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture?, maps?, mapSize?, baked? }` (defaults roughness 0.78, metallic 0, alpha 1; color `#rrggbb`).
**Copy the closest block, adjust hex to reference, 4–8 keys, use every key.**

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

- **Texture every major surface by default:** kinds `wood metal fabric stone brick concrete rust leather paint skin nylon ripstop denim rubber camo checker`; flat only glass, emissive, tiny parts. `paint` painted metal, `rust` weathered steel, `brick` masonry, `concrete` slabs, `stone` rock/roof, `fabric/nylon/ripstop/denim` cloth, `leather` straps, `skin` bodies, `camo` gear, `rubber` tyres. Reuse kinds (`TF021`).
- **Presets:** `materialPreset(name, overrides?)` → full PBR spec (`maps` + `mapSize` 256): `skin` `skinDark` `nylon` `ripstop` `camo` `denim` `leather` `leatherBlack` `rubber` `polymer` `gunmetal` `steel` `brass` `wornMetal` `glass` `canvas` `mud`.
- **Maps:** `maps: { albedo?, normal?, orm?, normalScale? }` (tileable kinds) or `baked: { size, albedo, normal, orm }` (from `bakeMaps`); `mapSize` 256 default, 512, 1024, 2048. Embedded in GLB, drawn in previews; UVs auto (`TF045`).
- **Metallic:** metals 0.85–0.95; dielectrics (wood, stone, cloth, leather, rubber, plastic, ceramic, glass) 0–0.05 (dark glass 0.1); painted metal 0–0.2.
- **Roughness:** polished metal/glass/ceramic 0.05–0.3; brushed metal 0.3–0.5; paint/plastic 0.35–0.5; wood 0.65–0.85; stone/brick/concrete 0.8–0.92; fabric/leather/rubber 0.7–0.95.
- **Colors** from reference: 3–5 muted hex values + one accent, no neon. Split panels/trim into keys for tonal variation.
- **Alpha** (`alpha < 1`) = BLEND; only glass/water/fx with `doubleSided: true`. **Emissive:** lamps/windows/flames → `emissive: "#ff9d2e", emissiveStrength: 0.5–1.5`.
- Unused palette keys warn (`TF042`); keys lowercase/camelCase, unique.
