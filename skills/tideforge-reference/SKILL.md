---
name: tideforge-reference
description: Look-before-you-model ritual for Tideforge: collect 3-6 real reference photos including material close-ups, view them all, write a short REFERENCE block with proportions, textures, palette and wear, then compare renders back to the photos. Includes fast fallback when image tools are unavailable. Load before building any real-world object.
---

# Reference ritual — look, simplify, compare

**Never model from memory or from one image.** Deciding proportions and colors here is most of the quality.
If you have no web/image tools: write the block from the best knowledge you have, mark `assumed: true`, and continue — do not stall.

## 1. Collect 3–6 images

- Search the subject plus: `reference`, `real photo`, `3/4 view`, `side profile`, `front view`, `close up detail`, `material texture`, `dimensions`.
- Pick 3–6 clear, well-lit **real photos** with plain backgrounds. Cover: one 3/4 front, one side/profile, and 1–2 close-ups of materials, surfaces, seams, fasteners or wear. Add rear/alternate if available. Prefer photos over concept art or plastic toys.

**Download fast (no API key, ~10 s, from your workspace folder):**
```bash
./tideforge refs "storm lantern" --name lantern --n 6
```
Writes `/tmp/tideforge-refs/lantern/ref1.jpg` … `ref6.jpg` + `sources.txt` from a web image search (top results across sites, parallel, ~30–150 KB previews; calls system `curl`; source clone without the binary: use `node src/cli.ts` in place of `./tideforge`). Use 2–4 plain nouns, not a sentence; vary the query (`"storm lantern side view"`) if results are weak or wrong.

**Already have an image URL or built-in image tools?**
- Browser/web-search tool with image preview: view images directly — fastest when available.
- Shell only: `mkdir -p /tmp/tideforge-refs/<name> && curl -L -sS -m 20 -o /tmp/tideforge-refs/<name>/ref1.jpg "<image-url>"` (repeat for ref2..ref6; `-L` follows redirects, `-m 20` stops hangs).
- Never put reference images in the repo. If the fetch fails, write the reference block with `assumed: true` and continue.

## 2. View every image, then write this block (max 10 lines)

```
REFERENCE <name>
silhouette: <wide / tall / tapered / boxy / round ...>
size: W x H x D m (use the anchors below)
shapes: <3-6 primitives that make ~90% of the silhouette>
materials: <surface -> texture kind: wood | metal | paint | rust | brick | concrete | stone | fabric | leather + roughness/metallic>
palette: <3-5 material #hex values sampled from the photos (muted, realistic)>
signature: <2-4 details that make it recognizable: seams, trim, fasteners, wear>
skip: <details below ~5% of the silhouette: tiny labels, micro-scratches>
views: hero eye/target, close-up eye/target for the key material detail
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

1. Build the `shapes` primitives with textured `palette` colors (real material kinds, not flat colors). Copy the closest part menu from `tideforge-recipe` and resize it.
2. `./tideforge quick recipes/<name>.ts` → open `out/<name>/views.png`.
3. Compare and fix only the **biggest** mismatch per pass, in this order:
   a. silhouette + proportions (W:H:D and part positions)
   b. materials: textures on every major surface, realistic roughness/metallic, main color blocks
   c. signature details that make it recognizable (secondary forms, seams, trim, fasteners, wear)
   d. missing / extra parts
4. Max 3 passes for the blockout, then 1 **realism/detail pass** using the close-up photos (textures, layered details, tonal variation, wear). Stop when no visible structural mismatch remains and the model reads as a real object, not a toy.
5. Put the final block at the top of the recipe as a `// REFERENCE ...` comment.
6. Report honestly what still differs from the reference.

## Anti-patterns

- Modeling from one image or memory; swapping proportions for "artistic license".
- Copying a toy/concept image or keeping flat single-color surfaces — aim for real material read.
- 20+ tiny primitives before the blockout reads correctly in `views.png`.
- Copying the reference's background, lighting or camera perspective instead of the object.
- Browsing endless images — 3–6 good photos are enough.
