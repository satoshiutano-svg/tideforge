---
name: tideforge-reference
description: Look-before-you-model ritual: fetch 4 real photos as one labeled 2K sheet, view that single image, write a REFERENCE block, compare back, and re-pull with --again. Offline fallback included.
---
# Reference ritual — one sheet, look, compare

**Never model a real-world object from memory alone.** Deciding proportions, materials and colors here is most of the quality. No web/image tools: write the block from best knowledge, mark `assumed: true`, continue — do not stall. For a simple object, the template's `assumed: true` block is enough.

## 1. Collect 4 photos on one 2K sheet
- Search the subject plus `reference`, `real photo`, `3/4 view`, `side profile`, `front view`, `close up detail`, `material texture`, `dimensions`.
- Pick 4 clear, well-lit **real photos** with plain backgrounds: one 3/4 front, one side/profile, and 1–2 close-ups of materials, seams, fasteners or wear. Prefer photos over concept art or plastic toys.

**Download fast (no API key, ~10 s, from your workspace folder):**
```bash
./tideforge refs "storm lantern" --name lantern
```
Fetches 4 decodable JPEG/PNG photos (WebP/AVIF/GIF skipped, next ranked result fills in) into one 2048×2048 `/tmp/tideforge-refs/lantern/refs.png`: 2×2 tiles numbered 1–4 (top-left → bottom-right), plus `ref1.jpg` … `ref4.jpg` (or `.png`) and `sources.txt`. `--n` sets count 1–12. Uses web image search (`fetch`, or system `curl` in the binary; source clone: `node src/cli.ts` for `./tideforge`). Use 2–4 plain nouns.

**Weak batch?** Rerun with `--again` in the same `--name` folder to skip shown photos and pull a fresh batch:
```bash
./tideforge refs "storm lantern" --name lantern --again
```
Repeat until the sheet is useful; vary the query or `--name` if needed. Delete `.seen.json` to reset history.

**Own image tools/URLs?** View images directly — fastest. Shell only: `mkdir -p /tmp/tideforge-refs/<name> && curl -L -sS -m 20 -o /tmp/tideforge-refs/<name>/ref1.jpg "<url>"` (repeat for ref2..ref4). Never put reference images in the repo.

## 2. View the one sheet, then write this block (max 10 lines)
Open `refs.png` once (single vision input, numbered tiles); open individual files only for a close-up.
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
| Adult human | 1.75–1.9 tall | | |

If behind a reference, write a `// REFERENCE ...` comment block at the top of the recipe (inside TS comments).

## 3. Compare back
After `quick`, open `views.png` and compare against `refs.png`: silhouette, proportions, 3–5 main colors, textures and signature details. Fix the **biggest** mismatch, rerun, compare once more. Keep refs out of the repo; they live in `/tmp/tideforge-refs/<name>/`. When done, say what still differs honestly.
