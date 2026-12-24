---
name: tideforge-reference
description: Look-before-you-model ritual for Tideforge: fetch 3-6 real web images of the subject, view them all, reduce the object to its simplest primitives and palette, write a reference block, then compare renders back to the images. Load before building any real-world object.
---

# Reference ritual — look, simplify, mimic, compare

**Never model from memory or from one image.** The quality of the asset is decided here.
Works in any agent: use your image-search / web-search / fetch / open-image tools.

## 1. Collect 3–6 images (not one)

- Search for the subject plus: `reference`, `3/4 view`, `side profile`, `front view`, `top view`, `dimensions`, `isolated`.
- Pick 3–6 clear, well-lit images with plain backgrounds. Required coverage: one 3/4 front, one side/profile, one top or close-up detail. Add one rear or alternate angle if it exists.
- Save them to `/tmp/tideforge-refs/<name>/ref1.jpg` … `ref6.jpg`. Never put reference images in the repo, never commit them.
- No image search tool? Use web search to find image URLs, fetch them to that folder, then view the files.
- Web and images unavailable? Write the block from the best knowledge you have, mark `assumed: true`, and continue — do not stall.

## 2. View every image and write the reference block

Open each saved image with the image viewer/read-image tool. Look at big shapes first, color second, details last. Then write this block (max 10 lines):

```
REFERENCE <name>
silhouette: <wide / tall / tapered / boxy / round ...>
size: W x H x D m (anchors: adult 1.75, door 2.0, seat 0.45, car width 1.8, mug 0.09)
shapes: <3-6 primitives, e.g. box body, cylinder wheels x4, lathe base, loft shell>
palette: <material #hex> x 3-5 dominant colors (sample from the images)
signature: <2-4 details that make it recognizable>
skip: <tiny details below ~5% of silhouette: bolts, stitches, labels>
views: hero eye/target, close-up eye/target for key detail
```

## 3. Get the simple version right

An object is **3–6 primitives making ~90% of the silhouette**. Mimic the simple form exactly:
proportions, relative positions, silhouette, main color blocks. Details come last.

| You see | Use |
| --- | --- |
| crate, cabinet, wall, car body panel | `box({ size, bevel })` |
| bottle, lamp base, vase, column, turned leg | `lathe({ profile })` |
| wheel, pipe, leg, arm, pillar, drum | `cylinder` (axis Y; wheel: `rot:[0,0,Math.PI/2]`) |
| hull, car shell, fuselage, canopy, curved roof | `loft({ sections })` |
| handle, rail, frame, cable, curved pipe | `tube({ points })` or `torus` for rings |
| sign, panel, gable, flat bracket | `extrude({ points, depth })` |
| row of slats/bars/bolts | loop + `transformGeometry` + `mergeGeometries` |
| head, boulder, fruit, lamp globe | `sphere` (squash with `scale`) |

- Measure ratios from the images, not absolute guesses: wheel diameter ≈ 0.45x car height,
  head ≈ 1/7.5 of adult height, chair seat ≈ 0.45 m, door ≈ 0.9 x 2.0 m.
- Budget: prop 4–12 parts, furniture 8–20, vehicle 12–30, building 10–30, character blockout 10–25.
- If a detail does not change the silhouette or color read at 1K, put it in `skip`.

## 4. Blockout → render → compare loop

1. Build only the `shapes` primitives with the `palette` colors (no micro-details yet). Use `views` presets that match the reference angles.
2. `tideforge quick recipes/<name>.ts` → open `out/<name>/views.png`. For a tight detail, `tideforge view recipes/<name>.ts --azimuth <ref az> --elevation <ref el>` or `--camera <name>`.
3. Compare in this order and fix only the **biggest** mismatch per pass:
   a. silhouette and proportions (width:height:depth, part positions)
   b. main color blocks and material read
   c. signature details that make it recognizable
   d. missing / extra parts
4. Max 3 passes for the blockout; then 1 pass adding signature details; stop when comparing shows no visible structural mismatch.
5. Put the finished reference block as a comment at the top of the recipe (`// REFERENCE ...`) so the intent stays with the file.
6. In the final answer, say honestly what still differs from the reference (if anything) — never claim an exact match you did not compare.

## Anti-patterns (do not do)

- Modeling from one image or from memory; swapping proportions for "artistic license".
- 20+ tiny primitives before the blockout reads correctly in `views.png`.
- Adding tiny bolts/labels/stitches that are invisible at 1K.
- Copying a reference's background, lighting or perspective instead of the object.
