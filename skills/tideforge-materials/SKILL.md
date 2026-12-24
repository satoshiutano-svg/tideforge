---
name: tideforge-materials
description: Tideforge PBR materials: complete copy-paste palette blocks for wooden props, furniture, vehicles, buildings and lanterns, plus roughness, metallic, texture, alpha and emissive rules. Load when choosing or fixing colors and materials.
---

# Materials & complete palettes

Palette entries live in `defineAsset({ palette: { key: { ... } } })`; `part(name, geometry, "key")` picks one.
Spec: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`. Defaults: roughness 0.78, metallic 0, alpha 1. Color is sRGB `#rrggbb`.

**Pick the block closest to your object, copy it whole into the recipe, then adjust hex colors to the reference.** Use 3–6 keys and use every key you keep.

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
  paint: { color: "#b23a32", roughness: 0.38, metallic: 0.08 },
  glass: { color: "#22303a", roughness: 0.10, metallic: 0.10 },
  rubber: { color: "#1d1f22", roughness: 0.92, metallic: 0.0 },
  trim: { color: "#2a2e33", roughness: 0.55, metallic: 0.25 },
  chrome: { color: "#b8bcc2", roughness: 0.28, metallic: 0.88, texture: "metal" },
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
  slab: { color: "#8c8982", roughness: 0.88, metallic: 0.0, texture: "stone" },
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

- **Metallic** only for real metals: 0.85–0.95. Wood, stone, cloth, leather, rubber, plastic, ceramic, glass: 0–0.05 (dark glass 0.1).
- **Roughness**: polished metal/glass/ceramic 0.05–0.3; brushed metal 0.3–0.5; plastic/paint 0.35–0.5; wood 0.65–0.85; stone/brick/concrete 0.8–0.92; fabric/leather/rubber 0.7–0.95.
- **Colors** come from the reference: 3–5 dominant hex values, one accent color; no neon on realistic objects.
- **Textures**: `wood | metal | fabric | stone | checker` — tileable, embedded in the GLB (adds bytes, box-projected 0.5 tiles/m). Put on large readable surfaces, skip tiny parts. Built-in geometry gets UVs automatically; `TF045` = textured geometry without UVs.
- **Alpha** (`alpha < 1`) exports BLEND (needs sorting in engines). Use only for glass/water/fx; when unsure use opaque dark glass `{ color: "#22303a", roughness: 0.1, metallic: 0.1 }`. Glass with alpha also needs `doubleSided: true`.
- **Emissive**: lamp shades, windows, screens, flames → `emissive: "#ff9d2e", emissiveStrength: 0.5–1.5`; base color can be the same warm tone.
- Unused palette keys warn (`TF042`) — delete or use them. Keys lowercase/camelCase, unique.
- Prefer 1–2 textured materials + 2–4 flat materials; too many textures inflate GLB bytes.
