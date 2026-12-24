---
name: tideforge-look
description: Tideforge visual QA and preview loop: read views.png with a 6-question checklist, fix visual defects with a defect-to-fix table, and use view angles/modes only when needed. Load when judging or improving a render.
---

# Looking at assets

## Default loop

1. `node src/cli.ts quick recipes/<name>.ts` → `out/<name>/views.png` (fast 1024² 2×2 sheet) + GLB.
2. Open `views.png` once and compare with the references. Fix the **biggest** mismatch, rerun `quick`, view the new sheet again.
3. Need one more angle or detail? Use `node src/cli.ts view` (below), not a full rebuild.
4. Only when the user wants a showcase: `node src/cli.ts build recipes/<name>.ts --preview all`.

What `views.png` shows: four orbit renders at elevation 19° — top-left az −35° (front-left 3/4), top-right az 55° (front-right 3/4), bottom-left az 145° (back-right 3/4), bottom-right az 235° (back-left 3/4).

## 6-question visual QA (answer every pass)

1. **Silhouette:** does the outline match the reference?
2. **Proportions:** are width : height : depth and the big part positions right?
3. **Ground:** do all feet touch `y = 0` — nothing floating, sunk or cut off?
4. **Color/material:** do 3–5 main color blocks read correctly (wood, metal, glass)?
5. **Recognizable:** can you name the object in one second?
6. **Details:** is the signature feature present without clutter?

Fix the **biggest** failed question first. Max 3 blockout passes + 1 detail pass.

## Defect → fix table

| What you see in views.png | Cause | Fix in the recipe |
| --- | --- | --- |
| boxy / programmer art | raw sharp boxes | add `bevel: 0.01–0.03` to boxes > 20 cm; use `lathe`/`loft`/`sphere` for curves |
| parts floating or sunk | wrong Y position | feet on `y = 0`; centre = `y + height / 2` |
| silhouette wrong | wrong overall size or layout | fix W : H : D first, then move/resize the biggest part |
| flat single-color look | too few materials | 3–6 palette keys; accent on latch/trim/lights; split parts by material |
| muddy / too dark | colors too far from reference | sample brighter hex from the reference; metals roughness 0.25–0.4 |
| cluttered, noisy | tiny parts (< 5% silhouette) | delete them; `mergeGeometries` for repeated same-material parts |
| inside-out / dark patches | flipped normals | remove negative `scale`; use built-in primitives; check `--mode normals` |
| messy see-through glass | alpha blending | use opaque dark glass `{color:"#22303a", roughness:0.1, metallic:0.1}` or `alpha:0.35` + `doubleSided:true` |
| flickering coplanar faces | two faces at same spot | offset by `0.002–0.005 m` |
| detail unclear at 1K | too small in full sheet | render a close-up instead of changing the model |

## `view` — one angle without rebuilding

```bash
node src/cli.ts view recipes/<name>.ts --camera closeup --size 512 --fast
node src/cli.ts view recipes/<name>.ts --azimuth 90 --elevation 15 --size 512 --fast
node src/cli.ts view recipes/<name>.ts --mode normals --size 512 --fast
```

- Modes: `beauty` (default), `clay` (shape only), `wireframe` (density/holes), `normals` (shading/winding), `albedo` (flat colors), `uv` (texture stretch).
- Add camera presets to the recipe (`eye` and `target` in world metres, `fov` 30–45):
  `views: { hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 }, closeup: { eye: [0.6, 0.65, 0.7], target: [0, 0.47, 0], fov: 32 } }`
- Flags: `--azimuth LIST`, `--elevation N`, `--fov N`, `--size N`, `--no-ground`, `--no-ssao`, `--out DIR`, `--json`, `-q`. Full reference: `docs/CLI.md`.

## Stop rule

- Don't render `--preview all`, multiple modes or big 2K sheets unless the default view leaves a real question.
- View each image once per pass; fix the biggest mismatch only.
- Stop when the views show no visible structural mismatch; report the remaining gap honestly.
