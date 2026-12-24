---
name: tideforge-reference
description: Look-before-you-model ritual for Tideforge: collect 3-6 real reference images, view them all, write a short REFERENCE block with proportions and palette, then compare renders back to the images. Includes fast fallback when image tools are unavailable. Load before building any real-world object.
---

# Reference ritual — look, simplify, compare

**Never model from memory or from one image.** Deciding proportions and colors here is most of the quality.
If you have no web/image tools: write the block from the best knowledge you have, mark `assumed: true`, and continue — do not stall.

## 1. Collect 3–6 images

- Search the subject plus: `reference`, `3/4 view`, `side profile`, `front view`, `top view`, `dimensions`, `isolated`.
- Pick 3–6 clear, well-lit images with plain backgrounds. Cover: one 3/4 front, one side/profile, one top or close-up detail. Add rear/alternate if available.
- Save to `/tmp/tideforge-refs/<name>/ref1.jpg` … `ref6.jpg`. Never put reference images in the repo.
- No image-search tool? Search for image URLs, fetch them to that folder, then open the files.

## 2. View every image, then write this block (max 10 lines)

```
REFERENCE <name>
silhouette: <wide / tall / tapered / boxy / round ...>
size: W x H x D m (use the anchors below)
shapes: <3-6 primitives that make ~90% of the silhouette>
palette: <3-5 material #hex values sampled from the images>
signature: <2-4 details that make it recognizable>
skip: <details below ~5% of the silhouette: bolts, stitches, labels>
views: hero eye/target, close-up eye/target for the key detail
```

## 3. Size anchors (metres)

| Thing | Size | Thing | Size |
| --- | --- | --- | --- |
| mug | 0.09 high, 0.08 wide | adult human | 1.75 high (head ≈ 1/7.5) |
| lantern | 0.30–0.45 high | chair seat | 0.45 high |
| barrel | 0.90 high, 0.55 dia | table / desk top | 0.75 high |
| crate | 0.4–0.8 cube | bench seat | 0.45 high, 1.5 long |
| door | 0.9 x 2.0 | car | 1.8 W x 1.4 H x 4.4 L |
| house wall | 2.4–2.8 high | wheel | ≈ 0.22 x car height |

## 4. Blockout → render → compare loop

1. Build only the `shapes` primitives with the `palette` colors (no micro-details yet). Copy the closest part menu from `tideforge-recipe` and resize it.
2. `node src/cli.ts quick recipes/<name>.ts` → open `out/<name>/views.png`.
3. Compare and fix only the **biggest** mismatch per pass, in this order:
   a. silhouette + proportions (W:H:D and part positions)
   b. main color blocks and material read
   c. signature details that make it recognizable
   d. missing / extra parts
4. Max 3 passes for the blockout, then 1 pass adding signature details. Stop when no visible structural mismatch remains.
5. Put the final block at the top of the recipe as a `// REFERENCE ...` comment.
6. Report honestly what still differs from the reference.

## Anti-patterns

- Modeling from one image or memory; swapping proportions for "artistic license".
- 20+ tiny primitives before the blockout reads correctly in `views.png`.
- Copying the reference's background, lighting or camera perspective instead of the object.
- Browsing endless images — 3–6 good ones are enough.
