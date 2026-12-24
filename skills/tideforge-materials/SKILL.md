---
name: tideforge-materials
description: Tideforge PBR material and texture presets (wood, steel, brass, glass, fabric, stone, leather, plastic, concrete, emissive) with hex colors, roughness and metallic values, plus texture and alpha rules. Load when choosing or fixing colors/materials.
---

# Materials & palette presets

Materials live in `palette: { key: { ... } }` and are referenced by key in `part(name, geometry, "key")`.
Spec: `{ color, roughness?, metallic?, alpha?, emissive?, emissiveStrength?, doubleSided?, texture? }`.
Defaults when omitted: roughness 0.78, metallic 0, alpha 1. Color is sRGB `#rrggbb`.

## Copy-paste palette pieces

```ts
// wood
oak:      { color: "#8a5a32", roughness: 0.80, metallic: 0.02, texture: "wood" },
walnut:   { color: "#4a2f1e", roughness: 0.82, metallic: 0.02, texture: "wood" },
teak:     { color: "#9a6e42", roughness: 0.76, metallic: 0.02, texture: "wood" },
painted:  { color: "#7a2f2a", roughness: 0.42, metallic: 0.04 },              // painted wood/metal
// metals (metallic 0.85-0.95)
steel:    { color: "#8a9199", roughness: 0.32, metallic: 0.90, texture: "metal" },
iron:     { color: "#2c3038", roughness: 0.48, metallic: 0.85, texture: "metal" },
brass:    { color: "#c39445", roughness: 0.30, metallic: 0.92, texture: "metal" },
copper:   { color: "#b46a3c", roughness: 0.34, metallic: 0.90, texture: "metal" },
gold:     { color: "#d4af37", roughness: 0.22, metallic: 0.95 },
aluminum: { color: "#b8bcc2", roughness: 0.28, metallic: 0.88, texture: "metal" },
// soft / matte (metallic 0)
canvas:   { color: "#c9b58a", roughness: 0.92, metallic: 0.0, texture: "fabric" },
leather:  { color: "#5a3b26", roughness: 0.72, metallic: 0.0 },
rubber:   { color: "#1d1f22", roughness: 0.92, metallic: 0.0 },
plastic:  { color: "#d8d8d8", roughness: 0.42, metallic: 0.0 },
ceramic:  { color: "#e8e2d6", roughness: 0.25, metallic: 0.0 },
// stone / building
stone:    { color: "#7c7a74", roughness: 0.86, metallic: 0.02, texture: "stone" },
concrete: { color: "#9a9a96", roughness: 0.90, metallic: 0.0 },
brick:    { color: "#8d4b3a", roughness: 0.88, metallic: 0.0, texture: "stone" },
slate:    { color: "#3c4248", roughness: 0.82, metallic: 0.02, texture: "stone" },
// glass / emissive
glass:    { color: "#a8c8d8", roughness: 0.08, metallic: 0.0, alpha: 0.35, doubleSided: true },
darkglass:{ color: "#22303a", roughness: 0.10, metallic: 0.10 },               // opaque, no sorting issues
lamp:     { color: "#ffd58a", roughness: 0.30, metallic: 0.0, emissive: "#ff9d2e", emissiveStrength: 0.9 },
```

## Rules

- **Metallic** only for real metals: 0.85–0.95. Wood, stone, cloth, leather, rubber, plastic, ceramic, glass: 0–0.05 (dark glass 0.1).
- **Roughness**: polished metal/glass/ceramic 0.05–0.3; brushed metal 0.3–0.5; plastic/paint 0.35–0.5; wood 0.65–0.85; stone/brick/concrete 0.8–0.92; fabric/leather/rubber 0.7–0.95.
- **Color** comes from the reference images: sample 3–5 dominant hex values, keep the palette 3–6 entries. Don't invent neon colors for realistic objects; keep one accent color.
- **Textures**: `wood | metal | fabric | stone | checker`. Procedural, tileable, embedded in GLB (adds bytes, box-projected at 0.5 tiles/m). Use on large readable surfaces; skip on tiny parts. Built-in geometry gets UVs automatically; TF045 means a textured primitive without UVs (custom/external geometry) → remove the texture or use built-in geometry.
- **Alpha** (`alpha < 1`) exports alphaMode BLEND (info TF043) and needs back-to-front sorting in engines. Use only for glass/water/fx; prefer opaque `darkglass` when unsure. `doubleSided: true` with glass.
- **Emissive**: lamp shades, windows, screens, flames. `emissive` glow hex + `emissiveStrength` 0.5–1.5; base color can be the same warm tone.
- **Unused palette keys** warn (TF042) — delete them or use them. Names unique; keys lowercase/camelCase.
- Prefer 1–2 textured materials + 2–4 flat materials; too many textures inflate GLB bytes and blur at 1K.
