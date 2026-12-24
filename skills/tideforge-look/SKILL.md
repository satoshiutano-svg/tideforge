---
name: tideforge-look
description: Tideforge preview and camera loop: quick builds, 2K four-angle views.png, view command angles/modes, recipe camera presets and how to read renders without wasting renders or tokens. Load when rendering, judging or composing previews.
---

# Looking at assets (previews & cameras)

## Default loop

1. `tideforge quick recipes/<name>.ts` → `out/<name>/views.png` (fast 1024² 2×2 sheet of four angles) plus GLB, manifest, inspect line.
2. Open `views.png` and compare with the reference images (see `tideforge-reference`).
3. Need another angle/diagnostic? `tideforge view` (below) — no full rebuild.
4. Only when someone needs a showcase: `tideforge build recipes/<name>.ts --preview all`.

## What `views.png` shows

- **2×2 sheet** of four orbit renders at elevation 19°: top-left az −35° (front-left 3/4), top-right az 55° (front-right 3/4), bottom-left az 145° (back-right 3/4), bottom-right az 235° (back-left 3/4). Small corner chips label each tile.
- Default 2048×2048 (four 1024² tiles); `--fast` → 1024² (four 512²); `--views-size N` (512–4096) sets the overall edge.
- `tideforge build recipe.ts --preview` is the same sheet from a full build; `--preview all` adds `hero.png`, `sheet.png` (6-view turnaround), `diagnostics.png`.

## `tideforge view` — one angle without a build

`tideforge view <recipe.ts> [options]` writes PNG(s) and prints one line per file. Defaults: az −35°, el 19°, fov 30, 1024², beauty.

| Option | Meaning |
| --- | --- |
| `--azimuth LIST` | Azimuth(s) in degrees, comma list (e.g. `-35,55,145,235`) |
| `--elevation N` | Elevation −89..89 (default 19) |
| `--fov N` | Vertical FOV (default 30; camera presets keep their own) |
| `--size N` | Square edge 64–4096 (default 1024) |
| `--camera NAME` | Render a recipe `views` preset (`view_<name>.png`); cannot combine with `--azimuth` |
| `--mode MODE` | `beauty` (default), `wireframe`, `normals`, `albedo`, `uv`, `clay` |
| `--no-ground` / `--no-ssao` / `--fast` | Speed/cleanup switches |
| `--out DIR` / `--json` / `-q` | Output dir (default `out/<name>`) / one JSON object / exit code only |

## Recipe camera presets

```ts
views: {
  hero: { eye: [1.6, 1.2, 2.0], target: [0, 0.5, 0], fov: 32 },
  closeup: { eye: [0.6, 0.65, 0.7], target: [0, 0.47, 0], fov: 32 },
}
```
- `eye` ≠ `target`, `fov` 1–180 (default 45). Presets land in `manifest.views`, export as glTF `cameras` + `view_<name>` nodes, and render via `tideforge view --camera closeup`.
- Add 1 hero preset + 1 close-up for the signature detail + 1 low/interior preset if relevant. Eye/target are in world metres.

## Choosing a mode (only when needed)

- `beauty` — silhouette, proportions, colors, material read (the default; ground + shadow on).
- `clay` — shape only: use when colors distract from form or lighting is suspect.
- `wireframe` — triangle density, unmerged detail, missing faces.
- `normals` — shading problems, flat vs smooth faces, winding suspects.
- `albedo` — flat base colors only (does palette read right?).
- `uv` — checker texture stretch on textured parts.

## Rules that save renders and tokens

- Open each image once; fix the biggest mismatch from `views.png`; re-render only after edits.
- Don't render `--preview all` or multiple diagnostic modes unless the default view leaves a real question.
- Use `--fast` while iterating; final 2K/hero only when needed.
- Detail checks: use a `--camera closeup` or `--azimuth`/`--elevation`/`--fov`, not a bigger full sheet.
- Stop when the views show no visible structural mismatch with the references; report the remaining gap honestly.
