---
name: tideforge-look
description: Visual QA and preview loop for realistic assets: read views.png with a 7-question checklist, fix defects from the defect → fix table, view extra angles only when needed. Load when judging or improving a render.
---

# Looking at assets

## Default loop

1. `./tideforge quick recipes/<name>.ts` → `out/<name>/views.png` (fast 1024² 2×2) + GLB.
2. Open `views.png` once; compare with the reference; fix the **biggest** mismatch, rerun `quick`, view again.
3. After ≤3 blockout passes do one **realism/detail pass** (textures, secondary forms, seams, fasteners, trim, wear), rerun `quick`, view.
4. One angle/detail unclear? `./tideforge view` (below), not a rebuild. Showcase only when asked: `./tideforge build recipes/<name>.ts --preview all`.

`views.png` = 4 orbit views at 19°: az −35° (front-left 3/4), 55° (front-right 3/4), 145° (back-right 3/4), 235° (back-left 3/4).

## 7-question visual QA (answer every pass)

1. **Silhouette:** outline matches reference?
2. **Proportions:** W : H : D and big part positions right?
3. **Ground:** feet touch `y = 0`; nothing floating, sunk or cut off?
4. **Materials & textures (critical):** every major surface textured and reads as wood/metal/stone/brick/fabric/leather/paint, not plastic?
5. **PBR values:** metals metallic + sharp highlights, rough matte; 3–5 main colors match?
6. **Recognizable in one second:** signature feature present?
7. **Realism/detail:** real product/prop/vehicle/building, not toy/blockout? Secondary forms, seams, fasteners, trim, wear, no clutter?

**Heroes** (rigged/outfits/baked): face reads (eyes/brows/hair), hands/boots plausible, garments no clipping, pose grounded, bakes seam-/noise-free, clips don't tear skin.

Fix the **biggest** failed question only. Max 3 blockout passes + 1 realism/detail pass; if realism is still weak, say so honestly.

## Defect → fix table

| In views.png | Cause | Fix in the recipe |
| --- | --- | --- |
| plastic / toy look | flat colors, no texture, simple shapes | texture every major surface; lower saturation; add bevels, seams, secondary forms |
| flat single-color look | too few materials | 4–8 palette keys, texture per kind; accent on latch/trim/lights/straps |
| chrome-everything metal | metallic too high on non-metal | real metals 0.85–0.95 only; wood/stone/leather/rubber/paint 0–0.05 |
| boxy / programmer art | raw sharp boxes, single slabs | `bevel: 0.01–0.03` on boxes > 20 cm; split panels; `lathe`/`loft`/`sphere` |
| floating / sunk parts | wrong Y position | feet on `y = 0`; centre = `y + height / 2` |
| silhouette wrong | wrong overall size/layout | fix W : H : D first, then move/resize the biggest part |
| muddy / too dark | colors far from reference | brighter hex; roughness 0.6–0.92; metal roughness 0.25–0.4 |
| cluttered, noisy | tiny parts (< 5% silhouette) | delete them; `mergeGeometries` repeated same-material parts |
| inside-out / dark patches | flipped normals | remove negative `scale`; built-in primitives; check `--mode normals` |
| messy see-through glass | alpha blending | opaque dark glass `{color:"#22303a", roughness:0.1, metallic:0.1}` or `alpha:0.35` + `doubleSided:true` |
| flickering coplanar faces | faces at same spot | offset `0.002–0.005 m` |
| detail unclear at 1K | too small in sheet | render a close-up instead of changing the model |
| hero face/outfit flat | flat skin, plain shapes | `materialPreset("skin"\|"denim"\|"leather"\|"steel")`; eyes/brows/hair; folds, seams |
| garments clip/float | offset/thickness or frame | raise `offset`/`thickness`; place from `lm.frames`; skin parts |
| bake seams/noise/black | tight cage, low padding, no UVs | `unwrapAtlas` first; raise `padding`/`cage`; lower `aoSamples`/`size` |

## `view` — one angle without rebuilding

```bash
./tideforge view recipes/<name>.ts --camera closeup --size 512 --fast
./tideforge view recipes/<name>.ts --azimuth 90 --elevation 15 --size 512 --fast
./tideforge view recipes/<name>.ts --mode normals --size 512 --fast
```

- Modes: `beauty` (default), `clay`, `wireframe`, `normals`, `albedo`, `uv`; flags `--azimuth LIST`, `--elevation N`, `--fov N`, `--size N`, `--no-ground`, `--no-ssao`, `--out DIR`, `--json`, `-q`.
- Camera presets in recipe (`eye`, `target` metres, `fov` 30–45): `views: { hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 }, closeup: { eye: [0.6, 0.65, 0.7], target: [0, 0.47, 0], fov: 32 } }`.
- More: `docs/CLI.md`.

## Stop rule

- Don't render `--preview all`, multiple modes or 2K sheets unless the default view leaves a real question; view each image once per pass.
- Stop when views show no visible structural mismatch and the realism pass is done; report remaining gaps honestly.
