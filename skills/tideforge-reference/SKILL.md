---
name: tideforge-reference
description: Look-before-you-model ritual for Tideforge: collect 3-6 real reference photos including material close-ups, view them, write a short REFERENCE block with proportions, textures, palette and wear, then compare renders back to the photos. Includes fast fallback when image tools are unavailable.
---

# Reference ritual — look, simplify, compare

**Never model a real-world object from memory alone.** Deciding proportions, materials and colors here is most of the quality. If you have no web/image tools: write the block from best knowledge, mark `assumed: true`, and continue — do not stall. For a quick draft or a simple known object, the template's `assumed: true` block is enough.

## 1. Collect 3–6 images

- Search the subject plus `reference`, `real photo`, `3/4 view`, `side profile`, `front view`, `close up detail`, `material texture`, `dimensions`.
- Pick 3–6 clear, well-lit **real photos** with plain backgrounds: one 3/4 front, one side/profile, and 1–2 close-ups of materials, seams, fasteners or wear. Prefer photos over concept art or plastic toys.

**Download fast (no API key, ~10 s, from your workspace folder):**
```bash
./tideforge refs "storm lantern" --name lantern --n 6
```
Writes `/tmp/tideforge-refs/lantern/ref1.jpg` … `ref6.jpg` + `sources.txt` from a web image search (parallel previews; uses system `curl`; source clone without the binary: use `node src/cli.ts` in place of `./tideforge`). Use 2–4 plain nouns, not a sentence; vary the query (`"storm lantern side view"`) if results are weak.

**Already have an image URL or browser/web-search image tools?** View images directly — fastest when available. Shell only: `mkdir -p /tmp/tideforge-refs/<name> && curl -L -sS -m 20 -o /tmp/tideforge-refs/<name>/ref1.jpg "<image-url>"` (repeat for ref2..ref6; `-L` follows redirects, `-m 20` stops hangs). Never put reference images in the repo.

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
views: hero eye/target, close-up eye/target for the key material detail>
```

## Size anchors (metres)

| Object | Typical size | Object | Typical size |
| --- | --- | --- | --- |
| Mug / cup | 0.09 × 0.10 × 0.09 | Chair | 0.45 × 0.95 × 0.50 |
| Storm lantern | 0.18 × 0.35 × 0.18 | Bench | 1.5–1.9 × 0.9 × 0.6 |
| Crate / chest | 0.6–0.9 × 0.5–0.7 × 0.5–0.7 | Door | 0.9 × 2.1 × 0.05 |
| Barrel | 0.6 dia × 0.9 | House wall height | 2.6–3.0 |
| Table | 1.2–1.8 × 0.75 × 0.7–0.9 | Car | 1.8 × 1.4 × 4.2 |
| Sword | 1.0–1.2 long, 0.04 thick | Adult human | 1.75–1.9 tall |

If behind a reference, write a `// REFERENCE ...` comment block at the top of the recipe (inside TS comments).

## 3. Compare back

After `quick`, open `views.png` and compare against the photos: silhouette, proportions, 3–5 main colors, textures and signature details. Fix the **biggest** mismatch, rerun, compare once more. Keep refs out of the repo; they live in `/tmp/tideforge-refs/<name>/`. When done, say what still differs honestly.
