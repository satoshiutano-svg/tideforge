---
name: tideforge-look
description: Tideforge visual QA and preview loop for realistic assets: read views.png with a 7-question checklist (including materials, textures and toy-look check), fix visual defects with a defect-to-fix table, and use view angles/modes only when needed. Load when judging or improving a render.
---

# Looking at assets

## Default loop

1. `./tideforge quick recipes/<name>.ts` → `out/<name>/views.png` (fast 1024² 2×2 sheet) + GLB.
2. Open `views.png` once and compare with the reference photos. Fix the **biggest** mismatch, rerun `quick`, view the new sheet again.
3. Blockout is not done: after the structural passes, do one **realism/detail pass** (textures, secondary forms, seams, fasteners, trim, wear), rerun `quick`, and view again.
4. Need one more angle or detail? Use `./tideforge view` (below), not a full rebuild.
5. Only when the user wants a showcase: `./tideforge build recipes/<name>.ts --preview all`.

What `views.png` shows: four orbit renders at elevation 19° — top-left az −35° (front-left 3/4), top-right az 55° (front-right 3/4), bottom-left az 145° (back-right 3/4), bottom-right az 235° (back-left 3/4).

## 7-question visual QA (answer every pass)

1. **Silhouette:** does the outline match the reference?
2. **Proportions:** are width : height : depth and the big part positions right?
3. **Ground:** do all feet touch `y = 0` — nothing floating, sunk or cut off?
4. **Materials & textures (critical):** does every major surface show its texture and read as real wood, metal, stone, brick, fabric, leather or paint — not flat plastic?
5. **PBR values:** do metals read metallic with sharp highlights, rough surfaces matte, paint/glass glossy but not chrome-bright everywhere? Do 3–5 main colors match the reference?
6. **Recognizable in one second:** is the signature feature present?
7. **Realism/detail:** does it look like a real product/prop/vehicle/building, or a toy/blockout? Are there secondary forms, seams, fasteners, trim, wear — without clutter?

Fix the **biggest** failed question first. Max 3 blockout passes + 1 realism/detail pass. If realism is still weak, say so honestly in the report.

## Defect → fix table

| What you see in views.png | Cause | Fix in the recipe |
| --- | --- | --- |
| plastic / toy look | flat colors, no texture, simple shapes | texture every major surface; lower saturation; add bevels, seams, secondary forms |
| flat single-color look | too few materials | 4–8 palette keys with texture per kind; accent on latch/trim/lights/straps |
| greasy or chrome-everything metal | metallic too high on non-metal | only real metals 0.85–0.95; wood/stone/leather/rubber/paint metallic 0–0.05 |
| boxy / programmer art | raw sharp boxes, single slabs | add `bevel: 0.01–0.03` to boxes > 20 cm; split into panels; use `lathe`/`loft`/`sphere` for curves |
| parts floating or sunk | wrong Y position | feet on `y = 0`; centre = `y + height / 2` |
| silhouette wrong | wrong overall size or layout | fix W : H : D first, then move/resize the biggest part |
| muddy / too dark | colors too far from reference | sample brighter hex from the reference; use textures at 0.6–0.92 roughness; metals roughness 0.25–0.4 |
| cluttered, noisy | tiny parts (< 5% silhouette) | delete them; `mergeGeometries` for repeated same-material parts |
| inside-out / dark patches | flipped normals | remove negative `scale`; use built-in primitives; check `--mode normals` |
| messy see-through glass | alpha blending | use opaque dark glass `{color:"#22303a", roughness:0.1, metallic:0.1}` or `alpha:0.35` + `doubleSided:true` |
| flickering coplanar faces | two faces at same spot | offset by `0.002–0.005 m` |
| detail unclear at 1K | too small in full sheet | render a close-up instead of changing the model |

## `view` — one angle without rebuilding

```bash
./tideforge view recipes/<name>.ts --camera closeup --size 512 --fast
./tideforge view recipes/<name>.ts --azimuth 90 --elevation 15 --size 512 --fast
./tideforge view recipes/<name>.ts --mode normals --size 512 --fast
```

- Modes: `beauty` (default), `clay` (shape only), `wireframe` (density/holes), `normals` (shading/winding), `albedo` (flat colors), `uv` (texture stretch).
- Add camera presets to the recipe (`eye` and `target` in world metres, `fov` 30–45):
  `views: { hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 }, closeup: { eye: [0.6, 0.65, 0.7], target: [0, 0.47, 0], fov: 32 } }`
- Flags: `--azimuth LIST`, `--elevation N`, `--fov N`, `--size N`, `--no-ground`, `--no-ssao`, `--out DIR`, `--json`, `-q`. Full reference: `docs/CLI.md`.

## Stop rule

- Don't render `--preview all`, multiple modes or big 2K sheets unless the default view leaves a real question.
- View each image once per pass; fix the biggest mismatch only.
- Stop when the views show no visible structural mismatch and the realism pass is done; report the remaining gap honestly.
